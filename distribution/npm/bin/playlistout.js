#!/usr/bin/env node

/**
 * PlaylistOut NPM Wrapper
 * Automatically resolves, downloads and executes the native PlaylistOut CLI binary for the host platform.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const GITHUB_REPO = 'LengxiQwQ/playlistout';
const REQUEST_TIMEOUT_MS = 30000;
const MAX_REDIRECTS = 10;

function readPackageVersion() {
  const pkgPath = path.join(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg || typeof pkg.version !== 'string' || !pkg.version.trim()) {
    throw new Error(`Invalid or missing version in ${pkgPath}`);
  }
  return pkg.version.trim();
}

const VERSION = readPackageVersion();

const TARGET_MAP = {
  'win32-x64': {
    assetName: `PlaylistOut-CLI-v${VERSION}-windows-x64.exe`,
    binaryName: `PlaylistOut-v${VERSION}.exe`,
    sha256: '',
    isArchive: false,
  },
  'darwin-arm64': {
    assetName: `PlaylistOut-CLI-v${VERSION}-macos-arm64.tar.gz`,
    binaryName: 'PlaylistOut',
    sha256: '',
    isArchive: true,
  },
  'darwin-x64': {
    assetName: `PlaylistOut-CLI-v${VERSION}-macos-x64.tar.gz`,
    binaryName: 'PlaylistOut',
    sha256: '',
    isArchive: true,
  },
  'linux-x64': {
    assetName: `PlaylistOut-CLI-v${VERSION}-linux-x64.tar.gz`,
    binaryName: 'PlaylistOut',
    sha256: '',
    isArchive: true,
  },
};

function getPlatformKey() {
  const platform = os.platform();
  const arch = os.arch();
  return `${platform}-${arch}`;
}

function getCacheDir() {
  const home = os.homedir();
  const cacheBase = process.env.PLAYLISTOUT_CACHE_DIR || path.join(home, '.playlistout', 'bin');
  const targetDir = path.join(cacheBase, `v${VERSION}`);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  return targetDir;
}

function validateHttpsUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (err) {
    throw new Error(`Invalid download URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTPS URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Refusing URL with embedded credentials');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error(`Refusing URL with non-standard port: ${parsed.port}`);
  }
  return parsed.toString();
}

function httpsGetWithRedirects(url, onResponse, onError, redirectCount = 0) {
  if (redirectCount > MAX_REDIRECTS) {
    return onError(new Error('Too many redirects while downloading binary'));
  }

  let safeUrl;
  try {
    safeUrl = validateHttpsUrl(url);
  } catch (err) {
    return onError(err);
  }

  const req = https.get(
    safeUrl,
    {
      headers: { 'User-Agent': `playlistout-npm/${VERSION}` },
      timeout: REQUEST_TIMEOUT_MS,
    },
    (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, safeUrl).toString();
        } catch (err) {
          return onError(new Error(`Invalid redirect location: ${res.headers.location}`));
        }
        return httpsGetWithRedirects(nextUrl, onResponse, onError, redirectCount + 1);
      }

      if (res.statusCode !== 200) {
        res.resume();
        return onError(new Error(`Download failed with HTTP ${res.statusCode} from ${safeUrl}`));
      }

      onResponse(res);
    },
  );

  req.setTimeout(REQUEST_TIMEOUT_MS, () => {
    req.destroy(new Error(`Request timed out after ${REQUEST_TIMEOUT_MS}ms while fetching ${safeUrl}`));
  });

  req.on('error', (err) => {
    onError(err);
  });
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      fs.unlink(destPath, () => {});
      reject(err);
    };

    httpsGetWithRedirects(
      url,
      (res) => {
        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let downloadedBytes = 0;
        let lastReport = 0;

        const fileStream = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          const now = Date.now();
          if (totalBytes > 0 && now - lastReport > 300) {
            const percent = ((downloadedBytes / totalBytes) * 100).toFixed(1);
            const mb = (downloadedBytes / (1024 * 1024)).toFixed(1);
            const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
            process.stderr.write(`\r[playlistout] Downloading native binary: ${percent}% (${mb}/${totalMb} MB)...`);
            lastReport = now;
          }
        });

        res.on('error', (err) => {
          fileStream.destroy();
          fail(err);
        });

        fileStream.on('error', (err) => {
          res.resume();
          fail(err);
        });

        fileStream.on('finish', () => {
          fileStream.close((closeErr) => {
            if (closeErr) {
              return fail(closeErr);
            }
            if (!settled) {
              settled = true;
              process.stderr.write(`\r[playlistout] Downloading native binary: 100% complete.        \n`);
              resolve();
            }
          });
        });

        res.pipe(fileStream);
      },
      fail,
    );
  });
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    httpsGetWithRedirects(
      url,
      (res) => {
        const chunks = [];
        let totalSize = 0;
        res.on('data', (chunk) => {
          totalSize += chunk.length;
          if (totalSize > 1024 * 1024) {
            res.destroy(new Error('Checksum manifest exceeds maximum allowed size'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', fail);
        res.on('end', () => {
          if (!settled) {
            settled = true;
            resolve(Buffer.concat(chunks).toString('utf8'));
          }
        });
      },
      fail,
    );
  });
}

async function resolveExpectedSha256(assetName, pinnedSha256) {
  if (pinnedSha256 && /^[a-f0-9]{64}$/i.test(pinnedSha256)) {
    return pinnedSha256.toLowerCase();
  }
  const sumsUrl = `https://github.com/${GITHUB_REPO}/releases/download/v${VERSION}/CLI-SHA256SUMS.txt`;
  const text = await fetchText(sumsUrl);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match && path.basename(match[2].trim()) === assetName) {
      return match[1].toLowerCase();
    }
  }
  throw new Error(`Could not find SHA-256 checksum for ${assetName} in CLI-SHA256SUMS.txt`);
}

function verifySha256(filePath, expectedSha256) {
  const hash = crypto.createHash('sha256');
  const buffer = fs.readFileSync(filePath);
  hash.update(buffer);
  const actualSha256 = hash.digest('hex').toLowerCase();
  return actualSha256 === expectedSha256.toLowerCase();
}

function installExtractedArchive(tmpExtractDir, cacheDir, binaryName) {
  const extractedBinary = path.join(tmpExtractDir, binaryName);
  if (!fs.existsSync(extractedBinary)) {
    throw new Error(`Expected binary '${binaryName}' not found after extracting archive`);
  }

  if (os.platform() !== 'win32') {
    fs.chmodSync(extractedBinary, 0o755);
  }

  // Move companion files/bundles (e.g. PlaylistOut.app on macOS) before the entrypoint binary.
  const entries = fs.readdirSync(tmpExtractDir);
  for (const entry of entries) {
    if (entry === binaryName) continue;
    const src = path.join(tmpExtractDir, entry);
    const dest = path.join(cacheDir, entry);
    if (fs.existsSync(dest)) {
      continue;
    }
    try {
      fs.renameSync(src, dest);
    } catch (err) {
      if (err.code !== 'EEXIST' && err.code !== 'ENOTEMPTY') {
        throw err;
      }
    }
  }

  // Atomically place the binary entrypoint last so concurrent callers only see a complete install.
  const finalBinaryPath = path.join(cacheDir, binaryName);
  try {
    fs.renameSync(extractedBinary, finalBinaryPath);
  } catch (err) {
    if (!fs.existsSync(finalBinaryPath)) {
      throw err;
    }
  }
}

async function ensureBinary() {
  const platformKey = getPlatformKey();
  const config = TARGET_MAP[platformKey];

  if (!config) {
    console.error(`[playlistout] Error: Unsupported platform/architecture: ${platformKey}`);
    console.error(`Supported platforms: ${Object.keys(TARGET_MAP).join(', ')}`);
    process.exit(1);
  }

  const cacheDir = getCacheDir();
  const binaryPath = path.join(cacheDir, config.binaryName);

  if (fs.existsSync(binaryPath)) {
    return binaryPath;
  }

  const downloadUrl = `https://github.com/${GITHUB_REPO}/releases/download/v${VERSION}/${config.assetName}`;
  const uniqueSuffix = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const tempDownloadPath = path.join(cacheDir, `.download-${uniqueSuffix}-${config.assetName}`);
  const tmpExtractDir = path.join(cacheDir, `.extract-${uniqueSuffix}`);

  console.error(`[playlistout] First time running v${VERSION}. Downloading native binary for ${platformKey}...`);

  try {
    await downloadFile(downloadUrl, tempDownloadPath);

    const expectedSha256 = await resolveExpectedSha256(config.assetName, config.sha256);
    const isValid = verifySha256(tempDownloadPath, expectedSha256);
    if (!isValid) {
      throw new Error('Downloaded file checksum mismatch (SHA-256 verification failed)');
    }

    if (config.isArchive) {
      fs.mkdirSync(tmpExtractDir, { recursive: true });
      execFileSync('tar', ['-xzf', tempDownloadPath, '-C', tmpExtractDir], { stdio: 'inherit' });
      installExtractedArchive(tmpExtractDir, cacheDir, config.binaryName);
    } else {
      if (os.platform() !== 'win32') {
        fs.chmodSync(tempDownloadPath, 0o755);
      }
      try {
        fs.renameSync(tempDownloadPath, binaryPath);
      } catch (err) {
        if (!fs.existsSync(binaryPath)) {
          throw err;
        }
      }
    }

    if (os.platform() !== 'win32' && fs.existsSync(binaryPath)) {
      fs.chmodSync(binaryPath, 0o755);
    }

    return binaryPath;
  } catch (err) {
    console.error(`[playlistout] Error preparing native executable: ${err.message}`);
    process.exit(1);
  } finally {
    if (fs.existsSync(tempDownloadPath)) {
      try { fs.unlinkSync(tempDownloadPath); } catch (_) {}
    }
    if (fs.existsSync(tmpExtractDir)) {
      try { fs.rmSync(tmpExtractDir, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

async function main() {
  const binaryPath = await ensureBinary();
  const args = process.argv.slice(2);

  const child = spawn(binaryPath, args, {
    stdio: 'inherit',
    windowsHide: false,
  });

  child.on('error', (err) => {
    console.error(`[playlistout] Failed to launch binary: ${err.message}`);
    process.exit(1);
  });

  child.on('close', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });

  process.on('SIGINT', () => {
    if (child && !child.killed) {
      child.kill('SIGINT');
    }
  });
  process.on('SIGTERM', () => {
    if (child && !child.killed) {
      child.kill('SIGTERM');
    }
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  readPackageVersion,
  validateHttpsUrl,
  resolveExpectedSha256,
  verifySha256,
  installExtractedArchive,
};
