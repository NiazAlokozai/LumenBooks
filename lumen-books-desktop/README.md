# Afghan Reader — Desktop (Electron)

**Developer: Niaz Ur Rehman Alokozai**

Installable Windows app for **Afghan Reader**, the offline personal library &
reader (`../lumen-books-app`: Python stdlib + SQLite server + `static/`
frontend). The end user needs **no Python, sees no black window, and no
browser** — double-click the desktop icon and the library opens.

## How it works

```
Afghan Reader.exe (Electron shell, src/main.js)
  ├─ stages server/ + static/  →  %APPDATA%\Afghan Reader\app-runtime\
  │     (refreshed every launch; data\ and backups\ beside them are
  │      never touched, so the library survives updates + uninstall)
  ├─ spawns bundled Python:  resources\python\python.exe server\app.py
  │     --port <free 127.0.0.1 port> --no-browser   (windowsHide: no console)
  ├─ shows a splash, polls http://127.0.0.1:<port>/ until ready
  └─ opens the library window; kills the backend on quit
```

Why staging into userData? `server/app.py` derives `DATA_DIR`, `BACKUP_DIR`
and `STATIC_DIR` from its own location (`ROOT` = parent of `server/`) and
has no environment override yet. The install folder must not hold the
user's library, so the shell copies the (tiny) code + frontend next to the
data. A redesigned `static/` drops in unchanged — it is re-copied on every
launch, and the shell loads the app generically over localhost.

The shell also passes `LUMEN_DATA_DIR`, `LUMEN_BACKUP_DIR` and
`LUMEN_STATIC_DIR` pointing at the staged locations. They are ignored by
today's `app.py`; if the change below is applied later, nothing moves.

### Proposed app.py change (optional, not required)

In `lumen-books-app/server/app.py`, replace lines 15–17:

```python
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data"); FILES_DIR = os.path.join(DATA_DIR, "files")
BACKUP_DIR = os.path.join(ROOT, "backups"); STATIC_DIR = os.path.join(ROOT, "static")
```

with:

```python
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.environ.get("LUMEN_DATA_DIR") or os.path.join(ROOT, "data")
FILES_DIR = os.path.join(DATA_DIR, "files")
BACKUP_DIR = os.environ.get("LUMEN_BACKUP_DIR") or os.path.join(ROOT, "backups")
STATIC_DIR = os.environ.get("LUMEN_STATIC_DIR") or os.path.join(ROOT, "static")
```

(`os` is already imported.) Default behaviour is identical; the desktop
shell's env vars then take effect with zero data migration, because they
already point at the staged folders.

## Where the library lives

