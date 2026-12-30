#!/usr/bin/env node
/**
 * Cross-platform command retry runner with stepped cooldown and GitHub Actions summary output.
 *
 * Usage:
 *   node scripts/utils/run-with-retry.js --label "Live Acceptance" --retries 2 --delays 25,45 -- npm --prefix worker run test:live
 */

import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseArgs(argv) {
  const sepIndex = argv.indexOf('--');
  const flagArgs = sepIndex >= 0 ? argv.slice(0, sepIndex) : argv;
  const commandArgs = sepIndex >= 0 ? argv.slice(sepIndex + 1) : [];

  let label = 'Command';
  let retries = 2;
  let delaysSec = [25, 45];

  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if (arg === '--label' && flagArgs[i + 1]) {
      label = flagArgs[++i];
    } else if (arg === '--retries' && flagArgs[i + 1] !== undefined) {
      const parsed = Number(flagArgs[++i]);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10) {
        throw new Error(`Invalid --retries value: ${flagArgs[i]} (expected integer 0..10)`);
      }
      retries = parsed;
    } else if (arg === '--delays' && flagArgs[i + 1] !== undefined) {
      const parsed = flagArgs[++i]
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (parsed.length === 0) {
        throw new Error(`Invalid --delays value: ${flagArgs[i]}`);
      }
      delaysSec = parsed;
    } else {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
  }

  if (commandArgs.length === 0) {
    throw new Error('Missing command after "--".');
  }

  return {
    label,
    retries,
    delaysSec,
    command: commandArgs[0],
    args: commandArgs.slice(1),
  };
}

function defaultSpawnCommand(command, args, env) {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const needsCmdShim = isWin && /^(npm|npx|pnpm|yarn)$/i.test(command);
    const child = needsCmdShim
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `${command}.cmd`, ...args], {
          stdio: 'inherit',
          env,
          shell: false,
        })
      : spawn(command, args, {
          stdio: 'inherit',
          env,
          shell: false,
        });

    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (typeof code === 'number') {
        resolve(code);
      } else {
        resolve(signal ? 1 : 0);
      }
    });
  });
}

function appendStepSummary(summaryPath, line) {
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, `${line}\n`, 'utf-8');
  } catch {
    // Non-fatal: never fail a run because summary write failed
  }
}

export async function runWithRetry(options) {
  const {
    label = 'Command',
    retries = 2,
    delaysSec = [25, 45],
    command,
    args = [],
    env = process.env,
    execFn = defaultSpawnCommand,
    sleepFn = sleep,
    isGithubActions = process.env.GITHUB_ACTIONS === 'true',
    summaryPath = process.env.GITHUB_STEP_SUMMARY,
    logger = console,
  } = options;

  const totalAttempts = retries + 1;
  let lastExitCode = 1;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    const startMs = Date.now();
    logger.log(
      `\n[retry-runner] ${label}: attempt ${attempt}/${totalAttempts} ($ ${[command, ...args].join(' ')})`,
    );

    let exitCode;
    try {
      exitCode = await execFn(command, args, env);
    } catch (err) {
      logger.error(`[retry-runner] ${label}: spawn error on attempt ${attempt}: ${err instanceof Error ? err.message : String(err)}`);
      exitCode = 1;
    }

    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);

    if (exitCode === 0) {
      if (attempt === 1) {
        logger.log(`[retry-runner] ✔ ${label} passed on attempt 1/${totalAttempts} (${elapsedSec}s).`);
        appendStepSummary(summaryPath, `- ✅ **${label}**: passed on attempt 1/${totalAttempts} (${elapsedSec}s)`);
      } else {
        const msg = `${label} recovered on attempt ${attempt}/${totalAttempts} after ${attempt - 1} retry(s) (${elapsedSec}s).`;
        if (isGithubActions) {
          logger.log(`::notice title=${label} recovered::${msg}`);
        } else {
          logger.log(`[retry-runner] ✔ ${msg}`);
        }
        appendStepSummary(
          summaryPath,
          `- ⚠️➡️✅ **${label}**: recovered on attempt ${attempt}/${totalAttempts} after ${attempt - 1} retry(s) (${elapsedSec}s)`,
        );
      }
      return { ok: true, attempts: attempt, exitCode: 0 };
    }

    lastExitCode = exitCode;

    if (attempt < totalAttempts) {
      const delaySec = delaysSec[Math.min(attempt - 1, delaysSec.length - 1)] ?? 25;
      const warnMsg = `Attempt ${attempt}/${totalAttempts} failed (exit ${exitCode}, ${elapsedSec}s). Cooling down ${delaySec}s before retry ${attempt}/${retries}...`;
      if (isGithubActions) {
        logger.log(`::warning title=${label} transient failure::${warnMsg}`);
      } else {
        logger.warn(`[retry-runner] ⚠ ${label}: ${warnMsg}`);
      }
      if (delaySec > 0) {
        await sleepFn(delaySec * 1000);
      }
    } else {
      const errMsg = `${label} failed after ${totalAttempts} attempts (initial + ${retries} retries). Last exit code: ${exitCode}.`;
      if (isGithubActions) {
        logger.error(`::error title=${label} failed::${errMsg}`);
      } else {
        logger.error(`[retry-runner] ✖ ${errMsg}`);
      }
      appendStepSummary(
        summaryPath,
        `- ❌ **${label}**: failed after ${totalAttempts} attempts (exit ${exitCode})`,
      );
    }
  }

  return { ok: false, attempts: totalAttempts, exitCode: lastExitCode || 1 };
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[retry-runner] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  const outcome = await runWithRetry(parsed);
  process.exit(outcome.exitCode);
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
