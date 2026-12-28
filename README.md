# Afghan Reader

**Developer: Niaz Ur Rehman Alokozai**

Premium personal digital library & reader for Windows — dark library with
real book covers, own built-in PDF reader (no Chrome or PDF reader needed),
EPUB/TXT/DOCX reader, dictionary meanings in English / Pashto / Urdu,
shelves, notes, highlights, reading statistics. Books and data stay on
your computer; the app works offline.

## FINAL release — Windows 1.6.0 + Android 1.2.0

Made for Afghan readers with no internet and no English course: read every
English book easily, free, offline.

- **150,003-word offline dictionary** — tap any word for English / Pashto /
  Urdu meaning, example, word forms (went → go), 🔊 Speak pronunciation and
  Sentence help. No API key, no internet needed.
- **✨ Fill automatically** in Edit book: write the book name and author,
  genre, language, publisher, year, ISBN, description and cover fill in
  (Open Library + Google Books when online; free books + your library offline).
- Fast library for 300+ books, multi-select bulk shelf/favorite/finished/
  remove, sort/filter, search inside all books.
- Phone ↔ computer transfer file, reading goal ring + streak, 🏆 finished
  badge, and a confetti celebration with Pashto congratulations when you
  finish a book — share your achievement.
- 🎧 Audiobooks (MP3/M4A/M4B/OGG/WAV, player, speed, sleep timer, bookmarks, remembered position), Listen TTS with speed/voice/sleep/highlight, ✨ Quote of the Day share card.
- Golden Afghanistan map login, real covers, own PDF reader, ePUB reader,
  8 free books inside, keep-me-signed-in, update reminders.

## Install (Windows)
Download the latest `AfghanReader-Setup-*.exe` (Windows) or
`AfghanReader-Android-*.apk` (Android) from Releases, then install. Desktop + Start Menu icons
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
