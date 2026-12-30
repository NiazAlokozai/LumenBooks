# Afghan Reader

**Developer: Niaz Ur Rehman Alokozai**
Premium personal digital library & reader. Offline, on your computer only.

## FINAL — Windows 1.6.0 + Android 1.2.0
Built for Afghan people with no internet and no English course, so they can read
every English book easily and gain knowledge.
- **150,000-word offline dictionary** (English / پښتو / اردو, every word form),
  🔊 Speak pronunciation and Sentence help. No API key needed — the old
  Dictionary API option was removed.
- ✨ **Edit Book auto-fill**: write the book name, tap the correct match, and
  author / genre / language / publisher / year / ISBN / description / cover
  fill automatically (Open Library + Google Books online; free starter books
  and your library offline).
- Fast library for 300+ books (books load as you scroll), ☑ Select many books
  for bulk shelf / favorite / status / remove.
- Search inside all books with match snippets and counts.
- 📱 Phone ↔ Computer transfer file: move the whole library with one file.
- Daily goal ring + reading streak, 8 free books, golden Afghanistan map.

## Offline AI — 1.6.9 (Qwen3-0.6B, download on tap)
Settings → **Offline AI**: one-time **484 MB** download (Qwen3-0.6B Q4_K_M
GGUF, Apache-2.0, SHA-256 verified, pause/resume). The weights are **not**
in the installer/zip and download only when the user taps Download; they
live in `data/models/`. After that, with **no internet and no API key**:
Offline AI long summaries, **Ask this book** (answers only from the book,
with citations), explain/translate a paragraph (EN↔Pashto/Urdu/Dari —
small model, may be imperfect; the dictionary stays exact), chapter
summary, flashcards, quiz and reading plans. Inference is a bundled
llama.cpp `llama-server` subprocess on 127.0.0.1 (4096 context, ~1.5 GB
RAM while answering, stops when idle). Online AI (Gemini/OpenAI key)
remains optional and is never required; Offline/Online is chosen per
summary and per question.

## Design
A dark, book-first library (in the spirit of Grimoire / Booklore / Octary):
near-black warm charcoal with an amber accent and elegant serif type.
The left sidebar holds Search, Dashboard, All Books, Authors, Notebook,
your Libraries (shelves) and reading lists with counts; the top bar shows
"Library: <view>", a grid/list toggle, search and **Import Books**.
Books appear as a dense grid of large portrait covers — real cover images
fill the card, and books without a cover get generated artwork with the
title and author typeset on the cover. Clicking a book opens a detail
panel from the right. The reader offers sepia (default), light and dark
themes, a two-page spread, table of contents, bookmarks and notes.
**Dark is the default**; light mode is available in Settings → Appearance
and is remembered. English / پښتو / دری with right-to-left layout.

## Start
- Windows: double-click `Start-LumenBooks.bat` (needs Python from python.org). Keep the black window open.
- It opens http://127.0.0.1:8777 in your browser.
- First time: create your library account. Then Import Books or load demonstration books.

## Import from Google Drive
Download books from your Drive **Books** folder to your computer, then in Afghan Reader use
**Import Folder** or drag the files in. PDF, EPUB, TXT, DOCX, MOBI/AZW3.
No Drive login inside the app — your account stays private.

## Your data
Books, notes and progress live in the `data` folder. Backups are dated zip files in `backups`
and never overwrite older ones. Updating: close the black window, extract the new zip into
this folder with **Replace**, restart, press Ctrl+F5. Your library stays safe.
Never delete the whole app folder.

## Honest limits
- MOBI/AZW3: stored with metadata, not rendered yet — convert to EPUB/PDF to read here.
- DOCX: text extracted as chapters; original layout may differ.
- PDF pen/drawing annotation is not included; Highlights & Notes are stored per book/page.

## Real covers, own PDF reader, dictionary
- PDF books show their **actual cover**: page 1 is rendered with bundled
  Mozilla pdf.js (Apache-2.0, `static/vendor/pdfjs/`) on import, and books
  already in the library without a cover are backfilled automatically when
  the library opens — no re-import needed.
- PDFs open in **Afghan Reader's own reader** (canvas rendering, not the browser
  viewer): continuous scroll / one page / two pages, zoom, fit page/width,
  rotate, page thumbnails, contents outline, search in book, selectable
  text, bookmarks/notes per page. No Chrome or PDF reader required.
- **Dictionary:** double-click a difficult word (or click it in a PDF) for
  its meaning in English, پښتو (Pashto) and اردو (Urdu), with example.
  A 500+ word offline glossary is bundled; with internet, other words are
  looked up online once and then saved on the computer for offline use.
  Save words to the Notebook vocabulary list.

Optional API: Settings → Dictionary & Translation API lets you paste your own
Gemini or OpenAI-compatible API key for better meanings. It is stored only on
your computer, shown masked, removable, and never included in backups, exports
or the program zip. Without a key, the offline glossary and free online lookup
still work.

## Updates
Current version: **1.0.0**. When the app starts (and from Settings → Updates →
**Check for updates**) it asks GitHub whether a newer release exists at
https://github.com/NiazAlokozai/LumenBooks/releases — no account or key
needed, and offline it simply stays silent. If a new version is out, a banner
shows what's new with **Download update**, **Remind me later** (3 days) and
**Skip this version**. Nothing is ever installed without your click.
Automatic checking can be turned off in Settings → Updates.

### Releasing a new version (developer)
1. Bump `VERSION` in `server/app.py` **and** `version` in
   `lumen-books-desktop/package.json` to the same number, e.g. `1.0.1`.
2. Push to GitHub; the Actions workflow builds `AfghanReader-Setup-1.0.1.exe`.
3. Publish a GitHub Release tagged `v1.0.1` with that installer attached and
   short notes — installed apps will remind their users to update.


## Version 1.5.2 — every word form translates

- Dictionary now understands **every form of every word**: past/participle/-ing/-s verb forms, plurals, comparative/superlative, adverbs and noun/adjective family forms (-tion, -ness, -ful, -able...), plus all articles, prepositions, pronouns, conjunctions and helping verbs (the, of, would, shall...).
- **150,003-word offline glossary** (gzip-compressed, ~8.7 MB) plus 81,390 stored derived forms and morphology at lookup; popup shows the exact tapped form first, e.g. "went → go · past form", "children → child · plural form", "quickly → quick · adverb form", with English/Pashto/Urdu meaning for that form.
- Android 1.0.1 has the same fix.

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
