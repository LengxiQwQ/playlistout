#!/usr/bin/env node
/**
 * PlaylistOut Repository / Pre-Push CI Gate
 *
 * The full local gate is a superset of remote CI. GitHub Actions runs the
 * lightweight policy checks via --policy-only, while dedicated CI jobs run
 * Python, plugin, Web, Worker and D1 validations in parallel.
 *
 * Checks:
 * 1. GitHub Workflows Validation (security syntax, concurrency & least privilege)
 * 2. Secret & Sensitive Data Leak Scanner
 * 3. Known Dependency Reachability Boundaries
 * 4. Python Validation (compileall + pytest CLI & insights)
 * 5. TypeScript Typecheck (web + worker)
 * 6. Web Frontend Validation (vitest + production build)
 * 7. Cloudflare Worker Validation (vitest + dry-run bundle build)
 * 8. D1 Migration Validation (naming sequence & historical immutability)
 *
 * Usage:
 *   node scripts/ci-gate.js
 *   node scripts/ci-gate.js --policy-only
 *   npm run gate
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkDesignTokens } from './check-design-tokens.js';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const POLICY_ONLY = process.argv.includes('--policy-only');
const TOTAL_STEPS = POLICY_ONLY ? 3 : 8;

const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
};

function logStep(num, total, name) {
  console.log(`\n${COLORS.bold}${COLORS.cyan}[${num}/${total}] ${name}${COLORS.reset}`);
}

function logPass(msg) {
  console.log(`  ${COLORS.green}✔${COLORS.reset} ${msg}`);
}

function logFail(msg) {
  console.error(`  ${COLORS.red}✖${COLORS.reset} ${msg}`);
}

function runCommand(cmd, args, cwd = REPO_ROOT, options = {}) {
  const displayCmd = [cmd, ...args].join(' ');
  console.log(`  ${COLORS.gray}$ ${displayCmd}${COLORS.reset}`);

  const isWindows = process.platform === 'win32';
  const res = isWindows
    ? spawnSync('powershell.exe', ['-NoProfile', '-Command', `Set-Location "${cwd.replace(/\\/g, '/')}"; ${cmd} ${args.join(' ')}`], {
        stdio: options.silent ? 'pipe' : 'inherit',
        env: { ...process.env, ...options.env },
      })
    : spawnSync(cmd, args, {
        cwd,
        stdio: options.silent ? 'pipe' : 'inherit',
        shell: true,
        env: { ...process.env, ...options.env },
      });

  if (res.status !== 0) {
    if (options.silent && res.stderr) {
      console.error(res.stderr.toString('utf-8'));
    }
    throw new Error(`Command failed with exit code ${res.status}: ${displayCmd}`);
  }
  return res;
}

// ── 1. Validate GitHub Workflow Files ──────────────────────────────────
function validateWorkflows() {
  logStep(1, TOTAL_STEPS, 'Validating GitHub Actions Workflows');
  const workflowsDir = join(REPO_ROOT, '.github', 'workflows');
  if (!existsSync(workflowsDir)) {
    logPass('No workflows directory found.');
    return;
  }

  const files = readdirSync(workflowsDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  for (const file of files) {
    const fullPath = join(workflowsDir, file);
    const content = readFileSync(fullPath, 'utf-8');

    // Keep the runner baseline explicit. GitHub's ubuntu-latest label can move
    // between OS releases independently of this repository's validation cycle.
    if (content.includes('runs-on: ubuntu-latest')) {
      throw new Error(`${file} must pin the validated runner image (ubuntu-24.04), not ubuntu-latest`);
    }

    // Prevent regression to action majors that still depended on older Node
    // runtimes or predate the currently validated Pages/Cloudflare toolchain.
    const deprecatedActionPatterns = [
      [/actions\/checkout@v[1-6](?:\b|\.)/, 'actions/checkout@v7+'],
      [/actions\/setup-node@v[1-6](?:\b|\.)/, 'actions/setup-node@v7+'],
      [/actions\/setup-python@v[1-6](?:\b|\.)/, 'actions/setup-python@v7+'],
      [/actions\/configure-pages@v[1-5](?:\b|\.)/, 'actions/configure-pages@v6+'],
      [/actions\/upload-pages-artifact@v[1-4](?:\b|\.)/, 'actions/upload-pages-artifact@v5+'],
      [/actions\/deploy-pages@v[1-4](?:\b|\.)/, 'actions/deploy-pages@v5+'],
      [/cloudflare\/wrangler-action@v[1-3](?:\b|\.)/, 'cloudflare/wrangler-action@v4+'],
    ];
    for (const [pattern, replacement] of deprecatedActionPatterns) {
      if (pattern.test(content)) {
        throw new Error(`${file} uses an outdated action major; use ${replacement}`);
      }
    }

    // Rule 1: GitHub Actions forbids `secrets.*` inside `if:` conditions
    // Rule 2: Forbid direct `${{ github.event.inputs.* }}` / `${{ github.ref_name }}` interpolation inside `run:` scripts (expression injection risk)
    const lines = content.split('\n');
    let inRunBlock = false;
    let runIndent = 0;
    const unsafeRunExpr = /\$\{\{\s*(?:github\.event\.inputs\.|github\.ref_name\b)/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*if:\s*.*secrets\./.test(line)) {
        throw new Error(
          `Workflow validation failed in ${file}:${i + 1}:\n` +
          `  "${line.trim()}"\n` +
          `  GitHub Actions syntax forbids direct 'secrets.*' in 'if:' conditions.\n` +
          `  Move the secret check inside the 'run:' script instead.`
        );
      }

      const runMatch = line.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
      if (runMatch) {
        const rest = runMatch[2].trim();
        if (/^[|>][+-]?$/.test(rest)) {
          inRunBlock = true;
          runIndent = runMatch[1].length + (line.trimStart().startsWith('- ') ? 2 : 0);
          continue;
        }
        inRunBlock = false;
        if (unsafeRunExpr.test(rest)) {
          throw new Error(
            `Workflow validation failed in ${file}:${i + 1}:\n` +
            `  "${line.trim()}"\n` +
            `  Direct interpolation of github.event.inputs.* or github.ref_name inside 'run:' is forbidden (script injection risk).\n` +
            `  Pass the value via step 'env:' and read it from environment variables instead.`
          );
        }
        continue;
      }

      if (inRunBlock) {
        if (line.trim() === '') continue;
        const curIndent = line.match(/^(\s*)/)[1].length;
        if (curIndent <= runIndent) {
          inRunBlock = false;
        } else if (unsafeRunExpr.test(line)) {
          throw new Error(
            `Workflow validation failed in ${file}:${i + 1}:\n` +
            `  "${line.trim()}"\n` +
            `  Direct interpolation of github.event.inputs.* or github.ref_name inside 'run:' is forbidden (script injection risk).\n` +
            `  Pass the value via step 'env:' and read it from environment variables instead.`
          );
        }
      }
    }

    if (file === 'ci.yml') {
      if (!/permissions:\s*\n\s+contents:\s+read/.test(content)) {
        throw new Error('ci.yml must explicitly use read-only repository contents permission');
      }
    }

    if (file === 'deploy-pages.yml') {
      if (!content.includes('group: "pages"') || !content.includes('cancel-in-progress: true')) {
        throw new Error('deploy-pages.yml must use latest-wins Pages concurrency to prevent stale deployment locks');
      }
    }

    if (file === 'live-acceptance.yml') {
      if (!/permissions:\s*\n\s+contents:\s+read/.test(content)) {
        throw new Error('live-acceptance.yml must explicitly use read-only repository contents permission');
      }
      if (!content.includes('group: provider-live-acceptance') || !content.includes('cancel-in-progress: true')) {
        throw new Error('live-acceptance.yml must serialize/supersede overlapping upstream acceptance runs');
      }
    }

    // Workflow concurrency & privilege checks for deploy-worker.yml
    if (file === 'deploy-worker.yml') {
      if (!content.includes('concurrency:')) {
        throw new Error('deploy-worker.yml missing concurrency configuration for migration serialization');
      }
      if (!content.includes('cancel-in-progress: false')) {
        throw new Error('deploy-worker.yml concurrency must specify "cancel-in-progress: false"');
      }
      if (content.includes('contents: write')) {
        throw new Error('deploy-worker.yml must not use "contents: write" permission; use "contents: read"');
      }
    }

    logPass(`${file} syntax & security constraints verified`);
  }
}

// ── 2. Scan for Secrets & Credential Leaks ──────────────────────────────
function scanSecretLeaks() {
  logStep(2, TOTAL_STEPS, 'Scanning Working Tree and Commits for Secret Leaks');
  const res = spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: REPO_ROOT, encoding: 'utf-8' });
  if (res.status === 0 && res.stdout) {
    const lines = res.stdout.split('\n').filter(Boolean);
    for (const line of lines) {
      const filePath = line.slice(3).trim();
      const baseName = filePath.split('/').pop() || filePath;
      const isExample = baseName.endsWith('.example');
      const isForbiddenSecretFile =
        (!isExample && (
          baseName === '.dev.vars' ||
          baseName.startsWith('.dev.vars.') ||
          baseName === '.env' ||
          baseName.startsWith('.env.')
        )) ||
        baseName === '.kugou_auth.json' ||
        baseName.endsWith('.pem') ||
        baseName.endsWith('.key');
      if (isForbiddenSecretFile) {
        throw new Error(`Forbidden secret file tracked or staged in git: ${filePath}`);
      }
    }
  }

  // Check diffs for raw admin tokens or credentials (working tree, staged index, unpushed commits)
  const diffSources = [
    ['diff', 'HEAD'],
    ['diff', '--cached'],
    ['log', '-p', '-n', '5'],
  ];

  const forbiddenPatterns = [
    /^\+.*(INSIGHTS_ADMIN_TOKEN|DASHBOARD_PASSWORD|SESSION_SIGNING_SECRET|BATCH_TICKET_SECRET|ANALYTICS_HASH_SALT|CLOUDFLARE_API_TOKEN|KUGOU_TEST_TOKEN)\s*[:=]\s*['"`]?[A-Za-z0-9_\-./+]{24,}['"`]?/m,
    /^\+.*Bearer\s+[a-f0-9]{32,}/im,
    /^\+.*\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/m,
    /^\+.*-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/m,
  ];

  for (const args of diffSources) {
    const diffRes = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf-8' });
    if (diffRes.status === 0 && diffRes.stdout) {
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(diffRes.stdout)) {
          throw new Error(`Hardcoded secret detected in git ${args.join(' ')} matching pattern ${pattern}!`);
        }
      }
    }
  }
  logPass('Zero sensitive credentials or private environment files found');
}

// ── 3. Guard Known Dependency Reachability Boundaries ──────────────────
function validateRepositoryRiskBoundaries() {
  logStep(3, TOTAL_STEPS, 'Validating Repository Risk Boundaries');

  // SheetJS xlsx@0.18.5 advisories affect workbook parsing. PlaylistOut's
  // production Web path only creates workbooks; parsing is allowed in tests
  // for trusted self-generated bytes, but must not become user-input behavior.
  const srcRoot = join(REPO_ROOT, 'web', 'src');
  const files = [];

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) {
        files.push(fullPath);
      }
    }
  }

  walk(srcRoot);
  for (const file of files) {
    const content = readFileSync(file, 'utf-8');
    const hasNamespaceParse = /\bXLSX\.(read|readFile)\s*\(/.test(content);
    const hasDestructuredParse =
      /\bimport\s*\{[^}]*\b(?:read|readFile)\b[^}]*\}\s*from\s*['"]xlsx['"]/.test(content) ||
      /\b(?:const|let|var)\s*\{[^}]*\b(?:read|readFile)\b[^}]*\}\s*=\s*require\s*\(\s*['"]xlsx['"]\s*\)/.test(content);
    if (hasNamespaceParse || hasDestructuredParse) {
      throw new Error(
        'Production Web code must not parse workbooks with XLSX.read/readFile (including named imports) while using the current SheetJS dependency. ' +
        'Upgrade/replace SheetJS and review the trust boundary before adding workbook import.'
      );
    }
  }

  const trackedBackupsRes = spawnSync('git', ['ls-files', '--', 'insights/backups'], {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
  });
  if (trackedBackupsRes.status === 0 && trackedBackupsRes.stdout) {
    const trackedSqlBackups = trackedBackupsRes.stdout
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter((name) => name.endsWith('.sql'));
    if (trackedSqlBackups.length > 0) {
      throw new Error(
        'Public repository must not contain tracked D1 SQL backups or historical private analytics restores: ' +
        trackedSqlBackups.join(', ')
      );
    }
  }

  checkDesignTokens({ report: false });

  logPass('SheetJS remains write-only, no public D1 SQL backups are tracked, and web colors stay on design tokens');
}

// ── 3. Python Compilation & Pytest ─────────────────────────────────────
function validatePython() {
  logStep(4, TOTAL_STEPS, 'Validating Python CLI & Authenticity Test Suite');
  runCommand('python', ['scripts/generate-brand-icons.py']);
  logPass('Web and CLI icon variants generated from the canonical project icon');
  runCommand('python', ['-m', 'compileall', '-q', 'cli/', 'scripts/']);
  runCommand('python', ['-m', 'py_compile', 'cli/packaging/playlistout.spec']);
  logPass('Python compilation passed (0 syntax errors)');

  runCommand('python', [
    '-m', 'pytest', '-q',
    'cli/',
    'scripts/utils/test_insights_authenticity.py'
  ]);
  logPass('Python unit & regression tests passed');

  runCommand('python', ['cli/main.py', '--self-test']);
  logPass('Python CLI self-test passed (0 errors)');
}

// ── 4. Monorepo TypeScript Typecheck ────────────────────────────────────
function validateTypecheck() {
  logStep(5, TOTAL_STEPS, 'Validating TypeScript Types (Web & Worker)');
  runCommand('npm', ['run', 'typecheck']);
  logPass('TypeScript typechecking passed (0 type errors)');
}

// ── 5. Web Frontend Tests & Build ──────────────────────────────────────
function validateWeb() {
  logStep(6, TOTAL_STEPS, 'Validating Web Frontend & Player Plugins (Build & Tests)');
  runCommand('npm', ['run', 'validate:plugins']);
  logPass('Ecosystem player plugins built, published, and tested');

  runCommand('node', ['scripts/verify-plugin-registry.js']);
  logPass('Committed plugin registry matches discovered plugins');

  runCommand('npm', ['test'], join(REPO_ROOT, 'web'));
  logPass('Web unit tests passed');

  runCommand('npm', ['run', 'build'], join(REPO_ROOT, 'web'));
  logPass('Web production build passed');
}

// ── 6. Cloudflare Worker Tests & Dry-run Bundle ────────────────────────
function validateWorker() {
  logStep(7, TOTAL_STEPS, 'Validating Cloudflare Worker (Tests & Bundle)');
  runCommand('npm', ['--prefix', 'worker', 'test']);
  logPass('Worker unit tests passed');

  runCommand('npm', ['--prefix', 'worker', 'run', 'build']);
  logPass('Worker bundle build dry-run passed');
}

// ── 7. D1 Migration Format, Immutability & Safety Suite ──────────────
function validateMigrationsStep() {
  logStep(8, TOTAL_STEPS, 'Validating D1 Migrations & Safety Test Suite');
  runCommand('node', ['scripts/d1/validate-migrations.js']);
  logPass('D1 migration files valid & immutable baseline verified');

  runCommand('npm', ['--prefix', 'worker', 'run', 'test:d1']);
  logPass('D1 migration safety test suite passed');
}

// ── Main Runner ────────────────────────────────────────────────────────
function main() {
  console.log(`${COLORS.bold}========================================${COLORS.reset}`);
  console.log(`${COLORS.bold}🛡️  PlaylistOut ${POLICY_ONLY ? 'Repository Policy Gate' : 'Pre-Push CI Gate'}${COLORS.reset}`);
  console.log(`${COLORS.bold}========================================${COLORS.reset}`);

  const start = Date.now();
  try {
    validateWorkflows();
    scanSecretLeaks();
    validateRepositoryRiskBoundaries();

    if (POLICY_ONLY) {
      const duration = ((Date.now() - start) / 1000).toFixed(1);
      console.log(`\n${COLORS.bold}${COLORS.green}========================================${COLORS.reset}`);
      console.log(`${COLORS.bold}${COLORS.green}✔ REPOSITORY POLICY GATES PASSED in ${duration}s${COLORS.reset}`);
      console.log(`${COLORS.bold}${COLORS.green}========================================${COLORS.reset}\n`);
      return;
    }

    validatePython();
    validateTypecheck();
    validateWeb();
    validateWorker();
    validateMigrationsStep();

    const duration = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`\n${COLORS.bold}${COLORS.green}========================================${COLORS.reset}`);
    console.log(`${COLORS.bold}${COLORS.green}✔ ALL GATES PASSED in ${duration}s — Ready to Push!${COLORS.reset}`);
    console.log(`${COLORS.bold}${COLORS.green}========================================${COLORS.reset}\n`);
    process.exit(0);
  } catch (err) {
    const duration = ((Date.now() - start) / 1000).toFixed(1);
    console.error(`\n${COLORS.bold}${COLORS.red}========================================${COLORS.reset}`);
    console.error(`${COLORS.bold}${COLORS.red}✖ PRE-PUSH GATE FAILED after ${duration}s${COLORS.reset}`);
    console.error(`${COLORS.red}${err.message}${COLORS.reset}`);
    console.error(`${COLORS.bold}${COLORS.red}========================================${COLORS.reset}`);
    console.error(`${COLORS.yellow}Please fix the issue above before pushing to remote repository.${COLORS.reset}\n`);
    process.exit(1);
  }
}

main();
