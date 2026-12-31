#!/usr/bin/env python3
"""Continue Reading must open the SAME book at its exact saved page.

Regression for: "Everything Is Fucked 32% page 65/201 — click Continue
Reading in detail, it doesn't open that book, it opens a new/different
book." Root causes were (1) the resume dialog used class "modal-back",
which had no CSS anywhere, so it rendered invisibly at the bottom of the
page and the library stayed clickable, (2) a remembered "Start from
beginning" choice silently restarted even Continue Reading clicks, and
(3) openReader/openDetail/PdfReader had no stale-response guards, so a
slow earlier book could render over the book clicked last.

The Node harness below extracts the real handlers/renderers from app.js
(desktop + Android), generates the dashboard card, library row and detail
panel HTML for several books, extracts and clicks their actual onclick
handlers, and asserts which book id + page the reader renders.

Run: python3 tests/test_continue_reading.py   (or pytest)
"""
import pathlib, shutil, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
HOME = pathlib.Path.home()
DESKTOP_APP = ROOT / "static/js/app.js"
ANDROID_APP = HOME / "workspace/afghan-reader-android/www/js/app.js"
DESKTOP_PDF = ROOT / "static/js/pdf-reader.js"
ANDROID_PDF = HOME / "workspace/afghan-reader-android/www/js/pdf-reader.js"
DESKTOP_CSS = ROOT / "static/css/app.css"
ANDROID_CSS = HOME / "workspace/afghan-reader-android/www/css/app.css"

