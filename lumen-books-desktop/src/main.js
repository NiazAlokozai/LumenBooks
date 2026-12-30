'use strict';
/**
 * Afghan Reader — Electron shell.
 * Developer: Niaz Ur Rehman Alokozai.
 *
 * The real app is the offline Python (stdlib + SQLite) server in
 * lumen-books-app (server/app.py + static/). This shell:
 *   1. stages server/ + static/ into <userData>/app-runtime/
 *      (data/ and backups/ live beside them and are NEVER overwritten),
 *   2. spawns a bundled Python runtime (Windows) or python3 (dev/Linux)
 *      running server/app.py on a free 127.0.0.1 port, hidden, no console,
 *   3. shows a splash, waits for HTTP readiness, opens the library window.
 *
 * Why staging? app.py derives DATA_DIR/BACKUP_DIR/STATIC_DIR from its own
 * location (ROOT = parent of server/) and has no env override yet, and the
 * install folder (Program Files / per-user Programs) must not hold the
 * user's library. Staging into userData keeps the library writable,
 * survives app updates and uninstall, and lets a redesigned static/ drop
 * in unchanged — it is re-copied on every launch.
 *
 * The shell also passes LUMEN_DATA_DIR / LUMEN_BACKUP_DIR / LUMEN_STATIC_DIR
 * pointing at the staged locations, so if app.py gains env support later
 * (see README, "Proposed app.py change") nothing moves and no data splits.
 */
const { app, BrowserWindow, Menu, dialog, shell, session } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { bookFilesFromArgv, isBookFile } = require('./open-file');

const isWin = process.platform === 'win32';
// Renamed from "Lumen Books" to "Afghan Reader": keep the data folder at its
// original location so existing libraries, books and logins survive the rename.
try { app.setPath('userData', path.join(app.getPath('appData'), 'Lumen Books')); } catch (_) {}
let mainWindow = null;
let splashWindow = null;
let backend = null;
let backendPort = null;
let quitting = false;
// Files the user double-clicked ("Open with Afghan Reader") before the
// library window was ready; delivered to the frontend once it loads.
let pendingOpenFiles = bookFilesFromArgv(process.argv);
let appUrl = null;

// ---------------------------------------------------------------- paths
function payloadDir() {
  // Where the pristine server/ + static/ come from.
  const candidates = [
    process.env.LUMEN_APP_DIR,
    app.isPackaged ? path.join(process.resourcesPath, 'app') : null,
    path.join(__dirname, '..', 'app-payload'),          // after scripts/sync-app.js
    path.join(__dirname, '..', '..', 'lumen-books-app') // dev: sibling checkout
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'server', 'app.py')) &&
        fs.existsSync(path.join(dir, 'static', 'index.html'))) return dir;
  }
  return null;
}

function runtimeDir() { return path.join(app.getPath('userData'), 'app-runtime'); }

function llamaServerExe() {
  // Offline AI engine (llama.cpp), bundled as extraResources llama/.
  // The Qwen3 model weights are not bundled; the backend downloads them
  // only when the user taps Download in Settings.
  if (process.env.LUMEN_LLAMA_SERVER) return process.env.LUMEN_LLAMA_SERVER;
  const names = isWin ? ['llama-server.exe'] : ['llama-server', 'llama-server.exe'];
  const dirs = [
    app.isPackaged ? path.join(process.resourcesPath, 'llama') : null,
    path.join(__dirname, '..', 'llama'),            // dev: scripts/fetch-llama.js
    path.join(__dirname, '..', '..', 'llama')
  ].filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const exe = path.join(dir, name);
      if (fs.existsSync(exe)) return exe;
    }
  }
  return '';
}

function pythonExe() {
  if (process.env.LUMEN_PYTHON) return process.env.LUMEN_PYTHON;
  const bundled = isWin ? [
    app.isPackaged ? path.join(process.resourcesPath, 'python', 'python.exe') : null,
    path.join(__dirname, '..', 'resources', 'python', 'python.exe')
  ].filter(Boolean) : []; // bundled runtime is Windows-only
  for (const exe of bundled) if (fs.existsSync(exe)) return exe;
  return isWin ? 'python' : 'python3'; // dev fallback: system Python
}

