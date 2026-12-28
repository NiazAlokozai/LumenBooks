# Afghan Reader

**Developer: Niaz Ur Rehman Alokozai**

Premium personal digital library & reader for Windows — dark library with
real book covers, own built-in PDF reader (no Chrome or PDF reader needed),
EPUB/TXT/DOCX reader, dictionary meanings in English / Pashto / Urdu,
shelves, notes, highlights, reading statistics. Books and data stay on
your computer; the app works offline.

## Install (Windows)
Download `AfghanReader-Setup-1.0.0.exe` from the Actions build artifacts
(or Releases), double-click, Next → Install. Desktop + Start Menu icons
are created. No Python, no browser, no PDF reader needed.

## Build the installer
GitHub Actions: **Actions → Build Windows installer → Run workflow**
(also runs on `v*` tags). It builds on `windows-latest` and uploads
`AfghanReader-Setup-*.exe` as the `AfghanReader-Windows-Setup` artifact.

## Layout
- `lumen-books-app/` — the app (Python stdlib + SQLite server, `static/` frontend,
  bundled Mozilla pdf.js under `static/vendor/pdfjs/`, Apache-2.0)
- `lumen-books-desktop/` — Electron shell + electron-builder NSIS config;
  `scripts/sync-app.js` copies app server+static into `app-payload/`,
  `scripts/fetch-python.js` downloads the bundled CPython embeddable runtime
- `.github/workflows/build-windows.yml` — installer build (repo root)

## Run from source
```
cd lumen-books-app && python server/app.py   # http://127.0.0.1:8777
```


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