HARNESS = r"""
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(process.argv[2], "utf8");

function extractFn(name) {
  const m = new RegExp("(^|\\n)(async )?function " + name + "\\(").exec(src);
  assert(m, name + " not found");
  const start = m.index + m[1].length;
  let p = src.indexOf("(", start), pd = 0; /* skip params (opts={} defaults) */
  for (; p < src.length; p++) {
    if (src[p] === "(") pd++;
    else if (src[p] === ")" && --pd === 0) break;
  }
  let i = src.indexOf("{", p), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced " + name);
}
function extractConst(name) {
  const at = src.indexOf("const " + name + "=");
  assert(at >= 0, name + " not found");
  const end = src.indexOf(";\n", at);
  return src.slice(at, end + 1);
}

/* ---- fake DOM: just enough for detail panel + resume dialog ---- */
const registry = [];
class El {
  constructor(tag) {
    this.tagName = tag; this.className = ""; this.id = ""; this.dataset = {};
    this.style = {}; this._html = ""; this._btns = []; this.removed = false;
    this.onclick = null;
  }
  set innerHTML(v) {
    this._html = v;
    this._btns = [...v.matchAll(/data-r="(\w+)"/g)].map(m => {
      const b = new El("button"); b.dataset.r = m[1]; return b;
    });
  }
  get innerHTML() { return this._html; }
  querySelectorAll(sel) { return sel === "[data-r]" ? this._btns : []; }
  querySelector(sel) {
    if (sel === "#resumeRemember") return { checked: !!sandbox.__remember };
    return null;
  }
  remove() {
    this.removed = true;
    const i = registry.indexOf(this); if (i >= 0) registry.splice(i, 1);
  }
}
const store = new Map();
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  token: "t", books: [], shelves: [], readerState: null, timerInt: null,
  openReaderSeq: 0, detailSeq: 0, cancelResumeDialog: null,
  filter: { mode: "list" }, selectMode: false, selectedBooks: new Set(),
  __renders: [], __delays: {}, __remember: false, __lastPanel: null,
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k), clear: () => store.clear(),
  },
  document: {
    createElement: tag => new El(tag),
    body: { appendChild(el) {
      registry.push(el);
      if (String(el.className).includes("detail-panel")) sandbox.__lastPanel = el;
    } },
    querySelector(sel) {
      if (!sel.startsWith("#")) return null;
      return registry.find(e => e.id === sel.slice(1) && !e.removed) || null;
    },
    querySelectorAll: () => [],
    __reset() { registry.length = 0; sandbox.__lastPanel = null; },
    __registry: registry,
  },
  toast() {}, applyLanguage() {},
  $: sel => sandbox.document.querySelector(sel),
  $$: () => [],
  renderReader() {
    sandbox.__renders.push({ id: sandbox.readerState.book.id,
                             page: sandbox.readerState.page,
                             title: sandbox.readerState.book.title });
  },
  async api(path) {
    const d = sandbox.__delays[path] || 0;
    if (d) await new Promise(r => setTimeout(r, d));
    const m = /\/api\/books\/(\d+)(\/content|\/notes)?/.exec(path);
    const book = sandbox.books.find(b => b.id === Number(m[1]));
    if (m[2] === "/content") return { kind: "pdf", pages: book.pages };
    if (m[2] === "/notes") return { notes: [] };
    return { book };
  },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const code = [
  extractConst("esc"), extractConst("PALETTES"), extractConst("GENRE_PAT"),
  extractFn("hashStr"), extractFn("coverHtml"), extractFn("statusLabel"),
  extractFn("bookCard"), extractFn("libItemHtml"), extractFn("fmtSize"),
  extractFn("storedPosition"), extractFn("closeDetail"),
  extractFn("openDetail"), extractFn("chooseResumePlace"),
  extractFn("openReader"),
].join("\n");

const driver = `
globalThis.__done = (async () => {
  const checks = [];
  const ok = (name, cond, extra) => {
    if (!cond) throw new Error("FAIL " + name + " " + (extra || ""));
    checks.push(name);
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fresh = () => ([
    { id: 11, title: "Everything Is Fucked", author: "Mark Manson", format: "pdf",
      status: "reading", progress: 32, pages: 201, favorite: 0, rating: 0,
      shelves: [], genre: "", description: "", cover_name: "", file_size: 1000,
      added_at: "2026-12-01", last_opened: "2026-12-31",
      position: { page: 65, chapter: 0, scroll: 0 } },
    { id: 22, title: "Other Book", author: "Someone Else", format: "pdf",
      status: "reading", progress: 10, pages: 50, favorite: 0, rating: 0,
      shelves: [], genre: "", description: "", cover_name: "", file_size: 1000,
      added_at: "2026-12-02", last_opened: "2026-12-30",
      position: { page: 5, chapter: 0, scroll: 0 } },
    { id: 33, title: "Brand New Book", author: "New Author", format: "pdf",
      status: "want", progress: 0, pages: 100, favorite: 0, rating: 0,
      shelves: [], genre: "", description: "", cover_name: "", file_size: 1000,
      added_at: "2026-12-03", last_opened: "", position: {} },
  ]);
  function reset(pref) {
    books = fresh(); readerState = null; __renders.length = 0;
    __delays = {}; __remember = false; cancelResumeDialog = null;
    localStorage.clear();
    if (pref) localStorage.setItem("lumen_resume_pref", pref);
    document.__reset();
  }
  const last = () => __renders[__renders.length - 1];
  function clickHandler(html, label) {
    const m = new RegExp('onclick="([^"]*)">\\\\s*' + label).exec(html);
    if (!m) throw new Error("no onclick for " + label + " near: "
      + html.slice(Math.max(0, html.indexOf(label) - 200), html.indexOf(label) + 80));
    const event = { stopPropagation() {} };
    return eval(m[1]); /* the real handler string from the real HTML */
  }

  /* 1. Dashboard Continue Reading, remembered choice = "start":
        must still open THIS book at page 65, no dialog, no restart. */
  reset("start");
  await clickHandler(bookCard(books[0], { continue: true }), "Continue Reading");
  ok("dashboard continue opens same book", last().id === 11, JSON.stringify(last()));
  ok("dashboard continue exact page 65 (not 64 derived, not 1)", last().page === 65);
  ok("dashboard continue shows no resume dialog", !document.querySelector("#resumeModal"));

  /* 2. Detail Continue Reading (the reported path), pref = "start". */
  reset("start");
  await openDetail(11);
  ok("detail panel is for book 11", __lastPanel.innerHTML.includes("Everything Is Fucked")
     && __lastPanel.innerHTML.includes('data-book-id="11"'));
  await clickHandler(__lastPanel.innerHTML, "Continue Reading");
  ok("detail continue opens same book page 65",
     last().id === 11 && last().page === 65, JSON.stringify(last()));

  /* 3. Library Read on a different in-progress book. */
  reset("start");
  await clickHandler(libItemHtml(books[1], 0), "Read");
  ok("library read opens book 22 page 5", last().id === 22 && last().page === 5,
     JSON.stringify(last()));

  /* 4. New book from dashboard continue row opens at page 1. */
  reset("start");
  await clickHandler(bookCard(books[2], { continue: true }), "Continue Reading");
  ok("new book opens page 1", last().id === 33 && last().page === 1);

  /* 5. Plain Open with pref=ask: dialog is a real overlay for this book,
        says page 65, Continue opens page 65. */
  reset(null);
  const opening = openReader(11);
  await sleep(10);
  const dlg = document.querySelector("#resumeModal");
  ok("resume dialog exists", !!dlg);
  ok("resume dialog is a fixed overlay (not invisible at page bottom)",
     dlg.className.includes("overlay") && dlg.className.includes("modal-back"), dlg.className);
  ok("resume dialog is for book 11 page 65",
     String(dlg.dataset.bookId) === "11" && dlg.innerHTML.includes("page 65"));
  dlg.querySelectorAll("[data-r]").find(b => b.dataset.r === "continue").onclick();
  await opening;
  ok("dialog Continue opens book 11 page 65", last().id === 11 && last().page === 65);
  ok("dialog removed after choice", !document.querySelector("#resumeModal"));

  /* 6. Remember "start" via dialog: plain Open restarts, but a later
        Continue Reading click still continues at the exact page. */
  reset(null); __remember = true;
  const opening2 = openReader(22);
  await sleep(10);
  document.querySelector("#resumeModal").querySelectorAll("[data-r]")
    .find(b => b.dataset.r === "start").onclick();
  await opening2;
  ok("remembered start restarts plain Open at page 1",
     last().id === 22 && last().page === 1);
  ok("choice was remembered", localStorage.getItem("lumen_resume_pref") === "start");
  await clickHandler(bookCard(books[0], { continue: true }), "Continue Reading");
  ok("Continue Reading still exact page after remembered start",
     last().id === 11 && last().page === 65);

  /* 7. Race: slow book 11 clicked first, book 22 clicked second.
        The last click must win; the slow book must never render. */
  reset("continue");
  __delays = { "/api/books/11/content": 80 };
  const slow = clickHandler(bookCard(books[0], { continue: true }), "Continue Reading");
  await clickHandler(libItemHtml(books[1], 0), "Read");
  await slow; await sleep(20);
  ok("race: last click (22) wins over slow earlier book (11)",
     last().id === 22 && last().page === 5 && __renders.every(r => r.id !== 11),
     JSON.stringify(__renders));

  /* 8. Race reversed: slow 22 first, then 11. */
  reset("continue");
  __delays = { "/api/books/22/content": 80 };
  const slow2 = clickHandler(libItemHtml(books[1], 0), "Read");
  await clickHandler(bookCard(books[0], { continue: true }), "Continue Reading");
  await slow2; await sleep(20);
  ok("race reversed: last click (11) wins at page 65",
     last().id === 11 && last().page === 65 && __renders.every(r => r.id !== 22),
     JSON.stringify(__renders));

  /* 9. Stale resume dialog: dialog for 11 open, then Continue 22.
        Dialog must vanish and 11 must never render, even if its
        (now detached) button is somehow clicked. */
  reset(null);
  const staleOpen = openReader(11);
  await sleep(10);
  const staleDlg = document.querySelector("#resumeModal");
  const staleBtn = staleDlg.querySelectorAll("[data-r]")
    .find(b => b.dataset.r === "continue");
  await clickHandler(bookCard(books[1], { continue: true }), "Continue Reading");
  await staleOpen;
  ok("stale dialog removed by newer click", !document.querySelector("#resumeModal"));
  ok("newer book 22 rendered page 5", last().id === 22 && last().page === 5);
  staleBtn.onclick(); await sleep(10);
  ok("stale dialog button cannot render book 11",
     __renders.every(r => r.id !== 11), JSON.stringify(__renders));

  /* 10. String ids (dataset / JSON round-trips) open the same book. */
  reset("start");
  await openReader("11", { resume: "continue" });
  ok("string id opens book 11 page 65", last().id === 11 && last().page === 65);
  reset("start");
  await openDetail("22");
  ok("string id detail is book 22", __lastPanel.innerHTML.includes("Other Book"));
  await clickHandler(__lastPanel.innerHTML, "Continue Reading");
  ok("string id detail continue opens 22 page 5",
     last().id === 22 && last().page === 5);

  /* 11. Detail race: slow notes for 11, then detail 22 — panel stays 22. */
  reset(null);
  __delays = { "/api/books/11/notes": 80 };
  const slowDetail = openDetail(11);
  await openDetail(22);
  await slowDetail; await sleep(20);
  ok("detail race: last clicked book 22 panel wins",
     __lastPanel.innerHTML.includes("Other Book")
     && !__lastPanel.innerHTML.includes("Everything Is Fucked"));

  return checks;
})();
`;

vm.runInContext(code + driver, sandbox);
sandbox.__done.then(checks => {
  checks.forEach(c => console.log("ok - " + c));
  console.log(checks.length + " checks passed for " + process.argv[2]);
  process.exit(0); /* reader timer interval would keep node alive */
}).catch(e => { console.error(e.stack || e); process.exit(1); });
"""