// ------------------------------------------------------------- staging
function stagePayload(src) {
  const dest = runtimeDir();
  fs.mkdirSync(path.join(dest, 'data', 'files'), { recursive: true });
  fs.mkdirSync(path.join(dest, 'backups'), { recursive: true });
  // Refresh code + frontend every launch (tiny); never touch data/backups.
  for (const part of ['server', 'static', 'starter-books']) {
    // Replace wholesale so files removed in a redesign don't linger.
    fs.rmSync(path.join(dest, part), { recursive: true, force: true });
    fs.cpSync(path.join(src, part), path.join(dest, part), {
      recursive: true, force: true,
      filter: (p) => !p.includes('__pycache__')
    });
  }
  return dest;
}

// -------------------------------------------------------------- backend
// Prefer a FIXED port: the sign-in token lives in localStorage, which the
// browser scopes to the origin (127.0.0.1:<port>). A random port every
// launch would lose "Keep me signed in" and ask for the password again.
function tryPort(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(null));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(port)));
  });
}
async function freePort() {
  for (let port = 8777; port <= 8786; port++) {
    const got = await tryPort(port);
    if (got) return got;
  }
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function logStream() {
  const dir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'backend.log');
  try { if (fs.statSync(file).size > 1024 * 1024) fs.truncateSync(file, 0); } catch (_) {}
  return fs.createWriteStream(file, { flags: 'a' });
}

function waitReady(port, child, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    child.once('error', (err) =>
      reject(new Error(`Could not start the library engine (${err.message}).`)));
    const attempt = () => {
      if (child.exitCode !== null) {
        return reject(new Error(`Library engine stopped (exit ${child.exitCode}).`));
      }
      const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 1000 }, (res) => {
        res.resume();
        if (res.statusCode < 500) return resolve();
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error('Library engine did not start in time.'));
      setTimeout(attempt, 150);
    };
    attempt();
  });
}

async function startBackend() {
  const src = payloadDir();
  if (!src) throw new Error('App files (server/app.py + static/) were not found.');
  const staged = stagePayload(src);
  backendPort = await freePort();
  const log = logStream();
  log.write(`\n--- ${new Date().toISOString()} port=${backendPort} payload=${src}\n`);
  backend = spawn(pythonExe(), [
    path.join(staged, 'server', 'app.py'),
    '--port', String(backendPort),
    '--no-browser'
  ], {
    cwd: staged,
    windowsHide: true,          // no black console window on Windows
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      // Harmless today; honoured if app.py gains env support (same paths).
      LUMEN_DATA_DIR: path.join(staged, 'data'),
      LUMEN_BACKUP_DIR: path.join(staged, 'backups'),
      LUMEN_STATIC_DIR: path.join(staged, 'static'),
      ...(llamaServerExe() ? { LUMEN_LLAMA_SERVER: llamaServerExe() } : {})
    }
  });
  backend.stdout.pipe(log, { end: false });
  backend.stderr.pipe(log, { end: false });
  backend.on('error', (err) => log.write(`spawn error: ${err.message}\n`));
  backend.on('exit', (code) => {
    log.write(`backend exited code=${code}\n`);
    if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox('Afghan Reader',
        'The library engine stopped unexpectedly.\n' +
        `Details: ${path.join(app.getPath('userData'), 'logs', 'backend.log')}`);
      app.quit();
    }
  });
  await waitReady(backendPort, backend);
  return `http://127.0.0.1:${backendPort}`;
}

function stopBackend() {
  if (!backend || backend.exitCode !== null) return;
  const child = backend; backend = null;
  try { child.kill(); } catch (_) {}
  if (isWin && child.pid) {
    // Belt and braces: make sure no python.exe is left behind.
    setTimeout(() => {
      if (child.exitCode === null) {
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
      }
    }, 1500).unref();
  }
}

