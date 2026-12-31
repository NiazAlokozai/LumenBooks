"use strict";
/* Afghan Reader exact-highlight regression tests (no dependencies).
   Run: node tests/test_highlight_exact.js
   Bug: selecting some words on a PDF page highlighted the WHOLE LINE,
   because a pdf.js text-layer span is a whole line and the paint tagged
   every intersected span; the repaint tagged every span sharing a word
   with the quote. These tests extract the real highlight block from
   both app.js copies (PC + Android www) and run it against a small
   fake DOM: live paint, anchor capture/repaint, legacy quote repaint,
   multi-span partial selections, chapter (ePUB/TXT) text, remove/undo. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

/* ---------- minimal fake DOM (elements, text, Range, TreeWalker) ---------- */
class TextNode {
  constructor(text) { this.nodeType = 3; this.textContent = text; this.parentNode = null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
}
function matches(el, sel) {
  return sel.split(",").some(part => {
    part = part.trim();
    const attr = part.match(/\[([\w-]+)(?:="([^"]*)")?\]/);
    if (attr) {
      const key = attr[1].replace(/^data-/, "").replace(/-(\w)/g, (_, c) => c.toUpperCase());
      const val = el.dataset[key];
      if (val === undefined) return false;
      if (attr[2] !== undefined && String(val) !== attr[2]) return false;
      part = part.replace(attr[0], "");
    }
    const id = part.match(/#([\w-]+)/);
    if (id) { if (el.id !== id[1]) return false; part = part.replace(id[0], ""); }
    const classes = [...part.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
    if (!classes.every(c => el.classList.contains(c))) return false;
    const tag = part.replace(/\.[\w-]+/g, "").trim();
    return !tag || el.tagName === tag.toUpperCase();
  });
}
class El {
  constructor(tag) {
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.children = [];
    this.parentNode = null; this.dataset = {}; this.id = ""; this.title = "";
    this._className = "";
    const self = this;
    this.classList = {
      add(...cs) { const s = new Set(self._className.split(/\s+/).filter(Boolean));
        cs.forEach(c => s.add(c)); self._className = [...s].join(" "); },
      remove(...cs) { const s = new Set(self._className.split(/\s+/).filter(Boolean));
        cs.forEach(c => s.delete(c)); self._className = [...s].join(" "); },
      contains(c) { return self._className.split(/\s+/).includes(c); },
    };
  }
  get className() { return this._className; }
  set className(v) { this._className = v; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get textContent() { return this.children.map(c => c.textContent).join(""); }
  set textContent(v) { this.children = v ? [new TextNode(v)] : [];
    this.children.forEach(c => c.parentNode = this); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  replaceWith(node) { const p = this.parentNode, i = p.children.indexOf(this);
    node.parentNode = p; p.children.splice(i, 1, node); }
  closest(sel) { let n = this;
    while (n && n.nodeType === 1) { if (matches(n, sel)) return n; n = n.parentNode; }
    return null; }
  querySelectorAll(sel) { const out = [];
    const walk = n => { for (const c of n.children) if (c.nodeType === 1) {
      if (matches(c, sel)) out.push(c); walk(c); } };
    walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function ancestors(n) { const a = []; let x = n;
  while (x) { a.unshift(x); x = x.parentNode; } return a; }
function cmpBoundary(aNode, aOff, bNode, bOff) {
  if (aNode === bNode) return Math.sign(aOff - bOff);
  const aa = ancestors(aNode), ba = ancestors(bNode);
  if (aa.includes(bNode)) { /* b is ancestor of a */
    const child = aa[aa.indexOf(bNode) + 1];
    return bNode.children.indexOf(child) < bOff ? -1 : 1; }
  if (ba.includes(aNode)) {
    const child = ba[ba.indexOf(aNode) + 1];
    return aNode.children.indexOf(child) < aOff ? 1 : -1; }
  let i = 0; while (aa[i] === ba[i]) i++;
  if (!aa[i - 1]) throw new Error("different trees");
  return Math.sign(aa[i - 1].children.indexOf(aa[i]) - ba[i - 1].children.indexOf(ba[i]));
}
class Range {
  constructor() { this.startContainer = null; this.startOffset = 0;
    this.endContainer = null; this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer &&
    this.startOffset === this.endOffset; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
  selectNodeContents(el) { this.setStart(el, 0); this.setEnd(el, el.children.length); }
  cloneRange() { const r = new Range();
    r.setStart(this.startContainer, this.startOffset);
    r.setEnd(this.endContainer, this.endOffset); return r; }
  get commonAncestorContainer() {
    const aa = ancestors(this.startContainer), ba = ancestors(this.endContainer);
    let last = null; for (let i = 0; aa[i] && aa[i] === ba[i]; i++) last = aa[i];
    return last; }
  comparePoint(node, off) {
    if (cmpBoundary(node, off, this.startContainer, this.startOffset) < 0) return -1;
    if (cmpBoundary(node, off, this.endContainer, this.endOffset) > 0) return 1;
    return 0; }
  toString() {
    let root = this.commonAncestorContainer;
    while (root.parentNode) root = root.parentNode;
    const texts = []; const walk = n => { if (n.nodeType === 3) texts.push(n);
      else n.children.forEach(walk); };
    walk(root);
    return texts.map(node => {
      const len = node.textContent.length;
      const a = this.comparePoint(node, 0) >= 0 ? 0 :
        (node === this.startContainer ? this.startOffset : len);
      const b = this.comparePoint(node, len) <= 0 ? len :
        (node === this.endContainer ? this.endOffset : 0);
      return b > a ? node.textContent.slice(a, b) : "";
    }).join(""); }
  surroundContents(mark) {
    const node = this.startContainer;
    assert.strictEqual(node, this.endContainer, "fake surround: one text node");
    const t = node.textContent, a = this.startOffset, b = this.endOffset;
    const parent = node.parentNode, i = parent.children.indexOf(node);
    const repl = [];
    if (a > 0) repl.push(new TextNode(t.slice(0, a)));
    mark.appendChild(new TextNode(t.slice(a, b))); repl.push(mark);
    if (b < t.length) repl.push(new TextNode(t.slice(b)));
    repl.forEach(n => n.parentNode = parent);
    parent.children.splice(i, 1, ...repl); }
}
function makeDocument() {
  const docRoot = new El("html");
  return {
    _root: docRoot,
    createElement: tag => new El(tag),
    createTextNode: t => new TextNode(t),
    createRange: () => new Range(),
    createTreeWalker(root) {
      const texts = []; const walk = n => { if (n.nodeType === 3) texts.push(n);
        else n.children.forEach(walk); };
      walk(root); let i = -1;
      return { currentNode: null, nextNode() {
        this.currentNode = texts[++i] || null; return this.currentNode; } }; },
    querySelector: sel => docRoot.querySelector(sel),
    querySelectorAll: sel => docRoot.querySelectorAll(sel),
    addEventListener() {},
  };
}

/* ---------- builders ---------- */
function el(tag, cls, text) { const e = new El(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.appendChild(new TextNode(text));
  return e; }
function pdfPage(lines, pageNum) {
  const div = el("div", "pdf-page"); div.dataset.page = String(pageNum || 65);
  const layer = el("div", "textLayer");
  lines.forEach(t => layer.appendChild(el("span", "", t)));
  div.appendChild(layer);
  return { div, layer, spans: layer.children };
}
function chapterPage() {
  const page = el("div", ""); page.id = "pageText";
  const p1 = el("p", ""); p1.appendChild(new TextNode("It was "));
  p1.appendChild(el("b", "", "very bright"));
  p1.appendChild(new TextNode(" indeed today."));
  const p2 = el("p", "", "Another paragraph follows here.");
  page.appendChild(p1); page.appendChild(p2);
  return { page, p1, p2 };
}
function rangeOf(aNode, a, bNode, b) { const r = new Range();
  r.setStart(aNode, a); r.setEnd(bNode, b); return r; }
function marksIn(root) { return root.querySelectorAll("mark.hl-yellow")
  .map(m => m.textContent); }

/* ---------- load the real highlight block from an app.js ---------- */
function loadApp(file) {
  const src = fs.readFileSync(file, "utf8");
  assert.ok(!src.includes('sp.classList.add("hl-yellow"'),
    file + ": whole-span tagging must be gone");
  const a = src.indexOf("/* --- exact highlights");
  const b = src.indexOf("\nfunction toast(");
  assert.ok(a >= 0 && b > a, file + ": highlight block not found");
  const document = makeDocument();
  const calls = [];
  const sandbox = {
    console, document, NodeFilter: { SHOW_TEXT: 4 },
    window: { getSelection: () => null },
    readerState: null, setTimeout, clearTimeout,
    api: async (path, opts) => { calls.push({ path, opts }); return { id: 99 }; },
    toast: () => {},
  };
  const code = src.slice(a, b) +
    "\n({applyPdfHighlights,applyChapterHighlights,captureHighlightAnchor," +
    "markRangeExact,removeHighlight,undoRemoveHighlight,hlQuoteSegments})";
  return { fns: vm.runInNewContext(code, sandbox), sandbox, document, calls, src };
}

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log("  ok  " + name); }

async function runSuite(label, file) {
  console.log(label);
  const { fns, sandbox, document, calls, src } = loadApp(file);

  await check("live paint: some words in a line, not the whole line", () => {
    const { div, spans } = pdfPage(["The quick brown fox jumps over the lazy dog"]);
    const t = spans[0].children[0];
    const r = rangeOf(t, 4, t, 15); /* "quick brown" */
    assert.strictEqual(fns.markRangeExact(r, 7), true);
    assert.deepStrictEqual(marksIn(div), ["quick brown"]);
    assert.strictEqual(spans[0].classList.contains("hl-yellow"), false);
    assert.strictEqual(spans[0].textContent,
      "The quick brown fox jumps over the lazy dog");
  });

  await check("live paint: multi-span partial first/last lines", () => {
    const { div, spans } = pdfPage(
      ["Alpha beta gamma", "delta epsilon zeta", "eta theta iota"]);
    const r = rangeOf(spans[0].children[0], 11, spans[2].children[0], 3);
    fns.markRangeExact(r, 7);
    assert.deepStrictEqual(marksIn(div), ["gamma", "delta epsilon zeta", "eta"]);
  });

  await check("live paint: boundary-touching neighbour line stays clean", () => {
    const { div, spans } = pdfPage(["first line here", "second line here"]);
    fns.markRangeExact(rangeOf(spans[1].children[0], 0, spans[1].children[0], 6), 7);
    assert.deepStrictEqual(marksIn(div), ["second"]);
    const p2 = pdfPage(["first line here", "second line here"]);
    fns.markRangeExact(rangeOf(p2.spans[0].children[0], 6, p2.spans[0].children[0], 10), 8);
    assert.deepStrictEqual(marksIn(p2.div), ["line"]);
  });

  await check("anchor: repaint lands on the selected repeat, not the first", () => {
    const lines = ["the cat sat down", "the cat ran away"];
    const p1 = pdfPage(lines);
    const t = p1.spans[1].children[0];
    const anchor = fns.captureHighlightAnchor(rangeOf(t, 4, t, 7)); /* 2nd "cat" */
    assert.strictEqual(JSON.stringify(anchor),
      JSON.stringify({ v: 1, start: 20, end: 23 }));
    const p2 = pdfPage(lines);
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "cat", anchor: JSON.stringify(anchor) }] };
    fns.applyPdfHighlights(p2.div, 65);
    assert.deepStrictEqual(marksIn(p2.div), ["cat"]);
    assert.deepStrictEqual(marksIn(p2.spans[0]), []);
    assert.deepStrictEqual(marksIn(p2.spans[1]), ["cat"]);
    /* idempotent: applying again paints nothing twice */
    fns.applyPdfHighlights(p2.div, 65);
    assert.deepStrictEqual(marksIn(p2.div), ["cat"]);
  });

  await check("anchor: stale offsets fall back to exact quote search", () => {
    const p = pdfPage(["the cat sat down", "the cat ran away"]);
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "ran", anchor: JSON.stringify({ v: 1, start: 0, end: 3 }) }] };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.div), ["ran"]);
  });

  await check("legacy repaint: exact quote only, no word-sharing lines", () => {
    const p = pdfPage(["Selecting some words here today",
      "some other line entirely", "words words everywhere now"]);
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "some words", anchor: "" }] };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.div), ["some words"]);
    assert.deepStrictEqual(marksIn(p.spans[1]), []);
    assert.deepStrictEqual(marksIn(p.spans[2]), []);
  });

  await check("legacy repaint: repeated quote paints successive places", () => {
    const p = pdfPage(["the cat sat", "the cat ran"]);
    sandbox.readerState = { notes: [7, 8, 9].map(id =>
      ({ id, kind: "highlight", page: 65, quote: "the cat", anchor: "" })) };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.spans[0]), ["the cat"]);
    assert.deepStrictEqual(marksIn(p.spans[1]), ["the cat"]);
    assert.strictEqual(marksIn(p.div).length, 2, "third copy has nowhere to go");
  });

  await check("legacy repaint: quote across line spans + split word", () => {
    const p = pdfPage(["end of the first", "line begins here"]);
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "first line", anchor: "" }] };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.div), ["first", "line"]);
    const p2 = pdfPage(["hel", "lo world again"]);
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "hello", anchor: "" }] };
    fns.applyPdfHighlights(p2.div, 65);
    assert.deepStrictEqual(marksIn(p2.div), ["hel", "lo"]);
  });

  await check("short quote with anchor still paints exactly", () => {
    const p = pdfPage(["we go home now"]);
    const plain = "we go home now";
    sandbox.readerState = { notes: [{ id: 7, kind: "highlight", page: 65,
      quote: "go", anchor: JSON.stringify(
        { v: 1, start: plain.indexOf("go"), end: plain.indexOf("go") + 2 }) }] };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.div), ["go"]);
  });

  await check("chapter: live paint + anchor repaint across inline element", () => {
    const c1 = chapterPage();
    const startNode = c1.p1.children[0];          /* "It was " */
    const boldNode = c1.p1.children[1].children[0]; /* "very bright" */
    const r = rangeOf(startNode, 3, boldNode, 7);   /* "was very br" */
    const anchor = fns.captureHighlightAnchor(r);
    fns.markRangeExact(r, 7);
    assert.deepStrictEqual(marksIn(c1.page), ["was ", "very br"]);
    const c2 = chapterPage();
    document._root.children = [c2.page]; c2.page.parentNode = document._root;
    sandbox.readerState = { chapter: 0, notes: [{ id: 7, kind: "highlight",
      chapter: 0, quote: "was very br", anchor: JSON.stringify(anchor) }] };
    fns.applyChapterHighlights();
    assert.deepStrictEqual(marksIn(c2.page), ["was ", "very br"]);
  });

  await check("chapter legacy repaint: exact substring only", () => {
    const c = chapterPage();
    document._root.children = [c.page]; c.page.parentNode = document._root;
    sandbox.readerState = { chapter: 0, notes: [{ id: 7, kind: "highlight",
      chapter: 0, quote: "bright indeed", anchor: "" }] };
    fns.applyChapterHighlights();
    assert.deepStrictEqual(marksIn(c.page), ["bright", "indeed"]);
  });

  await check("remove unwraps marks; undo restores with anchor", async () => {
    const p = pdfPage(["Selecting some words here today"]);
    const toastEl = el("div", ""); toastEl.id = "toast";
    document._root.children = [p.div, toastEl];
    p.div.parentNode = document._root; toastEl.parentNode = document._root;
    const note = { id: 7, kind: "highlight", page: 65, chapter: 0,
      quote: "some words", text: "", color: "yellow",
      anchor: JSON.stringify({ v: 1, start: 10, end: 20 }) };
    sandbox.readerState = { book: { id: 1 }, content: { kind: "pdf" },
      chapter: 0, notes: [note] };
    fns.applyPdfHighlights(p.div, 65);
    assert.deepStrictEqual(marksIn(p.div), ["some words"]);
    await fns.removeHighlight(7);
    assert.deepStrictEqual(marksIn(p.div), []);
    assert.strictEqual(p.spans[0].textContent, "Selecting some words here today");
    await fns.undoRemoveHighlight();
    const save = calls[calls.length - 1];
    assert.strictEqual(save.opts.body.anchor, note.anchor);
    assert.deepStrictEqual(marksIn(p.div), ["some words"]);
  });

  await check("highlightSelection stores the anchor", () => {
    const at = src.indexOf("async function highlightSelection");
    const body = src.slice(at, at + 1600);
    assert.ok(body.includes("captureHighlightAnchor(range)"));
    assert.ok(body.includes("anchor:anchor?JSON.stringify(anchor)"));
    assert.ok(body.includes("markRangeExact(range") ||
      body.includes("highlightRange(range,noteId)"));
  });
}

(async () => {
  const root = path.join(__dirname, "..");
  await runSuite("PC app.js", path.join(root, "static/js/app.js"));
  const android = path.join(root, "..", "afghan-reader-android", "www/js/app.js");
  if (fs.existsSync(android)) await runSuite("Android app.js", android);
  else console.log("Android app.js not present, skipped");
  console.log("\n" + passed + " passed, 0 failed");
})().catch(e => { console.error("FAIL", e); process.exit(1); });
