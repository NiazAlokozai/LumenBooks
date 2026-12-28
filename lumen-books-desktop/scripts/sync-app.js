'use strict';
/**
 * Copy the pristine app payload (server/ + static/) from the sibling
 * lumen-books-app checkout into ./app-payload for electron-builder
 * extraResources. Data, backups and tests are never copied.
 * Override the source with LUMEN_APP_DIR=/path/to/lumen-books-app.
 * If app-payload already exists and no source is found (e.g. a release
 * tarball), keep it and succeed.
 */
const fs = require('fs');
const path = require('path');

const dest = path.join(__dirname, '..', 'app-payload');
const candidates = [
  process.env.LUMEN_APP_DIR,
  path.join(__dirname, '..', '..', 'lumen-books-app')
].filter(Boolean);
const src = candidates.find((d) =>
  fs.existsSync(path.join(d, 'server', 'app.py')) &&
  fs.existsSync(path.join(d, 'static', 'index.html')));

if (!src) {
  if (fs.existsSync(path.join(dest, 'server', 'app.py'))) {
    console.log('sync-app: no lumen-books-app source found; keeping existing app-payload/.');
    process.exit(0);
  }
  console.error('sync-app: lumen-books-app not found. Set LUMEN_APP_DIR to its path.');
  process.exit(1);
}

for (const part of ['server', 'static', 'starter-books']) {
  fs.rmSync(path.join(dest, part), { recursive: true, force: true });
  fs.cpSync(path.join(src, part), path.join(dest, part), {
    recursive: true,
    filter: (p) => !p.includes('__pycache__')
  });
}
console.log(`sync-app: copied server/ + static/ from ${src} -> ${dest}`);
