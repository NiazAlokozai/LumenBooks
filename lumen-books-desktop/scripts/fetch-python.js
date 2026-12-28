'use strict';
/**
 * Download the pinned CPython embeddable runtime (Windows x64) into
 * resources/python/, so the installed app needs no Python on the user's PC.
 * The app is stdlib-only, so the embeddable distribution (which includes
 * sqlite3) is everything it needs. Re-running is a no-op if already present;
 * pass --force to re-download.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');

const VERSION = '3.12.8';
const ZIP = `python-${VERSION}-embed-amd64.zip`;
const URL = `https://www.python.org/ftp/python/${VERSION}/${ZIP}`;
const destDir = path.join(__dirname, '..', 'resources', 'python');
const marker = path.join(destDir, 'python.exe');

if (fs.existsSync(marker) && !process.argv.includes('--force')) {
  console.log(`fetch-python: resources/python already present (Python ${VERSION} embeddable). Use --force to redo.`);
  process.exit(0);
}

function download(url, file) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        res.resume();
        return download(res.headers.location, file).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download failed: HTTP ${res.statusCode} for ${url}`));
      }
      const out = fs.createWriteStream(file);
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
    }).on('error', reject);
  });
}

(async () => {
  fs.mkdirSync(destDir, { recursive: true });
  const zipPath = path.join(destDir, ZIP);
  console.log(`fetch-python: downloading ${URL}`);
  await download(URL, zipPath);
  console.log(`fetch-python: ${(fs.statSync(zipPath).size / 1048576).toFixed(1)} MB, extracting…`);
  if (process.platform === 'win32') {
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destDir}' -Force`],
      { stdio: 'inherit' });
  } else {
    try {
      execFileSync('unzip', ['-o', '-q', zipPath, '-d', destDir], { stdio: 'inherit' });
    } catch (_) {
      execFileSync('python3', ['-m', 'zipfile', '-e', zipPath, destDir], { stdio: 'inherit' });
    }
  }
  fs.rmSync(zipPath, { force: true });
  if (!fs.existsSync(marker)) throw new Error('python.exe missing after extraction.');
  console.log(`fetch-python: ready at ${destDir}`);
})().catch((err) => { console.error('fetch-python:', err.message); process.exit(1); });
