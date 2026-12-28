'use strict';
/** Pure helpers for "Open with Afghan Reader" (Windows file association).
 *  Kept dependency-free so they can be unit-tested with plain node. */
const BOOK_EXTENSIONS = ['.epub', '.pdf', '.txt', '.docx', '.mobi', '.azw3'];

function isBookFile(p) {
  if (!p || typeof p !== 'string') return false;
  const lower = p.toLowerCase();
  return BOOK_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Extract book file paths from a process argv array.
 *  Skips the executable, app path, flags and dev switches. */
function bookFilesFromArgv(argv) {
  if (!Array.isArray(argv)) return [];
  const out = [];
  for (const arg of argv.slice(1)) {
    if (!arg || typeof arg !== 'string') continue;
    if (arg.startsWith('-')) continue;              // --flag / -switch
    if (/\.asar$/i.test(arg)) continue;            // packaged app archive
    if (isBookFile(arg) && !out.includes(arg)) out.push(arg);
  }
  return out;
}

module.exports = { BOOK_EXTENSIONS, isBookFile, bookFilesFromArgv };
