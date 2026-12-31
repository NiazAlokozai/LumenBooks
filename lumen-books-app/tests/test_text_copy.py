#!/usr/bin/env python3
"""Afghan Reader PC text-copy regression tests (static checks).

Run: python3 tests/test_text_copy.py
Covers drag-select copy/highlight/share in PDF text layers and
ePUB/TXT/DOCX chapters, the floating selection toolbar, the right-click
reader menu, reader-bar Copy selected / Copy page / Copy chapter,
clipboard fallback, share citation, and that a drag selection never
opens the single-tap dictionary. No server is started.
"""
import os, re, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = open(os.path.join(ROOT, "static/js/app.js"), encoding="utf-8").read()
PDF = open(os.path.join(ROOT, "static/js/pdf-reader.js"), encoding="utf-8").read()
CSS = open(os.path.join(ROOT, "static/css/app.css"), encoding="utf-8").read()
PASS = FAIL = 0

def check(name, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1; print(f"  ok  {name}")
    else:
        FAIL += 1; print(f"FAIL  {name} {extra}")

def has(name, text, needle):
    check(name, needle in text, f"missing: {needle[:80]}")

# --- selectable text -------------------------------------------------------
has("chapters selectable (user-select:text)", CSS,
    ".reader #pageText p")
check("user-select:text rule covers page + textLayer spans",
      bool(re.search(r"#pageText div,\.textLayer,\.textLayer span\{\s*"
                     r"-webkit-user-select:text;user-select:text", CSS)))
check("no user-select:none on book text",
      not re.search(r"(#pageText|\.textLayer)[^{]*\{[^}]*user-select:none", CSS))
has("reader bar / toolbar not selectable", CSS,
    ".reader-bar,.toc,.pdf-thumbs,.sel-toolbar,.reader-ctx{")
has("PDF highlight paint is a mark inside the line-span", CSS,
    ".textLayer mark.hl-yellow{")
check("no whole-line span highlight paint", ".textLayer span.hl-yellow" not in CSS)

# --- selection plumbing ----------------------------------------------------
has("selection scoped to textLayer / chapter", APP,
    'el.closest(".textLayer,#pageText")')
has("currentReaderSelection ignores collapsed/outside", APP,
    "function currentReaderSelection()")
has("toolbar shows after pointerup drag", APP,
    'document.addEventListener("pointerup"')
has("toolbar follows keyboard selection", APP,
    'document.addEventListener("selectionchange"')
has("toolbar hidden while dragging", APP, "if(!text||selPointerDown)")
has("toolbar/menu mousedown keeps selection", APP,
    'el.addEventListener("mousedown",e=>e.preventDefault())')
has("floating toolbar element", APP, 'selActionEl("selToolbar","sel-toolbar","toolbar")')
has("toolbar positioned above selection", APP, "rect.top-h-10")
for label in ('mk("Copy"', 'mk("Highlight"', 'mk("Share"'):
    has(f"selection action {label}", APP, label)
has("toolbar hidden on scroll/resize/re-render", APP,
    'document.addEventListener("scroll",()=>hideReaderSelectionUi(),true)')
check("renderReader + closeReader hide selection UI",
      APP.count("hideReaderSelectionUi();") >= 3)

# --- right-click menu ------------------------------------------------------
has("custom contextmenu in reader", APP, 'document.addEventListener("contextmenu"')
has("context menu element", APP, 'selActionEl("readerCtxMenu","reader-ctx","menu")')
check("context menu preventDefault only inside book text",
      "e.preventDefault();" in APP
      and 'e.target.closest(".textLayer,#pageText,.pdf-scroll,.page-wrap")' in APP)
check("context menu leaves inputs/panels native",
      '".sel-toolbar,.reader-ctx,input,textarea,select,button,a"' in APP)
has("context menu offers Copy page/chapter too", APP,
    'mk(readerState.content.kind==="pdf"?"Copy page":"Copy chapter"')

# --- reader bar ------------------------------------------------------------
has("reader bar Copy selected", APP, 'onclick="copySelectedText()"')
check("reader bar Copy page (PDF) / Copy chapter (chapters)",
      'onclick="copyPageOrChapter()"' in APP
      and '${c.kind==="pdf"?"Copy page":"Copy chapter"}' in APP)

# --- clipboard + toast + Ctrl+C -------------------------------------------
has("clipboard API write", APP, "navigator.clipboard.writeText(text)")
has("execCommand fallback", APP, 'document.execCommand("copy")')
has("fallback restores selection", APP, "sel.addRange(saved)")
has("Copied toast", APP, '"Copied ✓"')
check("Ctrl+C never intercepted (no ctrl/meta copy handler)",
      "ctrlKey" not in APP and "metaKey" not in APP
      and '"copy"' not in APP.replace('execCommand("copy")', ""))

# --- share with citation ---------------------------------------------------
has("navigator.share used", APP, "navigator.share({title:")
has("share cancel stays quiet", APP, 'e.name==="AbortError"')
has("share clipboard fallback", APP, "paste it anywhere to share")
check("citation has book title + page/chapter",
      "function readerCitation()" in APP
      and 'where="page "+r.page' in APP
      and 'where="chapter "+(r.chapter+1)' in APP
      and "b.title" in APP)

# --- copy whole page / chapter --------------------------------------------
has("PdfReader.getPageText API", PDF, "async function getPageText(n)")
has("getPageText exported", PDF, "getPageText, currentPageText,")
has("page text from pdf.js text content", PDF, "page.getTextContent()")
has("page text rebuilds lines (hasEOL)", PDF, "item.hasEOL")
has("page text DOM fallback", PDF, 'querySelectorAll(".textLayer span")')
has("Copy page calls PdfReader API", APP, "PdfReader.getPageText(r.page)")
has("scanned page explained", APP, "No selectable text on this page")
has("Copy chapter plain text", APP, "function chapterPlainText(ch)")
has("chapter text keeps paragraph breaks", APP, 'querySelectorAll("p,h1,h2,h3,h4,li,blockquote,div,tr")')

# --- dictionary + highlight preserved -------------------------------------
check("drag selection (even one word) never opens dictionary",
      'if(sel&&(dragged||sel.includes(" ")||sel.includes("\\n")))return;' in APP)
has("single tap still opens dictionary", APP, "wordAtPoint(e.clientX,e.clientY)")
check("toolbar/menu clicks do not close/open dictionary",
      APP.count('closest(".dict-pop,.sel-toolbar,.reader-ctx")') >= 1
      and '".dict-pop,.sel-toolbar,.reader-ctx"' in APP)
has("highlight accepts captured selection text", APP,
    "async function highlightSelection(textOverride)")
has("highlight paints multi-node selections", APP, "function markSelectionVisual(noteId)")
check("highlight never tags a whole PDF line-span",
      'sp.classList.add("hl-yellow"' not in APP)
has("highlight paints exact range segments", APP, "function markRangeExact(range,noteId)")
has("highlight stores char-offset anchor", APP, "captureHighlightAnchor(range)")
has("highlight still saved as note", APP, 'kind:"highlight"')

# --- syntax ----------------------------------------------------------------
node = shutil.which("node")
if node:
    for f in ("static/js/app.js", "static/js/pdf-reader.js"):
        r = subprocess.run([node, "--check", os.path.join(ROOT, f)],
                           capture_output=True, text=True)
        check(f"node --check {f}", r.returncode == 0, r.stderr[:200])
else:
    print("  skip node --check (node not found)")

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
