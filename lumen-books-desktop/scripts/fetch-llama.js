'use strict';
/**
 * Download the pinned llama.cpp Windows CPU runtime into llama/, so the
 * installed app can run Offline AI (Qwen3-0.6B) with no extra install.
 * Only the runtime is bundled (llama-server.exe + its DLLs, a few tens of
 * MB). The model weights are NOT bundled: the app downloads them only
 * when the user taps Download in Settings -> Offline AI.
 *
 * Pinned release: ggml-org/llama.cpp b13815,
 * asset llama-b13815-bin-win-cpu-x64.zip. When the GitHub API reports a
 * SHA-256 digest for the asset, the download is verified against it and
 * a mismatch fails the build. Re-running is a no-op if the pinned
 * runtime is already present; pass --force to re-download.
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const TAG = 'b13815';
const ASSET = `llama-${TAG}-bin-win-cpu-x64.zip`;
const API_URL = `https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/${TAG}`;
const DOWNLOAD_URL = `https://github.com/ggml-org/llama.cpp/releases/download/${TAG}/${ASSET}`;
const destDir = path.join(__dirname, '..', 'llama');
const marker = path.join(destDir, 'llama-server.exe');
const versionFile = path.join(destDir, '.llama-version.json');

function alreadyPinned() {
  if (!fs.existsSync(marker)) return false;
  try {
    const v = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    return v.tag === TAG && v.asset === ASSET;
  } catch (_) { return false; }
}
if (alreadyPinned() && !process.argv.includes('--force')) {
  console.log(`fetch-llama: llama/ already has llama.cpp ${TAG} (Windows CPU x64). Use --force to redo.`);
  process.exit(0);
}

function get(url, headers) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'AfghanReader-build', ...headers } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        res.resume();
        return get(res.headers.location, headers).then(resolve, reject);
      }
      resolve(res);
    }).on('error', reject);
  });
}
async function getJson(url) {
  const res = await get(url, { Accept: 'application/vnd.github+json' });
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error(`GitHub API HTTP ${res.statusCode} for ${url}`);
  }
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function download(url, file) {
  const res = await get(url, {});
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error(`Download failed: HTTP ${res.statusCode} for ${url}`);
  }
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  for await (const chunk of res) { hash.update(chunk); out.write(chunk); }
  await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  return hash.digest('hex');
}
function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findFile(full, name);
      if (hit) return hit;
    } else if (entry.name.toLowerCase() === name) return full;
  }
  return null;
}

(async () => {
  // Verify against the digest GitHub publishes for the asset, when present.
  let expectedSha = '';
  try {
    const release = await getJson(API_URL);
    const asset = (release.assets || []).find((a) => a.name === ASSET);
    if (!asset) throw new Error(`Asset ${ASSET} not found in llama.cpp ${TAG}.`);
    if (asset.digest && asset.digest.startsWith('sha256:')) {
      expectedSha = asset.digest.slice('sha256:'.length).toLowerCase();
    }
  } catch (err) {
    console.log(`fetch-llama: could not read release digest (${err.message}); continuing without it.`);
  }

  fs.mkdirSync(destDir, { recursive: true });
  const zipPath = path.join(destDir, ASSET);
  const extractDir = path.join(destDir, '.extract');
  console.log(`fetch-llama: downloading ${DOWNLOAD_URL}`);
  const sha = await download(DOWNLOAD_URL, zipPath);
  console.log(`fetch-llama: ${(fs.statSync(zipPath).size / 1048576).toFixed(1)} MB, sha256 ${sha}`);
  if (expectedSha && sha !== expectedSha) {
    fs.rmSync(zipPath, { force: true });
    throw new Error(`SHA-256 mismatch for ${ASSET}: got ${sha}, expected ${expectedSha}. Refusing to bundle it.`);
  }
  if (expectedSha) console.log('fetch-llama: SHA-256 verified against GitHub release digest.');

  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync('tar', ['-xf', zipPath, '-C', extractDir], { stdio: 'inherit' });
  } else {
    try {
      execFileSync('unzip', ['-o', '-q', zipPath, '-d', extractDir], { stdio: 'inherit' });
    } catch (_) {
      execFileSync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir], { stdio: 'inherit' });
    }
  }
  const serverExe = findFile(extractDir, 'llama-server.exe');
  if (!serverExe) throw new Error('llama-server.exe missing after extraction.');
  const srcDir = path.dirname(serverExe);
  // Replace the old runtime, keep README/.gitkeep. Bundle llama-server,
  // llama-cli (fallback/debug) and every DLL beside them (ggml CPU
  // variants are picked at runtime, so all of them must ship).
  for (const entry of fs.readdirSync(destDir)) {
    if (/\.(exe|dll)$/i.test(entry) || entry === '.llama-version.json') {
      fs.rmSync(path.join(destDir, entry), { force: true });
    }
  }
  let copied = 0;
  for (const entry of fs.readdirSync(srcDir)) {
    if (/^(llama-server|llama-cli)\.exe$/i.test(entry) || /\.dll$/i.test(entry)) {
      fs.copyFileSync(path.join(srcDir, entry), path.join(destDir, entry));
      copied += 1;
    }
  }
  fs.writeFileSync(versionFile, JSON.stringify(
    { tag: TAG, asset: ASSET, sha256: sha, source: DOWNLOAD_URL }, null, 2) + '\n');
  fs.rmSync(zipPath, { force: true });
  fs.rmSync(extractDir, { recursive: true, force: true });
  if (!fs.existsSync(marker)) throw new Error('llama-server.exe missing after copy.');
  console.log(`fetch-llama: ready at ${destDir} (${copied} files, llama.cpp ${TAG}). Model weights are not bundled.`);
})().catch((err) => { console.error('fetch-llama:', err.message); process.exit(1); });
