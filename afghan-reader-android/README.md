# Afghan Reader for Android

Developer: **Niaz Ur Rehman Alokozai**

Premium offline book reader for Android phones: golden Afghanistan map login,
PDF + ePUB + TXT + DOCX reading inside the app, real book covers, library
grid/list/search, shelves, notebook, bookmarks/highlights, reading progress,
and a **12,997-word offline dictionary + 26,849 word forms (every verb/noun/adjective/adverb form translates)** (English / پښتو / اردو) — click a
word in a book to see its meaning. English / Pashto / Dari interface with RTL.

Books are copied into the app and stay on the phone (IndexedDB storage).
No account, no server, no internet needed for reading.

Honest limits: PDF Tools (merge/split) are a desktop option for now;
MOBI/AZW3 files are stored but not rendered (convert to EPUB/PDF).
No AI features: reading, the offline dictionary and Auto-Organize
(Open Library / Google Books metadata, only when online) are built in. Android updates are installed as a new APK from the GitHub
release page.

Build: Capacitor 6 wrapping the shared web UI with an on-phone JS backend
(`www/js/android-api.js`). CI: `.github/workflows/build-android.yml`
produces `AfghanReader-Android-1.0.0.apk` (debug-signed, installable;
allow "Install unknown apps" for your browser/file manager once).
