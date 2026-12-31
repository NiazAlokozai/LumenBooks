"use strict";
/* Afghan Reader Android — text copy harness (no dependencies).
   Run: node tests/text-copy.test.js
   Functional checks extract the real helper functions from www/js and run
   them against stubs; static checks pin the toolbar/CSS/tap-guard wiring
   that needs a phone WebView to exercise for real. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(root, "www/js/app.js"), "utf8");
const pdf = fs.readFileSync(path.join(root, "www/js/pdf-reader.js"), "utf8");
const css = fs.readFileSync(path.join(root, "www/css/android.css"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log("ok - " + name);
}

/* Extract one top-level function declaration by brace balancing. */
function extract(src, name) {
  const at = src.indexOf("function " + name + "(");
  assert(at >= 0, name + " not found");
  const start = src.lastIndexOf("async ", at) === at - 6 ? at - 6 : at;
  let i = src.indexOf("{", at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced braces in " + name);
}

function makeSandbox(overrides) {
  const state = { copied: null, execValue: null, restored: false, shared: null };
  const ta = {
    value: "", style: {}, setAttribute() {}, focus() {}, select() {},
    setSelectionRange() {}, remove() {},
  };
  const sandbox = {
    console,
    window: { isSecureContext: true },
    navigator: {},
    document: {
      createElement: () => ta,
      body: { appendChild() {} },
      execCommand: cmd => { state.execValue = ta.value; return cmd === "copy"; },
      getSelection: () => ({
        rangeCount: 1,
        getRangeAt: () => ({ cloneRange: () => ({ saved: true }) }),
        removeAllRanges() {},
        addRange() { state.restored = true; },
      }),
    },
    ...overrides,
  };
  sandbox.window.Capacitor = overrides && overrides.Capacitor;
  sandbox.window.getSelection = sandbox.document.getSelection;
  return { sandbox, state, ta };
}

function loadHelpers(sandbox) {
  const src = extract(app, "copyTextToClipboard") + "\n" +
              extract(app, "shareText") + "\n({copyTextToClipboard, shareText})";
  return vm.runInNewContext(src, sandbox);
}

(async () => {
  await check("clipboard API path copies", async () => {
    const { sandbox, state } = makeSandbox();
    sandbox.navigator = { clipboard: { writeText: async t => { state.copied = t; } } };
    const { copyTextToClipboard } = loadHelpers(sandbox);
    assert.strictEqual(await copyTextToClipboard("hello book"), true);
    assert.strictEqual(state.copied, "hello book");
  });

  await check("clipboard fallback: textarea + execCommand, selection restored", async () => {
    const { sandbox, state } = makeSandbox();
    sandbox.navigator = { clipboard: { writeText: async () => { throw new Error("denied"); } } };
    const { copyTextToClipboard } = loadHelpers(sandbox);
    assert.strictEqual(await copyTextToClipboard("fallback text"), true);
    assert.strictEqual(state.execValue, "fallback text");
    assert.strictEqual(state.restored, true);
  });

  await check("clipboard fallback when API missing / empty text", async () => {
    const { sandbox, state } = makeSandbox();
    const { copyTextToClipboard } = loadHelpers(sandbox);
    assert.strictEqual(await copyTextToClipboard(""), false);
    assert.strictEqual(await copyTextToClipboard("plain"), true);
    assert.strictEqual(state.execValue, "plain");
  });

  await check("share prefers Capacitor Share plugin", async () => {
    const { sandbox, state } = makeSandbox({
      Capacitor: { Plugins: { Share: { share: async o => { state.shared = o; } } } },
    });
    sandbox.navigator = { share: async () => { throw new Error("must not be used"); } };
    const { shareText } = loadHelpers(sandbox);
    assert.strictEqual(await shareText("a quote", "My Book"), "shared");
    assert.strictEqual(state.shared.text, "a quote");
    assert.strictEqual(state.shared.title, "My Book");
  });

  await check("share uses navigator.share, else copies with honest result", async () => {
    const a = makeSandbox();
    a.sandbox.navigator = { share: async o => { a.state.shared = o; } };
    assert.strictEqual(await loadHelpers(a.sandbox).shareText("q", "T"), "shared");
    assert.strictEqual(a.state.shared.text, "q");

    const b = makeSandbox();
    b.sandbox.navigator = { clipboard: { writeText: async t => { b.state.copied = t; } } };
    assert.strictEqual(await loadHelpers(b.sandbox).shareText("q2", "T"), "copied");
    assert.strictEqual(b.state.copied, "q2");
  });

  await check("PdfReader.getPageText rebuilds lines, scanned page is empty", async () => {
    const items = [
      { str: "Hello", transform: [1, 0, 0, 1, 0, 700] },
      { str: "world", transform: [1, 0, 0, 1, 40, 700], hasEOL: true },
      { str: "Next line", transform: [1, 0, 0, 1, 0, 680] },
      { type: "beginMarkedContent" },
    ];
    const sandbox = { console, doc: { getPage: async () => ({
      getTextContent: async () => ({ items }) }) } };
    const getPageText = vm.runInNewContext(
      extract(pdf, "getPageText") + "\ngetPageText", sandbox);
    assert.strictEqual(await getPageText(1), "Hello world\nNext line");
    sandbox.doc = { getPage: async () => ({ getTextContent: async () => ({ items: [] }) }) };
    const empty = vm.runInNewContext(extract(pdf, "getPageText") + "\ngetPageText", sandbox);
    assert.strictEqual(await empty(2), "");
    sandbox.doc = null;
    const none = vm.runInNewContext(extract(pdf, "getPageText") + "\ngetPageText", sandbox);
    assert.strictEqual(await none(1), "");
  });

  await check("selection toolbar: Copy/Highlight/Share/close, cached selection", () => {
    for (const s of ['["copy","Copy"]', '["highlight","Highlight"]',
                     '["share","Share"]', '["close","✕"]',
                     'addEventListener("selectionchange"',
                     "freshSelCache", "hideSelToolbar(true,true)",
                     'el.addEventListener("mousedown"'])
      assert(app.includes(s), "missing: " + s);
    /* toolbar above selection, docked at bottom when it cannot fit */
    assert(app.includes("rect.top-h-14") && app.includes('classList.add("docked")'));
    assert(css.includes(".sel-toolbar.docked"));
    assert(/\.sel-toolbar button\{[^}]*min-height:52px/.test(css), "touch target >= 52px");
  });

  await check("copy page/chapter button + scanned-page message", () => {
    assert(app.includes("⧉ Copy page") && app.includes("⧉ Copy chapter"));
    assert(app.includes("copyPageOrChapter()"));
    assert(app.includes("PdfReader.getPageText(r.page)"));
    assert(app.includes("scanned page"));
    assert(pdf.includes("getPageText,") || pdf.includes("getPageText }"),
      "getPageText exported");
  });

  await check("tap dictionary preserved vs long-press selection", () => {
    assert(app.includes("if(sel||selToolbarVisible())return;"),
      "click must not steal a selection");
    assert(app.includes("Date.now()-tapStart.t>700"), "long press is not a tap");
    assert(app.includes('e.target.closest(".dict-pop,.dict-backdrop,.sel-toolbar")'));
    assert(app.includes("function lookupWord"), "dictionary still present");
  });

  await check("highlight paints exact characters, never a whole PDF line", () => {
    assert(app.includes("function highlightRange(range,noteId)"));
    assert(app.includes("function markRangeExact(range,noteId)"));
    assert(app.includes("captureHighlightAnchor(range)"),
      "char-offset anchor stored for exact repaint");
    assert(!app.includes('sp.classList.add("hl-yellow"'),
      "no whole line-span tagging");
    assert(app.includes('kind:"highlight"'), "highlight note still saved");
    assert(css.includes(".textLayer mark.hl-yellow"), "PDF highlight tint, no double text");
  });

  await check("user-select / touch-callout: text selectable, chrome not", () => {
    assert(/#pageText,#pageText \*,\.textLayer,\.textLayer span\{[^}]*-webkit-user-select:text;user-select:text;[^}]*-webkit-touch-callout:none/.test(css));
    assert(/\.reader-bar[^}]*-webkit-user-select:none;user-select:none/.test(css));
    assert(app.includes('addEventListener("contextmenu"'),
      "native long-press menu replaced by our toolbar");
  });

  await check("no version bump / release side effects", () => {
    assert.strictEqual(pkg.version, "1.3.4");
  });

  console.log("\n" + passed + " checks passed");
})().catch(e => { console.error(e); process.exit(1); });
