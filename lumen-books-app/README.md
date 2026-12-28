# Lumen Books
Premium personal digital library & reader. Offline, on your computer only.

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
Download books from your Drive **Books** folder to your computer, then in Lumen Books use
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
- PDFs open in **Lumen's own reader** (canvas rendering, not the browser
  viewer): continuous scroll / one page / two pages, zoom, fit page/width,
  rotate, page thumbnails, contents outline, search in book, selectable
  text, bookmarks/notes per page. No Chrome or PDF reader required.
- **Dictionary:** double-click a difficult word (or click it in a PDF) for
  its meaning in English, پښتو (Pashto) and اردو (Urdu), with example.
  A 500+ word offline glossary is bundled; with internet, other words are
  looked up online once and then saved on the computer for offline use.
  Save words to the Notebook vocabulary list.