def run_harness(app_js):
    node = shutil.which("node")
    assert node, "node is required for the Continue Reading harness"
    r = subprocess.run([node, "-", str(app_js)], input=HARNESS,
                       capture_output=True, text=True, timeout=60)
    print(r.stdout, end="")
    assert r.returncode == 0, f"{app_js}:\n{r.stdout}\n{r.stderr}"


def test_desktop_continue_reading():
    run_harness(DESKTOP_APP)


def test_android_continue_reading():
    run_harness(ANDROID_APP)


def test_resume_dialog_is_visible_overlay():
    for css in (DESKTOP_CSS, ANDROID_CSS):
        text = css.read_text()
        assert ".overlay.modal-back{" in text and "z-index:150" in text, css
    for app in (DESKTOP_APP, ANDROID_APP):
        assert 'el.className="overlay modal-back"' in app.read_text(), app


def test_continue_handlers_carry_book_id_and_intent():
    for app in (DESKTOP_APP, ANDROID_APP):
        text = app.read_text()
        # dashboard card + library row + detail panel
        assert text.count("{resume:'continue'}") >= 3, app
        assert "openReader(${b.id},{resume:'continue'})" in text, app
    # Android dashboard hero card
    assert "openReader(${cont[0].id},{resume:'continue'})" in ANDROID_APP.read_text()


def test_pdf_mount_cannot_paint_another_book():
    for pdf in (DESKTOP_PDF, ANDROID_PDF):
        text = pdf.read_text()
        assert "mountSeq" in text and "doc._bookId !== r.book.id" in text, pdf
        assert "if (!current())" in text, pdf


if __name__ == "__main__":
    test_desktop_continue_reading()
    test_android_continue_reading()
    test_resume_dialog_is_visible_overlay()
    test_continue_handlers_carry_book_id_and_intent()
    test_pdf_mount_cannot_paint_another_book()
    print("all Continue Reading tests passed")