// -------------------------------------------------------------- windows
function createSplash() {
  splashWindow = new BrowserWindow({
    width: 520, height: 360, frame: false, resizable: false,
    center: true, show: true, backgroundColor: '#14100c',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function isLocalUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname === '127.0.0.1' && Number(u.port) === backendPort;
  } catch (_) { return false; }
}

function createMainWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1280, height: 820, minWidth: 960, minHeight: 640,
    show: false, backgroundColor: '#14100c', title: 'Afghan Reader',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  // External links open in the system browser, never inside the library.
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (!isLocalUrl(target) && /^https?:\/\//i.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!isLocalUrl(target)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    }
  });
  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    splashWindow = null;
    mainWindow.show();
    maybeSmokeTest();
  });
  appUrl = url;
  const first = pendingOpenFiles.shift();
  mainWindow.loadURL(first ? `${url}/?openfile=${encodeURIComponent(first)}` : url);
  mainWindow.webContents.once('did-finish-load', () => {
    const rest = pendingOpenFiles; pendingOpenFiles = [];
    rest.forEach((f) => deliverOpenFile(f));
  });
}

// Send a double-clicked book file to the already-open library window;
// the frontend imports it (or finds the existing copy) and opens the reader.
function deliverOpenFile(file) {
  if (!isBookFile(file)) return;
  if (!mainWindow || mainWindow.isDestroyed()) { pendingOpenFiles.push(file); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  mainWindow.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent('afghan-open-file', { detail: ${JSON.stringify(file)} }))`
  ).catch(() => {});
}

// Exports (merged PDFs, backups…) land in Downloads with a clear name.
function setupDownloads() {
  session.defaultSession.on('will-download', (_event, item) => {
    const dir = app.getPath('downloads');
    let name = item.getFilename() || 'afghan-reader-download';
    let target = path.join(dir, name);
    for (let i = 1; fs.existsSync(target); i++) {
      const ext = path.extname(name);
      target = path.join(dir, `${path.basename(name, ext)} (${i})${ext}`);
    }
    item.setSavePath(target);
  });
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Book (PDF / ePUB)…',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const r = await dialog.showOpenDialog(mainWindow, {
              title: 'Open a book in Afghan Reader',
              filters: [
                { name: 'Books (PDF, ePUB)', extensions: ['pdf', 'epub'] },
                { name: 'All book types', extensions: ['pdf', 'epub', 'txt', 'docx', 'mobi', 'azw3'] }
              ],
              properties: ['openFile']
            });
            if (!r.canceled && r.filePaths[0]) deliverOpenFile(r.filePaths[0]);
          }
        },
        {
          label: 'Open Library Data Folder',
          click: () => shell.openPath(runtimeDir())
        },
        { type: 'separator' },
        isWin ? { role: 'quit', label: 'Exit' } : { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' }, { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [{
        label: 'About Afghan Reader',
        click: () => dialog.showMessageBox(mainWindow, {
          type: 'info', title: 'About Afghan Reader',
          message: `Afghan Reader ${app.getVersion()}\nDeveloper: Niaz Ur Rehman Alokozai`,
          detail: 'Your personal digital library. Offline — books stay on this computer.\n' +
                  `Library data: ${runtimeDir()}`
        })
      }]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Dev/CI smoke hook: LUMEN_SMOKE_TEST=1 LUMEN_SCREENSHOT=/path.png electron .
function maybeSmokeTest() {
  if (!process.env.LUMEN_SMOKE_TEST) return;
  setTimeout(async () => {
    try {
      if (process.env.LUMEN_SCREENSHOT && mainWindow) {
        const img = await mainWindow.webContents.capturePage();
        fs.writeFileSync(process.env.LUMEN_SCREENSHOT, img.toPNG());
      }
      console.log('SMOKE_OK', await mainWindow.webContents.executeJavaScript('document.title'));
    } catch (err) {
      console.error('SMOKE_FAIL', err.message);
      process.exitCode = 1;
    }
    app.quit();
  }, 2500);
}

// ----------------------------------------------------------------- app
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const files = bookFilesFromArgv(argv);
    if (files.length) files.forEach(deliverOpenFile);
    else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  // macOS: Finder "Open With" delivers files through this event.
  app.on('open-file', (event, file) => { event.preventDefault(); deliverOpenFile(file); });

  app.whenReady().then(async () => {
    buildMenu();
    setupDownloads();
    createSplash();
    try {
      const url = await startBackend();
      createMainWindow(url);
    } catch (err) {
      if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
      dialog.showErrorBox('Afghan Reader could not start',
        `${err.message}\n\nDetails: ${path.join(app.getPath('userData'), 'logs', 'backend.log')}`);
      app.quit();
    }
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; stopBackend(); });
  process.on('exit', stopBackend);
}
