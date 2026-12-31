"use strict";
/* Afghan Reader own PDF reader — Mozilla pdf.js rendering pages to canvas.
   No browser PDF viewer, no Chrome, no external PDF reader needed.
   Works fully offline inside the installed app. */
const PdfReader = (() => {
  let doc = null, lib = null, pages = [], observer = null, thumbObserver = null;
  let rendering = new Set(), searchHits = [], searchIdx = -1, saveTimer = null, restoring = false, mountSeq = 0;

  const root = () => document.getElementById("pdfRoot");
  const scroller = () => document.getElementById("pdfScroll");
  const state = () => readerState.pdf;

  async function mount() {
    const r = readerState; if (!r || r.content.kind !== "pdf") return;
    const bookId = r.book.id, seq = ++mountSeq;
    /* A slower earlier book must never paint over the book clicked last. */
    const current = () => seq === mountSeq && readerState && readerState.book.id === bookId;
    const el = root(); if (!el) return;
    el.innerHTML = `<div class="pdf-loading">Opening book in Afghan Reader…</div>`;
    try {
      lib = await loadPdfJs();
      if (!current()) return;
      if (!doc || doc._bookId !== bookId) {
        if (doc) { try { doc.destroy(); } catch (e) {} doc = null; }
        const blob = await apiBlob(`/api/books/${bookId}/file`);
        if (!current()) return;
        const data = new Uint8Array(await blob.arrayBuffer());
        const loaded = await lib.getDocument({ data, useSystemFonts: true }).promise;
        if (!current()) { try { loaded.destroy(); } catch (e) {} return; }
        doc = loaded;
        doc._bookId = bookId;
        r.content.pages = doc.numPages;
        const outline = await loadOutline(doc);
        if (!current()) return;
        r.pdf.outline = outline;
      }
      restoring = true;
      await buildPages();
      if (!current()) { restoring = false; return; }
      goto(r.page || 1, false);
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      if (!current()) { restoring = false; return; }
      goto(r.page || 1, false);
      restoring = false;
      renderThumbs();
      const inp = document.getElementById("pdfPageInput");
      if (inp) inp.max = doc.numPages;
      const tot = document.getElementById("pdfTotal");
      if (tot) tot.textContent = doc.numPages;
      if (r.showToc) refreshToc();
    } catch (e) {
      el.innerHTML = `<div class="pdf-loading">Could not open this PDF in Afghan Reader.<br>
        <span class="small">${esc(e.message || e)}</span><br><br>
        <button class="btn small" onclick="downloadBook(${r.book.id})">Download original file</button></div>`;
    }
  }

  async function loadOutline(d) {
    d = d || doc;
    try {
      const outline = await d.getOutline();
      if (!outline || !outline.length) return [];
      const flat = [];
      const walk = async (items, depth) => {
        for (const it of items) {
          let page = 1;
          try {
            let dest = it.dest;
            if (typeof dest === "string") dest = await d.getDestination(dest);
            if (dest && dest[0]) page = (await d.getPageIndex(dest[0])) + 1;
          } catch (e) {}
          flat.push({ title: it.title || "Section", page, depth });
          if (it.items && it.items.length) await walk(it.items, depth + 1);
        }
      };
      await walk(outline, 0);
      return flat;
    } catch (e) { return []; }
  }

  function refreshToc() {
    const t = document.getElementById("tocPanel");
    if (t) t.outerHTML = tocPanelHtml();
  }

  async function pageSize(n, d) {
    const page = await (d || doc).getPage(n);
    const vp = page.getViewport({ scale: 1, rotation: state().rotation });
    return { w: vp.width, h: vp.height };
  }

  function scaleFor(size) {
    const s = state(), sc = scroller();
    const availW = Math.max(320, (sc ? sc.clientWidth : 900) - 56);
    const availH = Math.max(320, (sc ? sc.clientHeight : 700) - 48);
    const per = s.mode === "two" ? (availW - 24) / 2 : availW;
    if (s.zoom === "fit-width") return per / size.w;
    if (s.zoom === "fit-page") return Math.min(per / size.w, availH / size.h);
    return s.zoom; // numeric custom zoom
  }

  async function buildPages() {
    const r = readerState, s = state(), el = root(), myDoc = doc;
    if (!el || !doc) return;
    if (observer) observer.disconnect();
    rendering = new Set();
    const first = await pageSize(1, myDoc);
    if (doc !== myDoc || readerState !== r) return; /* book changed mid-build */
    const scale = scaleFor(first);
    s._scale = scale;
    const w = Math.round(first.w * scale), h = Math.round(first.h * scale);
    let nums = [];
    if (s.mode === "scroll") nums = Array.from({ length: doc.numPages }, (_, i) => i + 1);
    else if (s.mode === "two") nums = [r.page, r.page + 1].filter(n => n <= doc.numPages);
    else nums = [r.page];
    el.className = "pdf-pages mode-" + s.mode;
    el.innerHTML = nums.map(n =>
      `<div class="pdf-page" data-page="${n}" style="width:${w}px;height:${h}px">
         <canvas></canvas><div class="textLayer"></div>
         <div class="pdf-pageno">${n}</div></div>`).join("");
    pages = [...el.querySelectorAll(".pdf-page")];
    observer = new IntersectionObserver(entries => {
      if (doc !== myDoc || readerState !== r) return;
      for (const en of entries) {
        const n = +en.target.dataset.page;
        if (en.isIntersecting) {
          renderPage(en.target, n);
          if (!restoring && s.mode === "scroll" && en.intersectionRatio > 0.35) setCurrent(n);
        }
      }
    }, { root: scroller(), rootMargin: "600px 0px", threshold: [0, 0.35, 0.6] });
    pages.forEach(p => observer.observe(p));
    // render the current page immediately even before observer fires
    const cur = pages.find(p => +p.dataset.page === r.page) || pages[0];
    if (cur) renderPage(cur, +cur.dataset.page);
    if (s.mode === "two" && pages[1]) renderPage(pages[1], +pages[1].dataset.page);
    updateZoomLabel();
  }

  async function renderPage(div, n) {
    const myDoc = doc;
    if (!myDoc || rendering.has(n) || div.dataset.done) return;
    rendering.add(n);
    try {
      const page = await myDoc.getPage(n);
      if (doc !== myDoc) { rendering.delete(n); return; }
      const s = state();
      const base = page.getViewport({ scale: 1, rotation: s.rotation });
      const scale = scaleFor({ w: base.width, h: base.height });
      const vp = page.getViewport({ scale, rotation: s.rotation });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const canvas = div.querySelector("canvas");
      canvas.width = Math.round(vp.width * dpr);
      canvas.height = Math.round(vp.height * dpr);
      canvas.style.width = Math.round(vp.width) + "px";
      canvas.style.height = Math.round(vp.height) + "px";
      div.style.width = Math.round(vp.width) + "px";
      div.style.height = Math.round(vp.height) + "px";
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      // selectable text layer
      try {
        const tl = div.querySelector(".textLayer");
        tl.innerHTML = "";
        tl.style.setProperty("--scale-factor", scale);
        const textContent = await page.getTextContent();
        if (doc !== myDoc) { rendering.delete(n); return; }
        const layer = new lib.TextLayer({ textContentSource: textContent,
          container: tl, viewport: vp });
        await layer.render();
        highlightSearchIn(div);
        if (window.applyPdfHighlights) applyPdfHighlights(div, n);
      } catch (e) { /* scanned PDF: no text layer, page image still shows */ }
      div.dataset.done = "1";
    } catch (e) { /* keep placeholder; retry on scroll */ }
    rendering.delete(n);
  }

  function setCurrent(n) {
    const r = readerState;
    if (r.page === n) return;
    r.page = n;
    const inp = document.getElementById("pdfPageInput");
    if (inp) inp.value = n;
    document.querySelectorAll(".pdf-thumb").forEach(t =>
      t.classList.toggle("active", +t.dataset.page === n));
    if (window.updateBookmarkIndicator) updateBookmarkIndicator();
    clearTimeout(saveTimer);
    const bid = r.book.id;
    saveTimer = setTimeout(() => {
      if (readerState && readerState.book.id === bid) saveProgress();
    }, 700);
  }

  async function goto(n, save = true) {
    const r = readerState; if (!r) return;
    if (!doc) { r.page = Math.max(1, n); return; }
    if (doc._bookId !== r.book.id) return; /* never page through another book */
    n = Math.max(1, Math.min(doc.numPages, n));
    r.page = n;
    const inp = document.getElementById("pdfPageInput");
    if (inp) inp.value = n;
    if (state().mode === "scroll") {
      const div = pages.find(p => +p.dataset.page === n);
      if (div) { div.scrollIntoView({ block: "start" }); renderPage(div, n); }
    } else {
      await buildPages();
    }
    if (window.updateBookmarkIndicator) updateBookmarkIndicator();
    if (save) saveProgress();
  }

  async function setMode(mode) {
    state().mode = mode; saveReaderPrefs(); restoring=true; await buildPages(); await goto(readerState.page, false); restoring=false;
    document.querySelectorAll("[data-pdfmode]").forEach(b =>
      b.classList.toggle("on", b.dataset.pdfmode === mode));
  }
  function setZoom(z) {
    const s = state();
    if (z === "in" || z === "out") {
      const cur = s._scale || 1;
      s.zoom = Math.max(0.25, Math.min(4, cur * (z === "in" ? 1.2 : 1 / 1.2)));
    } else s.zoom = z;
    saveReaderPrefs(); restoring=true; buildPages().then(async()=>{await goto(readerState.page,false);restoring=false});
  }
  function updateZoomLabel() {
    const el = document.getElementById("pdfZoomLabel");
    if (el && state()._scale) el.textContent = Math.round(state()._scale * 100) + "%";
  }
  function rotate() {
    state().rotation = (state().rotation + 90) % 360;
    restoring=true; buildPages().then(async()=>{await goto(readerState.page,false);restoring=false}); renderThumbs(true);
  }

  /* thumbnails sidebar */
  async function renderThumbs(force) {
    const box = document.getElementById("pdfThumbs");
    if (!box || !doc) return;
    if (box.dataset.book == readerState.book.id && !force && box.children.length) return;
    box.dataset.book = readerState.book.id;
    box.innerHTML = Array.from({ length: doc.numPages }, (_, i) =>
      `<button class="pdf-thumb ${i + 1 === readerState.page ? "active" : ""}" data-page="${i + 1}"
         onclick="PdfReader.goto(${i + 1})"><canvas width="120" height="160"></canvas><span>${i + 1}</span></button>`).join("");
    if (thumbObserver) thumbObserver.disconnect();
    let thumbQueue = Promise.resolve();
    thumbObserver = new IntersectionObserver(entries => {
      for (const en of entries) {
        if (!en.isIntersecting || en.target.dataset.done) continue;
        en.target.dataset.done = "1";
        const n = +en.target.dataset.page;
        thumbQueue = thumbQueue.then(async () => { try {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1, rotation: state().rotation });
          const vp = page.getViewport({ scale: 120 / base.width, rotation: state().rotation });
          const canvas = en.target.querySelector("canvas");
          canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
        } catch (e) { delete en.target.dataset.done; } });
      }
    }, { root: box, rootMargin: "300px 0px" });
    box.querySelectorAll(".pdf-thumb").forEach(t => thumbObserver.observe(t));
  }

  /* search inside PDF */
  async function search(q) {
    q = (q || "").trim().toLowerCase();
    searchHits = []; searchIdx = -1;
    const label = document.getElementById("pdfSearchCount");
    if (!q || !doc) { if (label) label.textContent = ""; clearSearchMarks(); return; }
    if (label) label.textContent = "Searching…";
    for (let n = 1; n <= doc.numPages; n++) {
      try {
        const page = await doc.getPage(n);
        const tc = await page.getTextContent();
        const text = tc.items.map(i => i.str).join(" ").toLowerCase();
        let at = text.indexOf(q);
        while (at >= 0) { searchHits.push(n); at = text.indexOf(q, at + q.length); }
      } catch (e) {}
    }
    state().searchQ = q;
    if (label) label.textContent = searchHits.length ? `${searchHits.length} found` : "Not found";
    pages.forEach(highlightSearchIn);
    if (searchHits.length) nextHit(1);
  }
  function clearSearchMarks() {
    document.querySelectorAll(".textLayer .search-hit").forEach(s => s.classList.remove("search-hit"));
  }
  function highlightSearchIn(div) {
    const q = state().searchQ; if (!q) return;
    div.querySelectorAll(".textLayer span").forEach(sp => {
      if (sp.textContent.toLowerCase().includes(q)) sp.classList.add("search-hit");
    });
  }
  function nextHit(d) {
    if (!searchHits.length) return;
    searchIdx = (searchIdx + d + searchHits.length) % searchHits.length;
    const label = document.getElementById("pdfSearchCount");
    if (label) label.textContent = `${searchIdx + 1} / ${searchHits.length}`;
    goto(searchHits[searchIdx]);
    setTimeout(() => pages.forEach(highlightSearchIn), 350);
  }

  /* Plain text of one page, for Copy page. Lines are rebuilt from the
     text items: a new line on hasEOL or a y jump, a space only where the
     horizontal gap says there is one (so split word fragments stay whole). */
  async function getPageText(n) {
    n = Math.max(1, n || (readerState ? readerState.page : 1));
    if (doc) {
      try {
        const page = await doc.getPage(Math.min(n, doc.numPages));
        const tc = await page.getTextContent();
        let out = "", lastY = null, lastEndX = null;
        for (const item of tc.items) {
          if (!item || typeof item.str !== "string") continue;
          const x = item.transform ? item.transform[4] : 0;
          const y = item.transform ? item.transform[5] : 0;
          if (lastY !== null && Math.abs(y - lastY) > 2) {
            if (!out.endsWith("\n")) out += "\n";
          } else if (lastEndX !== null && out && !/[\s-]$/.test(out)
              && !/^[\s.,;:!?%)\]]/.test(item.str)
              && x - lastEndX > Math.max(1, (item.height || 10) * 0.25)) {
            out += " ";
          }
          out += item.str;
          if (item.hasEOL && !out.endsWith("\n")) out += "\n";
          lastY = y;
          lastEndX = x + (item.width || 0);
        }
        const text = out.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n")
          .replace(/\n{3,}/g, "\n\n").trim();
        if (text) return text;
      } catch (e) { /* fall through to the rendered text layer */ }
    }
    const div = pages.find(pg => +pg.dataset.page === n);
    if (div) return [...div.querySelectorAll(".textLayer span")]
      .map(sp => sp.textContent).join(" ").replace(/\s+/g, " ").trim();
    return "";
  }
  function currentPageText() {
    return getPageText(readerState ? readerState.page : 1);
  }

  function destroy() {
    mountSeq++; /* cancel any in-flight mount */
    clearTimeout(saveTimer);
    if (observer) observer.disconnect();
    if (thumbObserver) thumbObserver.disconnect();
    if (doc) { try { doc.destroy(); } catch (e) {} doc = null; }
    pages = []; searchHits = [];
  }

  return { mount, goto, setMode, setZoom, rotate, search, nextHit, destroy,
           getPageText, currentPageText,
           get numPages() { return doc ? doc.numPages : 0; } };
})();