| What | Path (Windows) |
|---|---|
| Program | `%LOCALAPPDATA%\Programs\Afghan Reader\` (per-user install, no admin) |
| Library data (DB + book files) | `%APPDATA%\Afghan Reader\app-runtime\data\` |
| Backups | `%APPDATA%\Afghan Reader\app-runtime\backups\` |
| Backend log | `%APPDATA%\Afghan Reader\logs\backend.log` |

File → **Open Library Data Folder** opens the data folder from inside the
app. Uninstalling does **not** delete the library
(`deleteAppDataOnUninstall: false`).

## Build the Windows installer

On Windows (or via GitHub Actions, see below):

```bat
cd lumen-books-desktop
npm install
npm run dist:win
```

`dist:win` runs, in order:

1. `scripts/sync-app.js` — copies `server/` + `static/` from
   `../lumen-books-app` (override with `LUMEN_APP_DIR`) into `app-payload/`.
2. `scripts/fetch-python.js` — downloads the pinned CPython **3.12.8
   embeddable amd64** zip from python.org into `resources/python/`
   (stdlib-only app; the embeddable build includes sqlite3).
3. `scripts/fetch-llama.js` — downloads the pinned llama.cpp **b13815**
   Windows CPU x64 runtime (`llama-b13815-bin-win-cpu-x64.zip` from
   ggml-org/llama.cpp, SHA-256 verified against the GitHub release
   digest when published) into `llama/` (`llama-server.exe` + DLLs),
   shipped as `extraResources` `llama/`.
4. `electron-builder --win nsis` — produces
   `dist\AfghanReader-Setup-<version>.exe`.

Installer behaviour (NSIS): assisted wizard (`oneClick: false`), per-user
(`perMachine: false`, no admin prompt), changeable install folder, desktop
+ Start Menu shortcuts, standard uninstaller.

### GitHub Actions

`.github/workflows/build-windows.yml` builds on `windows-latest`
(Node 20, `npm ci`, sync payload, fetch Python, electron-builder) and
uploads the `.exe` as an artifact. GitHub only runs workflows from the
**repository root**, so either keep `lumen-books-app/` and
`lumen-books-desktop/` side by side in one repo and copy the workflow to
the root (default `DESKTOP_DIR=lumen-books-desktop`), or make this folder
the repo root, commit a synced `app-payload/`, and set `DESKTOP_DIR=.`.
Nothing here pushes anywhere by itself.

## Offline AI (Qwen3-0.6B)

Settings → **Offline AI** offers a one-time 484 MB model download
(Qwen3-0.6B Q4_K_M GGUF, Apache-2.0, SHA-256 verified, resumable).
**The weights are never in the installer** — only the llama.cpp runtime
above is bundled. After download, summaries / Ask / explain / translate /
flashcards / quiz / reading plans run fully offline via a local
`llama-server` subprocess (127.0.0.1, 4096 context, ~1.5 GB RAM while
answering, stopped when idle). The model lives in the library data
folder (`app-runtime/data/models/`), so updates keep it. A Gemini/OpenAI
key stays optional for Online AI and is never required.

## Sizes (estimate)

| Piece | Size |
|---|---|
| Electron runtime (Chromium + Node) | ~170 MB unpacked, the bulk of the installer |
| Python 3.12 embeddable | ~11 MB zip / ~17 MB unpacked |
| App payload (server + static) | < 1 MB today |
| **Installer (.exe)** | **~85–100 MB** |
| **Installed** | **~200 MB** + the user's books |

That is the normal Electron trade-off: a big download in exchange for a
real double-click app with no Python/browser setup. (For scale, the
sibling Farman Electron build's Windows portable zip is 110 MB.)

## Develop / test

```bash
npm install
npm start            # dev run; uses ../lumen-books-app + system python3
npm run check        # node --check on shell + scripts
```

Dev overrides: `LUMEN_APP_DIR=/path/to/lumen-books-app`,
`LUMEN_PYTHON=/path/to/python`. Smoke test (headless-friendly):

```bash
LUMEN_SMOKE_TEST=1 LUMEN_SCREENSHOT=/tmp/lumen.png xvfb-run -a npx electron . --no-sandbox
```

A Linux AppImage can be built with `npm run dist:linux` (uses system
`python3` at runtime; the bundled Python is Windows-only).

## Updating

Bump `version` in `package.json`, rebuild, and ship the new
`AfghanReader-Setup-<version>.exe`. Installing over the old version keeps
shortcuts and — because data lives in `%APPDATA%`, outside the program
folder — the whole library, settings and backups. On first launch the new
`server/` + `static/` are staged over the old code automatically.


## Version 1.5.1 — corrected Afghanistan map

Login golden map rebuilt from Natural Earth border coordinates with correct
shape and Wakhan corridor; Kabul, Herat, Kandahar, Mazar-i-Sharif and
Jalalabad placed by real coordinates. 3D tilt, rivers, mountains, trees
and animated routes kept.

## Version 1.5.0 — 12,880-word offline dictionary + golden map login

- Offline dictionary now has **12,880 words** with English, Pashto and Urdu meanings — about **2,000 more reader words** added, all available offline (EN/PS/UR).
- Login screen now shows a **golden animated map of Afghanistan**.
- Final polish and bug fixes across the library, readers and splash screen. Library, login and settings are preserved.

## Version 1.4.1 — name fix

- Starting (splash) screen now says **AFGHAN READER**; remaining old-name text in the PDF reader and launcher cleaned up. Library, login and settings are preserved.

## Version 1.4.0 — big offline dictionary

- Offline dictionary now has **10,283 words and phrases** with English, Pashto and Urdu meanings (user vocabulary file merged: 9,349 rows).
- Select a short phrase in the reader (up to 6 words) and double-click to see its meaning offline too.

## Version 1.3.0 — ePUB first-class

- Import Books shows **PDF** and **ePUB** options with their icons; both open inside Afghan Reader.
- Premium ePUB reader: real cover, Contents from the book, font size/family, line & paragraph spacing, margins, alignment, light/dark/sepia themes, Scroll or Pages mode, search in book, bookmarks, highlights, notes, click-a-word dictionary (English/Pashto/Urdu), progress and last position restored.
- Windows file association: double-clicking an **.epub** or **.pdf** file (also .txt/.docx) can open it with Afghan Reader — it imports the book if new and opens the reader directly.
