#!/usr/bin/env python3
"""Afghan Reader workflow tests — run: python3 tests/test_workflow.py"""
import base64, io, json, os, shutil, subprocess, sys, tempfile, time, urllib.parse, urllib.request, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PASS = FAIL = 0
def check(name, cond, extra=""):
    global PASS, FAIL
    if cond: PASS += 1; print(f"  ok  {name}")
    else: FAIL += 1; print(f"FAIL  {name} {extra}")

def make_epub():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
        z.writestr("OEBPS/content.opf", '''<?xml version="1.0"?>
        <package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
        <dc:title>Test Voyage</dc:title><dc:creator>Jane Tester</dc:creator><dc:language>en</dc:language>
        <dc:date>2024-01-01</dc:date></metadata>
        <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
        <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
        <item id="pic" href="pic.png" media-type="image/png"/></manifest>
        <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>''')
        z.writestr("OEBPS/nav.xhtml", '<html><body><nav><ol><li><a href="c1.xhtml">The Great Departure</a></li><li><a href="c2.xhtml">Safe Arrival</a></li></ol></nav></body></html>')
        z.writestr("OEBPS/pic.png", base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII="))
        z.writestr("OEBPS/c1.xhtml", '<html><head><title>Departure</title></head><body><h1>Departure</h1><p>The remarkable ship left at dawn. Focus matters.</p><img src="pic.png"/></body></html>')
        z.writestr("OEBPS/c2.xhtml", "<html><head><title>Arrival</title></head><body><h1>Arrival</h1><p>They arrived safely.</p></body></html>")
    return buf.getvalue()
def make_docx():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("docProps/core.xml", '<cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Docx Notes</dc:title><dc:creator>Doc Writer</dc:creator></cp:coreProperties>')
        z.writestr("word/document.xml", '<w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Chapter 1</w:t></w:r></w:p><w:p><w:r><w:t>Hello from docx.</w:t></w:r></w:p></w:body></w:document>')
    return buf.getvalue()
def make_pdf(text="Hello PDF world"):
    sys.path.insert(0, os.path.join(ROOT, "server"))
    import importlib.util
    spec = importlib.util.spec_from_file_location("lumenapp", os.path.join(ROOT, "server", "app.py"))
    mod = importlib.util.module_from_spec(spec)
    # avoid running server: module only defines; but it creates dirs under ROOT - fine
    spec.loader.exec_module(mod)
    return mod.text_to_pdf(text + "\nSecond line here.", "Sample PDF"), mod

def main():
    tmp = tempfile.mkdtemp(prefix="lumen-test-")
    app = os.path.join(tmp, "app")
    shutil.copytree(ROOT, app, ignore=shutil.ignore_patterns("data", "backups", "__pycache__"))
    os.makedirs(os.path.join(app, "data", "files")); os.makedirs(os.path.join(app, "backups"))
    port = 18777
    proc = subprocess.Popen([sys.executable, os.path.join(app, "server", "app.py"),
                             "--port", str(port), "--no-browser"],
                            env=dict(os.environ, LUMEN_METADATA_OFFLINE="1"),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    token = ""
    def req(path, body=None, raw=False):
        r = urllib.request.Request(base + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
            method="POST" if body is not None else "GET")
        try:
            with urllib.request.urlopen(r, timeout=20) as resp:
                data = resp.read()
                return (resp.status, data, resp.headers) if raw else json.loads(data or b"{}")
        except urllib.error.HTTPError as e:
            data = e.read()
            if raw: return e.code, data, e.headers
            raise AssertionError(f"{path} -> {e.code} {data[:200]}")
    try:
        for _ in range(50):
            try: req("/api/status"); break
            except Exception: time.sleep(0.2)
        st = req("/api/status"); check("setup needed first", st["setup_done"] is False)
        d = req("/api/setup", {"name": "Reader", "username": "admin", "password": "test1234"})
        token = d["token"]; check("setup + token", bool(token))
        books = req("/api/books")["books"]
        check("8 free books auto-added on setup", len(books) == 8 and all("Free Books" in b["shelves"] for b in books), str([(b["title"],b["shelves"]) for b in books]))
        fb = req("/api/free-books/load", {}); check("free books dedupe", fb["added"] == [] and fb["present"] == 8)
        d = req("/api/demo/load", {}); check("demo loads 3 (free already present)", len(d["ids"]) == 3)
        books = req("/api/books")["books"]; check("books listed", len(books) == 11)
        check("demo marked", sum(1 for b in books if b["demo"]) == 3)
        epub = make_epub(); docx = make_docx(); pdf, mod = make_pdf()
        imp = req("/api/books/import", {"files": [
            {"name": "voyage.epub", "data": base64.b64encode(epub).decode()},
            {"name": "notes.docx", "data": base64.b64encode(docx).decode()},
            {"name": "sample.PDF", "data": base64.b64encode(pdf).decode()},
            {"name": "plain.txt", "data": base64.b64encode(b"Chapter 1\nPlain text book about focus.\n").decode()},
            {"name": "bad.exe", "data": base64.b64encode(b"MZ").decode()}]})
        check("import 4 ok 1 error", len(imp["imported"]) == 4 and len(imp["errors"]) == 1, str(imp))
        many = req("/api/books/import", {"files": [
            {"name": f"many-{i}.txt", "data": base64.b64encode(f"Chapter 1\nBook number {i} unique text {i*7}.\n".encode()).decode()}
            for i in range(10)]})
        check("import 10 files at once", len(many["imported"]) == 10 and not many["errors"], str(many))
        # bulk/folder robustness: 303 files incl. corrupt PDF, a duplicate and
        # a large PDF must finish with a summary, never hang on one file
        big_pdf = pdf + b"\n% padding\n" + b"x" * (3 * 1024 * 1024)
        bulk_files = [{"name": f"bulk-{i}.txt",
                       "data": base64.b64encode(f"Chapter 1\nBulk book {i} text {i*13}.\n".encode()).decode()}
                      for i in range(300)]
        bulk_files += [{"name": "corrupt.pdf", "data": base64.b64encode(b"not a pdf at all").decode()},
                       {"name": "bulk-0-copy.txt", "data": bulk_files[0]["data"]},
                       {"name": "large.pdf", "data": base64.b64encode(big_pdf).decode()}]
        t0 = time.time()
        bulk = req("/api/books/import", {"fast": True, "files": bulk_files})
        check("bulk 303 import finishes", time.time() - t0 < 60, f"{time.time()-t0:.1f}s")
        check("bulk 303 summary", len(bulk["imported"]) == 301 and len(bulk["duplicates"]) == 1
              and len(bulk["errors"]) == 1, str({k: len(v) for k, v in bulk.items()}))
        bulk2 = req("/api/books/import", {"fast": True, "files": bulk_files[:20]})
        check("bulk re-import all duplicates (resume)", not bulk2["imported"] and len(bulk2["duplicates"]) == 20)
        # remove-from-library keep-notes option
        victim = bulk["imported"][0]
        req(f"/api/books/{victim}/notes", {"kind": "note", "text": "keep me"})
        req(f"/api/books/{victim}/delete", {"keep_notes": True})
        kept = [n for n in req("/api/notes/all")["notes"] if n["text"] == "keep me"]
        check("remove book keeps notes", len(kept) == 1 and kept[0]["book_id"] is None)
        check("removed book gone", all(b["id"] != victim for b in req("/api/books")["books"]))
        books = req("/api/books")["books"]
        by_fmt = {b["format"]: b for b in books if not b["demo"]}
        check("epub metadata", by_fmt["epub"]["title"] == "Test Voyage" and by_fmt["epub"]["author"] == "Jane Tester")
        check("docx metadata", by_fmt["docx"]["title"] == "Docx Notes")
        content = req(f"/api/books/{by_fmt['epub']['id']}/content")
        check("epub chapters", content["kind"] == "chapters" and len(content["chapters"]) == 2)
        check("epub chapter title from nav TOC", content["chapters"][0]["title"] == "The Great Departure"
              and content["chapters"][1]["title"] == "Safe Arrival", str([c["title"] for c in content["chapters"]]))
        check("epub format marked", content.get("format") == "epub")
        check("epub inline image", "data:image/png;base64," in content["chapters"][0]["html"])
        check("epub chapter words", content["chapters"][0].get("words", 0) >= 5)
        # dedupe: importing the same epub again returns the existing book
        again = req("/api/books/import", {"files": [{"name": "voyage-copy.epub",
                    "data": base64.b64encode(epub).decode()}]})
        check("epub dedupe same file", again["duplicates"][0] == by_fmt["epub"]["id"] and not again["imported"])
        # open-file path import (Windows double-click route)
        epub_path = os.path.join(tmp, "double-clicked.epub")
        with open(epub_path, "wb") as fh: fh.write(epub)
        opened = req("/api/books/import-path", {"path": epub_path})
        check("import-path opens existing epub", opened["id"] == by_fmt["epub"]["id"])
        pdf_path = os.path.join(tmp, "double-clicked.pdf")
        with open(pdf_path, "wb") as fh: fh.write(pdf)
        opened = req("/api/books/import-path", {"path": pdf_path})
        check("import-path opens existing pdf", opened["id"] == by_fmt["pdf"]["id"])
        try:
            req("/api/books/import-path", {"path": os.path.join(tmp, "missing.epub")}); ok = False
        except AssertionError: ok = True
        check("import-path missing file clear error", ok)
        content = req(f"/api/books/{by_fmt['docx']['id']}/content")
        check("docx readable", "Hello from docx" in content["chapters"][0]["html"])
        content = req(f"/api/books/{by_fmt['pdf']['id']}/content")
        check("pdf content kind", content["kind"] == "pdf" and content["pages"] >= 1)
        code, raw, headers = req(f"/api/books/{by_fmt['pdf']['id']}/file", raw=True)
        check("pdf inline mime", headers.get_content_type() == "application/pdf" and raw[:4] == b"%PDF")
        check("pdf inline disposition", "inline" in (headers.get("Content-Disposition") or ""))
        # --- book summary: offline extractive, honest when no text ---
        _rich_sents = [
            "Knowledge gives courage to every learner who reads with patience and hope each day.",
            "Education helps a community grow stronger because knowledge is shared with every family.",
            "Dr. Ahmad said that courage and knowledge together can change a whole village school.",
            "Children learn imagination and determination when teachers encourage questions and careful reading.",
            "Perseverance means continuing with education even when difficult lessons make learning feel slow.",
            "A community that values knowledge will protect its library and support every young reader.",
            "Courage helps students speak, ask questions, and share new knowledge with their friends.",
            "Development begins when education gives people opportunity, confidence, and useful skills for work.",
            "Understanding grows slowly when readers compare ideas and discuss difficult words together.",
            "Imagination opens doors that fear cannot close for a child who loves stories.",
            "Teachers build determination by praising effort, patience, and honest work in every lesson.",
            "Opportunity comes to learners who prepare themselves with knowledge before the chance arrives.",
            "Reading every day strengthens memory, language, courage, and understanding in a quiet way.",
            "A strong community shares books, knowledge, and encouragement with neighbours who need help.",
            "Education is not only information, because real learning changes habits, choices, and character.",
            "Difficult words become easier when students meet them again inside meaningful stories.",
            "Knowledge without courage stays silent, but courage without knowledge can make mistakes.",
            "The village celebrated its library because education had given every family new opportunity."]
        _rich = "Chapter 1\n" + " ".join(_rich_sents) + "\n"
        _imp = req("/api/books/import", {"files": [
            {"name": "summary-rich.txt", "data": base64.b64encode(_rich.encode()).decode()}]})
        _sum = req(f"/api/books/{_imp['imported'][0]}/summary", {})["summary"]
        check("summary shape", set(_sum) == {"title", "author", "short_summary", "important_lines",
              "key_ideas", "difficult_words", "questions", "honest_note", "word_count"}, str(_sum)[:300])
        _n_sent = len([s for s in _sum["short_summary"].split(". ") if s.strip()])
        check("summary txt 5-8 own sentences", 5 <= _n_sent <= 8
              and all(s.strip().rstrip(".") in _rich for s in _sum["short_summary"].split(". ")),
              _sum["short_summary"][:300])
        check("summary txt important lines near start/middle/end",
              1 <= len(_sum["important_lines"]) <= 6 and all(
                  l["location"].startswith(("near start", "near middle", "near end"))
                  and l["text"] in _rich for l in _sum["important_lines"]), str(_sum["important_lines"]))
        check("summary txt 5 key ideas + 5 questions", len(_sum["key_ideas"]) == 5
              and len(_sum["questions"]) == 5 and all(q.endswith("?") for q in _sum["questions"]),
              str((_sum["key_ideas"], _sum["questions"])))
        check("summary txt difficult words ps/ur", 1 <= len(_sum["difficult_words"]) <= 12 and all(
              w["en"] and w["ps"] and w["ur"] and w["word"] in _rich.lower()
              for w in _sum["difficult_words"]), str(_sum["difficult_words"]))
        check("summary txt word count + honest note", _sum["word_count"] >= 200
              and "own sentences" in _sum["honest_note"], str(_sum)[:200])
        # existing fixtures: epub (remarkable ship), plain txt, sample pdf
        _esum = req(f"/api/books/{imp['imported'][0]}/summary", {})["summary"]
        check("summary epub fixture", _esum["title"] == "Test Voyage"
              and "remarkable ship" in _esum["short_summary"]
              and any(w["word"] == "remarkable" and w["ps"] and w["ur"]
                      for w in _esum["difficult_words"]), str(_esum)[:300])
        _tsum = req(f"/api/books/{imp['imported'][3]}/summary", {})["summary"]
        check("summary txt fixture", "Plain text book about focus" in _tsum["short_summary"],
              str(_tsum)[:200])
        _psum = req(f"/api/books/{imp['imported'][2]}/summary", {})["summary"]
        check("summary pdf fixture text from file", "Hello PDF world" in _psum["short_summary"]
              and _psum["important_lines"]
              and _psum["important_lines"][0]["location"].startswith("about page 1 of 1"),
              str(_psum)[:300])
        # fast-imported rich PDF has empty content_text: extract from the file
        _rich_pdf, _ = make_pdf((_rich + "\n") * 6)
        _imp = req("/api/books/import", {"fast": True, "files": [
            {"name": "summary-rich.pdf", "data": base64.b64encode(_rich_pdf).decode()}]})
        _psum = req(f"/api/books/{_imp['imported'][0]}/summary", {})["summary"]
        check("summary pdf extracted, estimated page", "knowledge" in _psum["short_summary"].lower()
              and _psum["word_count"] > 1000 and _psum["important_lines"] and all(
                  l["location"].startswith("about page ") and "(estimated)" in l["location"]
                  for l in _psum["important_lines"]), str(_psum)[:300])
        # rich docx
        _buf = io.BytesIO()
        with zipfile.ZipFile(_buf, "w") as _z:
            _z.writestr("word/document.xml", '<w:document xmlns:w="x"><w:body>' + "".join(
                f"<w:p><w:r><w:t>{s}</w:t></w:r></w:p>" for s in _rich_sents)
                + "</w:body></w:document>")
        _rich_docx = _buf.getvalue()
        _imp = req("/api/books/import", {"files": [
            {"name": "summary-rich.docx", "data": base64.b64encode(_rich_docx).decode()}]})
        _dsum = req(f"/api/books/{_imp['imported'][0]}/summary", {})["summary"]
        check("summary docx", "knowledge" in _dsum["short_summary"].lower()
              and len(_dsum["key_ideas"]) == 5, str(_dsum)[:300])
        # scanned PDF (blank page, no text): honest note, empty sections, no fake
        _scanned = mod.build_pdf([(595, 842, b"", [])])
        _imp = req("/api/books/import", {"files": [
            {"name": "scanned.pdf", "data": base64.b64encode(_scanned).decode()}]})
        _ssum = req(f"/api/books/{_imp['imported'][0]}/summary", {})["summary"]
        check("summary scanned honest empty", _ssum["short_summary"] == ""
              and _ssum["important_lines"] == [] and _ssum["key_ideas"] == []
              and _ssum["difficult_words"] == [] and _ssum["questions"] == []
              and _ssum["word_count"] == 0 and "scanned" in _ssum["honest_note"]
              and "No readable text" in _ssum["honest_note"], str(_ssum)[:300])
        # audiobook: honest no-text note
        _imp = req("/api/books/import", {"files": [
            {"name": "summary-audio.ogg", "data": base64.b64encode(b"OggS" + b"\x00" * 2000).decode()}]})
        _asum = req(f"/api/books/{_imp['imported'][0]}/summary", {})["summary"]
        check("summary audiobook honest empty", _asum["short_summary"] == ""
              and _asum["questions"] == [] and "audiobook" in _asum["honest_note"], str(_asum)[:200])
        # unit: empty content_text extracts from epub/txt/docx/pdf files
        _orig_files, _stmp = mod.FILES_DIR, tempfile.mkdtemp(prefix="lumen-summary-unit-")
        try:
            mod.FILES_DIR = _stmp
            for _fmt, _name, _raw in (("epub", "voyage.epub", epub), ("txt", "rich.txt", _rich.encode()),
                                      ("docx", "rich.docx", _rich_docx), ("pdf", "rich.pdf", _rich_pdf)):
                with open(os.path.join(_stmp, _name), "wb") as _fh: _fh.write(_raw)
                _usum = mod.book_summary({"title": "Unit Book", "author": "", "format": _fmt,
                    "pages": 3, "content_text": "", "stored_name": _name})
                check(f"summary unit extract {_fmt} empty content",
                      bool(_usum["short_summary"]) and _usum["word_count"] > 0, str(_usum)[:200])
        finally:
            mod.FILES_DIR = _orig_files; shutil.rmtree(_stmp, ignore_errors=True)
        # search content + notes
        res = req("/api/search?q=focus")["books"]
        check("content search finds books", len(res) >= 2, str([b['title'] for b in res]))
        bid = by_fmt["epub"]["id"]
        req(f"/api/books/{bid}/notes", {"kind": "highlight", "chapter": 0, "quote": "Focus matters.", "text": ""})
        req(f"/api/books/{bid}/notes", {"kind": "bookmark", "chapter": 1, "text": "Bookmark"})
        notes = req(f"/api/books/{bid}/notes")["notes"]; check("notes saved", len(notes) == 2)
        # Save to Notebook: vocabulary in book + without book + dedupe + list
        req(f"/api/books/{bid}/notes", {"kind": "vocabulary", "chapter": 0, "quote": "purpose", "text": "reason · موخه"})
        req("/api/notes/vocabulary", {"quote": "courage", "text": "bravery · زړورتیا"})
        dup = req("/api/notes/vocabulary", {"quote": "Purpose", "text": "x"})
        alln = req("/api/notes/all")["notes"]
        voc = [n for n in alln if n["kind"] == "vocabulary"]
        check("notebook vocabulary listed", {n["quote"].lower() for n in voc} == {"purpose", "courage"}, str(voc))
        check("notebook vocab dedupe", dup.get("already") is True and len(voc) == 2)
        check("notebook orphan word title", any(n["book_title"] == "Saved words" for n in voc))
        code, raw, _ = req(f"/api/books/{bid}/export_notes?format=md", raw=True)
        check("notes export md", b"Focus matters" in raw)
        req(f"/api/books/{bid}/update", {"status": "reading", "progress": 50, "favorite": 1,
                                         "shelves": ["Fiction"], "position": {"chapter": 1}})
        b = req(f"/api/books/{bid}")["book"]
        check("update + shelf + position", b["progress"] == 50 and b["shelves"] == ["Fiction"] and b["position"]["chapter"] == 1)
        req("/api/session", {"book_id": bid, "minutes": 25, "pages": 10})
        dash = req("/api/dashboard")["dashboard"]
        check("stats minutes/streak", dash["minutes_today"] >= 25 and dash["streak"] >= 1)
        # PDF tools
        pdf_id = by_fmt["pdf"]["id"]
        out = req("/api/tools/pdf", {"op": "merge", "book_ids": [pdf_id, pdf_id]})
        merged = base64.b64decode(out["data"])
        check("merge pdf pages double", mod.pdf_page_count(merged) == mod.pdf_page_count(pdf) * 2)
        out = req("/api/tools/pdf", {"op": "extract", "book_id": pdf_id, "pages": "1"})
        check("extract 1 page", mod.pdf_page_count(base64.b64decode(out["data"])) == 1)
        out = req("/api/tools/pdf", {"op": "rotate", "book_id": pdf_id, "pages": "1", "degrees": 90})
        check("rotate produces pdf", base64.b64decode(out["data"])[:4] == b"%PDF")
        out = req("/api/tools/pdf", {"op": "insert_blank", "book_id": pdf_id, "at": 0})
        check("insert blank adds page", mod.pdf_page_count(base64.b64decode(out["data"])) == mod.pdf_page_count(pdf) + 1)
        out = req("/api/tools/pdf", {"op": "compress", "book_id": pdf_id, "save_to_library": True})
        check("compress save to library", bool(out.get("book_id")))
        # backup / restore
        bk = req("/api/backup/create", {}); check("backup created", bk["name"].endswith(".zip"))
        lst = req("/api/backup/list"); check("backup listed", len(lst["backups"]) >= 1)
        rs = req("/api/backup/restore", {"name": bk["name"]})
        check("restore with safety", bool(rs.get("safety")))
        books = req("/api/books")["books"]; check("books survive restore", len(books) >= 7)
        d = req("/api/demo/clear", {}); check("demo cleared, free books stay", d["removed"] == 3)
        books = req("/api/books")["books"]; check("real books remain", all(not b["demo"] for b in books))
        # mobi stored honestly
        mobi = bytearray(200); mobi[0x50:0x54] = (100).to_bytes(4, "big"); mobi[0x54:0x58] = (9).to_bytes(4, "big")
        mobi[100:109] = b"Mobi Book"
        imp = req("/api/books/import", {"files": [{"name": "x.mobi", "data": base64.b64encode(bytes(mobi)).decode()}]})
        content = req(f"/api/books/{imp['imported'][0]}/content")
        check("mobi honest message", content["kind"] == "unsupported" and "EPUB" in content["message"])
        # --- real covers ---
        check("pdfjs bundled", os.path.getsize(os.path.join(ROOT,"static/vendor/pdfjs/pdf.min.mjs"))>100000
              and os.path.getsize(os.path.join(ROOT,"static/vendor/pdfjs/pdf.worker.min.mjs"))>500000
              and os.path.exists(os.path.join(ROOT,"static/vendor/pdfjs/LICENSE")))
        st, raw, hd = req("/vendor/pdfjs/pdf.min.mjs", raw=True)
        check("pdfjs served as js", "javascript" in hd.get_content_type() and len(raw)>100000)
        pdfb = [b for b in req("/api/books")["books"] if b["format"]=="pdf" and not b["cover_name"]][0]
        png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
        upd = req(f"/api/books/{pdfb['id']}/update", {"cover_data": "data:image/png;base64,"+base64.b64encode(png).decode(),
                                                      "cover_source": "pdf-page"})["book"]
        check("pdf cover backfilled", bool(upd["cover_name"]) and upd["cover_source"]=="pdf-page")
        st, raw, hd = req(f"/api/books/{pdfb['id']}/cover", raw=True)
        check("cover served", raw[:4]==b"\x89PNG" and hd.get_content_type()=="image/png")
        upd = req(f"/api/books/{by_fmt['txt']['id']}/update", {"cover_source":"failed"})["book"]
        check("failed cover remembered", upd["cover_source"]=="failed" and not upd["cover_name"])
        jpg = b"\xff\xd8\xff\xe0" + b"\x00"*9000 + b"\xff\xd9"
        fake = (b"%PDF-1.4\n1 0 obj<</Subtype /Image /Width 600 /Height 900 /Filter /DCTDecode>>stream\n"
                + jpg + b"\nendstream endobj")
        got = mod.pdf_embedded_cover(fake)
        check("embedded jpeg cover fallback", bool(got) and got[0][:3]==b"\xff\xd8\xff")
        buf = io.BytesIO()
        opf = ("<?xml version=\"1.0\"?>"
          "<package xmlns=\"http://www.idpf.org/2007/opf\"><metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">"
          "<dc:title>Cover Book</dc:title><dc:creator>Ann</dc:creator><meta name=\"cover\" content=\"cov\"/></metadata>"
          "<manifest><item id=\"cov\" href=\"cover.png\" media-type=\"image/png\"/>"
          "<item id=\"c1\" href=\"c1.xhtml\" media-type=\"application/xhtml+xml\"/></manifest>"
          "<spine><itemref idref=\"c1\"/></spine></package>")
        with zipfile.ZipFile(buf,"w") as z:
            z.writestr("mimetype","application/epub+zip")
            z.writestr("META-INF/container.xml",'<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
            z.writestr("OEBPS/content.opf", opf)
            z.writestr("OEBPS/cover.png", png)
            z.writestr("OEBPS/c1.xhtml","<html><body><p>Hi</p></body></html>")
        imp = req("/api/books/import", {"files":[{"name":"cover.epub","data":base64.b64encode(buf.getvalue()).decode()}]})
        cb = [b for b in req("/api/books")["books"] if b["id"]==imp["imported"][0]][0]
        check("epub cover extracted", bool(cb["cover_name"]) and cb["cover_source"]=="epub")
        # dictionary: offline glossary + cache
        import json as _json
        import gzip as _gz
        gloss = _json.load(_gz.open(os.path.join(ROOT,"server","glossary.json.gz"), "rt", encoding="utf-8"))
        check("glossary 150000+ words", len(gloss) >= 150000, str(len(gloss)))
        check("glossary complete fields", all(all(v.get(f) for f in ("en","ex","ps","ur")) for v in gloss.values()))
        for _w in ["ikigai","purpose","longevity","mindfulness","colour","center","bookstore","unhappiness","Kabul"]:
            _e = req("/api/dictionary?word="+_w)["entry"]
            check(f"coverage/fallback {_w}", bool(_e["en"]) and bool(_e["ps"]) and bool(_e["ur"]), str(_e))
        ent = req("/api/dictionary?word=remarkable")["entry"]
        check("dictionary epub word en/ps/ur", bool(ent.get("en")) and bool(ent.get("ps")) and bool(ent.get("ur")), str(ent))
        check("dictionary glossary ps/ur", bool(ent["en"]) and bool(ent["ps"]) and bool(ent["ur"]))
        phrase = req("/api/dictionary?word=figure%20out")["entry"]
        check("dictionary phrase offline", bool(phrase.get("ps")) and bool(phrase.get("ur")), str(phrase))
        ent2 = req("/api/dictionary?word=Remarkable")["entry"]
        check("dictionary repeat lookup same", ent2["ps"] == ent["ps"])
        # word forms: every form translates offline with form label
        forms = _json.load(_gz.open(os.path.join(ROOT,"server","forms.json.gz"), "rt", encoding="utf-8"))
        check("derived forms 20000+", len(forms) >= 20000, str(len(forms)))
        for _w,_base in [("went","go"),("children","child"),("better","good"),
                         ("quickly","quick"),("happiness","happy"),("running","run"),
                         ("studies","study"),("being","be"),("teachers","teacher"),
                         ("decisions","decision"),("carefully","careful"),("wolves","wolf"),
                         ("babies","baby"),("has","have"),("does","do"),("gone","go")]:
            _e = req("/api/dictionary?word="+_w)["entry"]
            check(f"form {_w}->{_base}", _e.get("base")==_base and bool(_e["ps"]) and bool(_e["ur"]), str(_e))
        for _w in ["the","of","could","should","would","is","am","are","was","were","has","have","had","do","does","did","will","shall","may","might","must","ought","among","although","myself","however","don't","can't","i'm","it's","won't","isn't","gonna","wanna","whatever","everywhere"]:
            _e = req("/api/dictionary?word="+_w)["entry"]
            check(f"function word {_w}", bool(_e["en"]) and bool(_e["ps"]) and bool(_e["ur"]), str(_e))
        try:
            req("/api/dictionary?word=zzqxwunknownword")
            check("dictionary unknown honest", False)
        except Exception:
            check("dictionary unknown honest", True)
        # reverse dictionary: Pashto/Urdu tap -> English, offline glossary
        def rev(_w):
            return req("/api/dictionary?word=" + urllib.parse.quote(_w))["entry"]
        for _w, _eng, _label in [("کتاب", "book", "Pashto → English"),
                                 ("اوبه", "water", "Pashto → English"),
                                 ("پانی", "water", "Urdu → English"),
                                 ("ښوونځی", "school", "Pashto → English"),
                                 ("محبت", "love", "Urdu → English"),
                                 ("مینه", "love", "Pashto → English"),
                                 ("كتاب", "book", "Pashto → English"),
                                 ("کِتاب", "book", "Pashto → English")]:
            _e = rev(_w)
            check(f"reverse {_w}->{_eng}",
                  _e.get("english_word") == _eng and _e.get("reverse") is True
                  and _e.get("source") == "glossary"
                  and _e.get("form_label") == _label
                  and _e["en"].startswith(_eng + " — ")
                  and bool(_e["ps"]) and bool(_e["ur"]) and bool(_e["example"]),
                  str(_e))
        _e = rev("ښښښ")
        check("reverse unknown honest",
              _e.get("english_word") == "" and _e.get("reverse") is True
              and _e["en"].startswith("Not in offline dictionary yet")
              and bool(_e["ps"]) and bool(_e["ur"]), str(_e))
        # --- backup really contains data + size display ---
        bk3 = req("/api/backup/create", {})
        zpath = os.path.join(app, "backups", bk3["name"])
        with zipfile.ZipFile(zpath) as z:
            names = z.namelist()
            db_bytes = z.read("lumen.db") if "lumen.db" in names else b""
            file_entries = [n for n in names if n.startswith("files/") and not n.endswith("/")]
        check("backup contains database", db_bytes[:15] == b"SQLite format 3" and len(db_bytes) > 1000)
        check("backup contains book files", len(file_entries) >= 4, str(names))
        lst = req("/api/backup/list")["backups"]
        check("backup size is real bytes", lst and all(b["size"] > 0 for b in lst)
              and any(b["name"] == bk3["name"] and b["size"] == os.path.getsize(zpath) for b in lst))
        js = open(os.path.join(ROOT, "static/js/app.js"), encoding="utf-8").read()
        check("size display uses KB for small", "function fmtSize" in js and '" KB"' in js
              and "fmtSize(b.size)" in js and "(b.size/1048576).toFixed(2)" not in js)
        # --- update checker ---
        check("version compare", mod.version_newer("1.0.1", "1.0.0") and mod.version_newer("v2.0.0", "1.9.9")
              and not mod.version_newer("1.0.0", "1.0.0") and not mod.version_newer("0.9.9", "1.0.0"))
        info = mod._release_info({"tag_name": "v1.2.0", "name": "Lumen 1.2", "body": "New  things",
            "html_url": "https://example.test/rel",
            "assets": [{"browser_download_url": "https://example.test/x.txt"},
                       {"browser_download_url": "https://example.test/LumenBooks-Setup-1.2.0.exe"}]})
        check("release info picks exe", info["latest_version"] == "1.2.0"
              and info["download_url"].endswith("Setup-1.2.0.exe") and info["notes"] == "New things")
        check("app version exposed", req("/api/status").get("app_version") == mod.VERSION
              and req("/api/dashboard")["settings"].get("app_version") == mod.VERSION)
        stt = req("/api/status"); setts = req("/api/dashboard")["settings"]
        check("renamed Afghan Reader + developer", stt.get("app_display_name") == "Afghan Reader"
              and stt.get("developer") == "Niaz Ur Rehman Alokozai"
              and setts.get("app_display_name") == "Afghan Reader"
              and setts.get("developer") == "Niaz Ur Rehman Alokozai")
        check("update repo constant", mod.UPDATE_REPO == "NiazAlokozai/LumenBooks")
        html = open(os.path.join(ROOT, "static/index.html"), encoding="utf-8").read()
        check("title Afghan Reader", "<title>Afghan Reader</title>" in html)
        check("about + developer in UI", "Niaz Ur Rehman Alokozai" in js and "AFGHAN" in js
              and "Lumen Books" not in js)
        # integration: mock GitHub release v9.9.9 + second app instance
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer
        class MockRelease(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                body = json.dumps({"tag_name": "v9.9.9", "name": "Lumen Books 9.9.9",
                    "body": "Mock new features", "html_url": "https://example.test/rel",
                    "published_at": "2027-01-01T00:00:00Z",
                    "assets": [{"browser_download_url": "https://example.test/LumenBooks-Setup-9.9.9.exe"}]}).encode()
                self.send_response(200); self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        mock = HTTPServer(("127.0.0.1", 0), MockRelease)
        threading.Thread(target=mock.serve_forever, daemon=True).start()
        tmp2 = tempfile.mkdtemp(prefix="lumen-upd-")
        env = dict(os.environ, LUMEN_UPDATE_API_URL=f"http://127.0.0.1:{mock.server_address[1]}/latest",
                   LUMEN_DATA_DIR=os.path.join(tmp2, "data"), LUMEN_BACKUP_DIR=os.path.join(tmp2, "backups"))
        proc2 = subprocess.Popen([sys.executable, os.path.join(app, "server", "app.py"),
                                  "--port", "18778", "--no-browser"], env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            def req2(path, body=None, tok=""):
                r = urllib.request.Request("http://127.0.0.1:18778" + path,
                    data=json.dumps(body).encode() if body is not None else None,
                    headers={"Content-Type": "application/json", "Authorization": "Bearer " + tok},
                    method="POST" if body is not None else "GET")
                with urllib.request.urlopen(r, timeout=20) as resp:
                    return json.loads(resp.read() or b"{}")
            for _ in range(50):
                try: req2("/api/status"); break
                except Exception: time.sleep(0.2)
            tok2 = req2("/api/setup", {"name": "R", "username": "admin", "password": "test1234"})["token"]
            u = req2("/api/update/check", tok=tok2)
            check("update found + banner shows", u["update_available"] and u["should_show"]
                  and u["latest_version"] == "9.9.9" and u["download_url"].endswith("Setup-9.9.9.exe")
                  and u["notes"] == "Mock new features" and bool(u["last_checked"]), str(u))
            u = req2("/api/update/check", tok=tok2)
            check("update result cached", u.get("cached") is True and u["should_show"])
            req2("/api/update/action", {"action": "snooze", "version": "9.9.9"}, tok2)
            u = req2("/api/update/check?force=1", tok=tok2)
            check("snooze hides banner", u["update_available"] and not u["should_show"])
            req2("/api/update/action", {"action": "skip", "version": "9.9.9"}, tok=tok2)
            u = req2("/api/update/check?force=1", tok=tok2)
            check("skip hides banner", u["update_available"] and not u["should_show"])
            req2("/api/settings", {"update_auto_check": "0"}, tok2)
            u = req2("/api/update/check", tok=tok2)
            check("auto-check off respected", u["auto_check"] is False and not u["update_available"])
            u = req2("/api/update/check?force=1", tok=tok2)
            check("manual check still works", u["update_available"])
        finally:
            proc2.terminate()
            try: proc2.wait(timeout=5)
            except Exception: proc2.kill()
            mock.shutdown(); shutil.rmtree(tmp2, ignore_errors=True)
        # --- Keep me signed in ---
        import sqlite3 as _sq, hashlib as _hl
        keep = req("/api/login", {"username": "admin", "password": "test1234", "keep_signed_in": True})
        check("keep-signed-in login", keep.get("keep_signed_in") is True and bool(keep.get("expires_at")))
        sess = req("/api/login", {"username": "admin", "password": "test1234", "keep_signed_in": False})
        check("session-only login", sess.get("keep_signed_in") is False)
        check("persistent expiry ~90d, session ~12h", keep["expires_at"] > sess["expires_at"])
        _c = _sq.connect(os.path.join(app, "data", "lumen.db"))
        _rows = [r[0] for r in _c.execute("SELECT token FROM sessions")]
        check("tokens stored hashed only", keep["token"] not in _rows and sess["token"] not in _rows
              and _hl.sha256(keep["token"].encode()).hexdigest() in _rows)
        _saved = token; token = keep["token"]
        check("persistent token works", req("/api/status").get("user") == "Reader")
        token = sess["token"]
        req("/api/logout", {})
        try:
            req("/api/books"); check("sign out clears session", False)
        except AssertionError:
            check("sign out clears session", True)
        token = keep["token"]
        check("other session survives one sign-out", req("/api/status").get("user") == "Reader")
        # expiry: force-expire then token must be rejected and removed
        _c.execute("UPDATE sessions SET expires_at='2000-01-01 00:00:00' WHERE token=?",
                   (_hl.sha256(keep["token"].encode()).hexdigest(),)); _c.commit()
        check("expired persistent token rejected", req("/api/status").get("user") is None)
        # sign out everywhere
        k2 = req("/api/login", {"username": "admin", "password": "test1234", "keep_signed_in": True})
        token = k2["token"]; req("/api/logout-all", {})
        check("sign out everywhere revokes", req("/api/status").get("user") is None)
        _c.close(); token = _saved


        # --- FINAL: transfer file, search snippets, no dictionary API option ---
        token = req("/api/login", {"username": "admin", "password": "test1234"})["token"]
        _st, _raw, _h = req("/api/transfer/export", raw=True)
        _tr = json.loads(_raw)
        check("transfer export format", _tr.get("app") == "afghan-reader-transfer"
              and len(_tr.get("books") or []) >= 8 and all("data" in b for b in _tr["books"]))
        _imp = req("/api/transfer/import", {"transfer": _tr})
        check("transfer import dedupes existing", _imp["added"] == 0 and _imp["skipped"] >= 8, str(_imp))
        _new = {"app": "afghan-reader-transfer", "version": 1,
                "shelves": [{"name": "Transfer Shelf", "color": "#f2b04e"}],
                "books": [{"title": "Transfer Test Book", "author": "Phone Author", "format": "txt",
                           "file_name": "transfer-test.txt", "genre": "Fiction", "language": "English",
                           "shelves": ["Transfer Shelf"],
                           "data": base64.b64encode(b"Chapter 1\nA transferred book about courage and purpose.").decode()}],
                "notes": [{"book_title": "Transfer Test Book", "kind": "vocabulary",
                           "quote": "courage", "text": "bravery"}]}
        _imp = req("/api/transfer/import", {"transfer": _new})
        check("transfer import adds new book+note", _imp["added"] == 1 and _imp["notes_added"] >= 1, str(_imp))
        _sr = req("/api/search?q=courage")
        _hit = [b for b in _sr["books"] if b["title"] == "Transfer Test Book"]
        check("search inside books snippet", bool(_hit) and "courage" in (_hit[0].get("snippet") or "")
              and (_hit[0].get("match_count") or 0) >= 1, str(_sr)[:300])
        _set = req("/api/dashboard")["settings"]
        check("dictionary API option removed", not any(k.startswith("dict_") for k in _set), str(sorted(_set)))
        _de = req("/api/dictionary?word=purpose")["entry"]
        check("offline dictionary still works", bool(_de.get("ps")) and bool(_de.get("ur")), str(_de)[:200])
        # --- Audiobooks + Quote of the Day ---
        _wav = b"RIFF" + (36).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little") + b"\x01\x00\x01\x00\x40\x1f\x00\x00\x80\x3e\x00\x00\x02\x00\x10\x00data" + (0).to_bytes(4, "little")
        _au = req("/api/books/import", {"files": [{"name": "My Audio Story.wav",
            "data": base64.b64encode(_wav).decode()}]})
        _ab = [b for b in req("/api/books")["books"] if b["format"] == "wav"]
        check("audiobook import wav", bool(_ab) and _ab[0]["genre"] == "Audiobook", str(_au)[:200])
        if _ab:
            _ac = req(f"/api/books/{_ab[0]['id']}/content")
            check("audiobook content kind", _ac.get("kind") == "audio", str(_ac))
            # Range streaming: player must get 206 + exact bytes, not whole file
            _rq = urllib.request.Request(base + f"/api/books/{_ab[0]['id']}/file",
                headers={"Authorization": "Bearer " + token, "Range": "bytes=4-11"})
            with urllib.request.urlopen(_rq, timeout=20) as _resp:
                _chunk = _resp.read()
                check("audio range 206", _resp.status == 206 and _chunk == _wav[4:12]
                      and (_resp.headers.get("Content-Range") or "").startswith("bytes 4-11/")
                      and _resp.headers.get("Accept-Ranges") == "bytes",
                      f"{_resp.status} {_resp.headers.get('Content-Range')} {_chunk!r}")
                check("audio mime wav", (_resp.headers.get("Content-Type") or "") == "audio/wav",
                      str(_resp.headers.get("Content-Type")))
            _mp3 = b"ID3" + b"\x00" * 5000
            req("/api/books/import", {"files": [{"name": "Story.mp3",
                "data": base64.b64encode(_mp3).decode()}]})
            _mb = [b for b in req("/api/books")["books"] if b["format"] == "mp3"][0]
            _st, _data, _hd = req(f"/api/books/{_mb['id']}/file", raw=True)
            check("audio mime mp3", (_hd.get("Content-Type") or "") == "audio/mpeg"
                  and _data == _mp3, str(_hd.get("Content-Type")))
            _appjs2 = open(os.path.join(app, "static", "js", "app.js"), encoding="utf-8").read()
            check("audio streams not blob-download", "/file?token=" in _appjs2
                  and "AUDIO_MIME" in _appjs2)
        _q = req("/api/dashboard")["dashboard"].get("quote") or {}
        check("quote of the day", bool(_q.get("text")) and bool(_q.get("title")), str(_q)[:200])
        _garbled = "These oft)(en ser)(v)e as formativ(e ) (as)(ses)(sments, helping students t(o c)(onsider ho)(w the)(y ) (hav)(e gr)(o)(wn and t(o plan next st)(eps."
        check("garbled pdf quote rejected", mod.clean_quote_sentence(_garbled) is None)
        check("clean quote accepted", bool(mod.clean_quote_sentence(
            "Reading a good book every day slowly changes the way a person thinks about the whole world.")))
        _appjs = open(os.path.join(app, "static", "js", "app.js"), encoding="utf-8").read()
        check("sentence help removed", "Sentence help" not in _appjs and "sentenceHelp" not in _appjs)
        # --- Dictionary popup must exist (1.6.1 sentence-help removal deleted it) ---
        check("lookupWord defined", "async function lookupWord(word,x,y)" in _appjs
              and "let dictEntry=null" in _appjs and 'id="dictPop"' in _appjs
              and "Save to Notebook" in _appjs and "speakWord()" in _appjs)
        check("single click word lookup", ".textLayer,#pageText" in _appjs
              and "dictPointerDown" in _appjs)
        for _w in ("contrarian", "is", "am", "went"):
            _e = req("/api/dictionary?word=" + _w)["entry"]
            check("dictionary " + _w, bool(_e.get("en")) and bool(_e.get("ps")) and bool(_e.get("ur")),
                  str(_e)[:200])
        _dash = _appjs[_appjs.index("function vDashboard()"):_appjs.index("function vAuthors()")]
        check("free books card off dashboard", "freeBannerHtml" not in _dash)
        # --- Shelves: create new shelf (prompt() is unsupported in Electron/WebView) ---
        check("no prompt() for shelf creation", "prompt(" not in _appjs and "createShelf" in _appjs
              and "createShelfInline" in _appjs)
        _shelves = req("/api/books")["shelves"]
        check("Design is a default shelf", any(x["name"] == "Design" for x in _shelves), str(_shelves))
        _sh = req("/api/shelves", {"name": "Typography"})
        check("create new shelf Typography", any(x["name"] == "Typography" for x in _sh["shelves"]))
        _bid = req("/api/books")["books"][0]["id"]
        req(f"/api/books/{_bid}/update", {"shelves": ["Design", "Typography"]})
        _all = req("/api/books")["books"]
        check("book assigned to Design shelf",
              [b for b in _all if b["id"] == _bid][0]["shelves"] == ["Design", "Typography"]
              or set([b for b in _all if b["id"] == _bid][0]["shelves"]) == {"Design", "Typography"})
        check("Design shelf count updates",
              len([b for b in _all if "Design" in b["shelves"]]) == 1)
        check("suggest shelf thinking with type", mod.suggest_shelf("", "Thinking with Type", "Ellen Lupton") == "Design")
        check("suggest shelf programming", mod.suggest_shelf("", "Python Programming Basics", "") == "Computer Science")
        check("suggest shelf ikigai", mod.suggest_shelf("", "Ikigai", "") == "Personal Development")
        check("suggest shelf novel", mod.suggest_shelf("Novel", "Some Story", "") == "Fiction")
        check("autofill subjects tick Design shelf", mod._clean_genre(["Art", "Design / Typography", "Graphic arts"]) == "Design")
        check("autofill subjects tick CS shelf", mod._clean_genre(["Computers / Programming / Python"]) == "Computer Science")
        _imp = req("/api/books/import", {"files": [{"name": "Thinking with Type.txt",
            "data": base64.b64encode(b"Typography chapter one. Letters have shape and rhythm.").decode()}]})
        _tb = [b for b in req("/api/books")["books"] if b["title"].startswith("Thinking with Type")]
        check("import auto-assigns Design shelf", bool(_tb) and "Design" in _tb[0]["shelves"], str(_tb))
        check("id3 meta parser", mod.id3_meta(b"not mp3") == {})
        # --- Edit Book auto-fill: metadata search (mocked online + offline) ---
        import sqlite3 as _sq2
        _mc = _sq2.connect(os.path.join(app, "data", "lumen.db")); _mc.row_factory = _sq2.Row
        _orig_fetch = mod._fetch_json
        def _fake_fetch(url, timeout=6):
            if "openlibrary" in url and "search.json" in url:
                if "Ikigai" in url:
                    return {"docs": [{"title": "Ikigai", "author_name": ["Héctor García", "Francesc Miralles"],
                        "first_publish_year": 2016, "isbn": ["9780143130727"], "publisher": ["Penguin Life"],
                        "language": ["eng"], "subject": ["Self-help", "Longevity"], "cover_i": 11300391,
                        "key": "/works/OL1W"}]}
                return {"docs": [{"title": "Atomic Habits", "author_name": ["James Clear"],
                    "first_publish_year": 2018, "isbn": ["9780735211292"], "publisher": ["Avery"],
                    "language": ["eng"], "subject": ["Habits"], "cover_i": 12547111, "key": "/works/OL2W"}]}
            if "openlibrary" in url:
                return {"description": {"value": "A long and happy life, the Japanese way."}}
            if "googleapis" in url:
                return {"items": [{"volumeInfo": {"title": "Ikigai", "authors": ["Héctor García"],
                    "publisher": "Penguin", "publishedDate": "2017-08-29", "language": "en",
                    "categories": ["Self-Help"], "description": "The Japanese secret to a long and happy life.",
                    "industryIdentifiers": [{"identifier": "9780143130727"}],
                    "imageLinks": {"thumbnail": "http://books.google.com/ikigai.jpg"}}}]}
            raise AssertionError(url)
        mod._fetch_json = _fake_fetch
        try:
            _r = mod.metadata_search(_mc, "Ikigai", "", "")
            _c0 = _r["candidates"][0] if _r["candidates"] else {}
            check("autofill Ikigai merged candidate", _r["online"] and _c0.get("author", "").startswith("Héctor")
                  and _c0.get("year") == "2016" and _c0.get("isbn") == "9780143130727"
                  and "Japanese" in _c0.get("description", "")
                  and _c0.get("cover_url", "").startswith("https://covers.openlibrary.org/"), str(_r)[:300])
            _r = mod.metadata_search(_mc, "Atomic Habits", "James Clear", "")
            _c0 = _r["candidates"][0] if _r["candidates"] else {}
            check("autofill Atomic Habits candidate", _c0.get("author") == "James Clear"
                  and _c0.get("publisher") == "Avery" and _c0.get("language") == "English", str(_r)[:300])
        finally:
            mod._fetch_json = _orig_fetch
        os.environ["LUMEN_METADATA_OFFLINE"] = "1"
        try:
            _r = mod.metadata_search(_mc, "Pride and Prejudice", "", "")
            _c0 = _r["candidates"][0] if _r["candidates"] else {}
            check("autofill offline Pride and Prejudice (starter book)",
                  not _r["online"] and _c0.get("author") == "Jane Austen" and _c0.get("year") == "1813"
                  and bool(_c0.get("description")), str(_r)[:300])

            # UTF-16BE PDF metadata (Psychology of Money screenshot garble)
            _t16 = b"\xfe\xff" + "The Psychology of Money".encode("utf-16-be")
            _a16 = b"\xfe\xff" + "Morgan Housel".encode("utf-16-be")
            _pdf16 = b"%PDF-1.4\n1 0 obj<</Title (" + _t16 + b") /Author (" + _a16 + b")>>endobj\n%%EOF"
            _m16, _ = mod.pdf_info_text(_pdf16)
            check("pdf utf16 title clean", _m16.get("title") == "The Psychology of Money", str(_m16))
            check("pdf utf16 author clean", _m16.get("author") == "Morgan Housel", str(_m16))
            check("garbled replacement cleanup",
                  mod.clean_meta_text("\ufffdT\ufffdh\ufffde") == "The")
            check("normalize pashto meaning title",
                  mod.normalize_search_title("Believe It to Achieve It Pashto Meaning") == "Believe It to Achieve It")
            # misnamed audio containers sniffed by bytes
            check("sniff mp4-as-mp3", mod.sniff_audio(b"\x00\x00\x00\x18ftypM4A ")[0] == "m4a")
            check("sniff aac-as-mp3", mod.sniff_audio(b"\xff\xf1\x50\x80")[0] == "aac")
            check("sniff amr", mod.sniff_audio(b"#!AMR\n")[0] == "amr")
            check("sniff mp3 frame", mod.sniff_audio(b"\xff\xfb\x90\x00")[0] == "mp3")
            # renamed files: bytes win over extension, ID3 can hide MP4
            _id3mp4 = b"ID3\x03\x00\x00\x00\x00\x00\x0a" + b"\x00"*10 + b"\x00\x00\x00\x18ftypM4A "
            check("sniff id3+mp4 not mp3", mod.sniff_audio(_id3mp4)[0] == "m4a", str(mod.sniff_audio(_id3mp4)))
            _hindi = "013 आप सबका ख़याल रखते हैं, अपना क्यों नहीं The Power of Self-Love"
            check("hindi title marks preserved", mod.safe_name(_hindi + ".mp3").startswith(_hindi.replace(",", "_")),
                  mod.safe_name(_hindi + ".mp3"))
            check("hindi clean title exact", mod.clean_title_from_filename(_hindi + ".m4a") == _hindi.replace("Self-Love","Self Love"),
                  mod.clean_title_from_filename(_hindi + ".m4a"))
            # offline library candidate merges with online, fills + cover/shelf
            _mc.execute("INSERT INTO books(title,author,format,file_name,stored_name,cover_name) VALUES(?,?,?,?,?,?)",
                        ("The Psychology of Money", "", "pdf", "pom.pdf", "x.pdf", "cover_x.jpg"))
            _mc.commit()
            os.environ.pop("LUMEN_METADATA_OFFLINE", None)
            _orig_ol, _orig_gb = mod._openlibrary_candidates, mod._googlebooks_candidates
            mod._openlibrary_candidates = lambda t, a, i: [{"title": "The Psychology of Money",
                "author": "Morgan Housel", "genre": "Business", "language": "English",
                "publisher": "Harriman House", "year": "2020", "isbn": "9780857197689",
                "description": "Timeless lessons on wealth.", "cover_url": "https://covers.openlibrary.org/b/id/1-M.jpg",
                "source": "Open Library", "subjects": ["Finance"]}]
            mod._googlebooks_candidates = lambda t, a, i: []
            try:
                _r = mod.metadata_search(_mc, "The Psychology of Money Pashto Meaning", "", "")
                _c = [x for x in _r["candidates"] if x.get("author") == "Morgan Housel"]
                check("offline+online merged candidate fills",
                      bool(_c) and _c[0].get("publisher") == "Harriman House" and bool(_c[0].get("cover_book_id")),
                      str(_r)[:400])
            finally:
                mod._openlibrary_candidates, mod._googlebooks_candidates = _orig_ol, _orig_gb

            os.environ["LUMEN_METADATA_OFFLINE"] = "1"
            _r = mod.metadata_search(_mc, "Zqxwv Unknown Booktitle", "", "")
            check("autofill offline unknown honest message",
                  not _r["candidates"] and "Connect to internet" in _r["message"], str(_r)[:200])
        finally:
            os.environ.pop("LUMEN_METADATA_OFFLINE", None)
        _mc.close()
        try:
            mod.download_cover_url("https://evil.example.com/cover.jpg")
            check("cover download host guard", False)
        except mod.ApiError:
            check("cover download host guard", True)
        token = req("/api/login", {"username": "admin", "password": "test1234"})["token"]
        _r = req("/api/metadata/search?title=" + urllib.parse.quote("Pride and Prejudice"))
        check("metadata search API route", any(c.get("author") == "Jane Austen" for c in _r["candidates"]),
              str(_r)[:300])
        # offline: unreachable update URL never raises, no banner
        tmp3 = tempfile.mkdtemp(prefix="lumen-off-")
        env = dict(os.environ, LUMEN_UPDATE_API_URL="http://127.0.0.1:9/latest",
                   LUMEN_DATA_DIR=os.path.join(tmp3, "data"), LUMEN_BACKUP_DIR=os.path.join(tmp3, "backups"))
        proc3 = subprocess.Popen([sys.executable, os.path.join(app, "server", "app.py"),
                                  "--port", "18779", "--no-browser"], env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            def req3(path, body=None, tok=""):
                r = urllib.request.Request("http://127.0.0.1:18779" + path,
                    data=json.dumps(body).encode() if body is not None else None,
                    headers={"Content-Type": "application/json", "Authorization": "Bearer " + tok},
                    method="POST" if body is not None else "GET")
                with urllib.request.urlopen(r, timeout=20) as resp:
                    return json.loads(resp.read() or b"{}")
            for _ in range(50):
                try: req3("/api/status"); break
                except Exception: time.sleep(0.2)
            tok3 = req3("/api/setup", {"name": "R", "username": "admin", "password": "test1234"})["token"]
            u = req3("/api/update/check?force=1", tok=tok3)
            check("offline update check silent", u["offline"] is True and not u["update_available"]
                  and not u["should_show"] and u["current_version"] == mod.VERSION, str(u))
        finally:
            proc3.terminate()
            try: proc3.wait(timeout=5)
            except Exception: proc3.kill()
            shutil.rmtree(tmp3, ignore_errors=True)
        # --- Auto-Organize: preview (no writes) -> apply (revalidated) ---
        token = req("/api/login", {"username": "admin", "password": "test1234"})["token"]
        def _book(bid): return req(f"/api/books/{bid}")["book"]
        # language detection: script decides, Latin is English, Dutch words Dutch
        check("language Hindi Devanagari", mod.detect_language("यह किताब है") == "Hindi")
        check("language Pashto chars", mod.detect_language("پښتو کتاب") == "Pashto")
        check("language Urdu chars", mod.detect_language("یہ کتاب ہے") == "Urdu")
        check("language Latin English", mod.detect_language("Atomic Habits") == "English")
        check("language Dutch words", mod.detect_language("Het boek van de man") == "Dutch")
        check("language Pashto meaning marker", mod.detect_language("Atomic Habits Pashto Meaning") == "Pashto")
        check("known audio mapping count", len(mod.KNOWN_AUDIO_BOOKS) >= 46)
        check("known audio alias 7 habits",
              mod.match_known_audio("7 Habits Hindi Summary")["title"].startswith("The 7 Habits"))
        check("known audio longest match wins",
              mod.match_known_audio("How to Win Friends and Influence People")["author"] == "Dale Carnegie")
        check("known audio mans search shorthand",
              mod.match_known_audio("Man's Search Meaning")["author"] == "Viktor E. Frankl")
        # Hindi Voxelyraa audio with ID3 APIC cover
        _png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
        def _frame(fid, payload):
            return fid.encode() + len(payload).to_bytes(4, "big") + b"\x00\x00" + payload
        _hindi_title = "013 आप सबका ख़याल रखते हैं, अपना क्यों नहीं The Power of Self-Love"
        _frames = (_frame("TIT2", b"\x03" + _hindi_title.encode())
                   + _frame("TPE1", b"\x03Voxelyraa")
                   + _frame("APIC", b"\x03image/png\x00\x03\x00" + _png))
        _sz = len(_frames)
        _mp3 = (b"ID3\x03\x00\x00" + bytes([(_sz >> 21) & 127, (_sz >> 14) & 127,
                (_sz >> 7) & 127, _sz & 127]) + _frames + b"\xff\xfb\x90\x00" + b"\x00" * 2000)
        check("id3 apic cover parser", (mod.id3_apic_cover(_mp3) or (b"", ""))[1] == ".png")
        check("id3 hindi title parser", "आप सबका" in mod.id3_meta(_mp3).get("title", ""))
        _imp = req("/api/books/import", {"files": [{"name": _hindi_title + ".mp3",
            "data": base64.b64encode(_mp3).decode()}]})
        _hid = _imp["imported"][0]
        _before = _book(_hid)
        _bk_before = len(req("/api/backup/list")["backups"])
        _plan = req("/api/organize/preview", {"id": _hid})["plan"]
        _after_preview = _book(_hid)
        check("organize preview shape", set(_plan) >= {"id", "current_title", "changes", "cover",
              "shelves_add", "notes", "skip_reason"} and set(_plan["cover"]) == {"kind", "url", "book_id"},
              str(_plan)[:300])
        check("organize preview writes nothing",
              _after_preview["title"] == _before["title"] and not _after_preview["cover_name"]
              and _after_preview["shelves"] == _before["shelves"]
              and len(req("/api/backup/list")["backups"]) == _bk_before)
        check("hindi audio canonical title", _plan["changes"].get("title") == "The Power of Self-Love",
              str(_plan["changes"]))
        check("hindi audio language+genre", _plan["changes"].get("language") == "Hindi"
              and _plan["changes"].get("genre") == "Personal Development", str(_plan["changes"]))
        check("hindi original preserved in plan description",
              "आप सबका" in _plan["changes"].get("description", ""), str(_plan["changes"]))
        check("hindi audio embedded cover+shelves", _plan["cover"]["kind"] == "embedded"
              and "Personal Development" in _plan["shelves_add"]
              and ("Audiobooks" in _plan["shelves_add"] or "Audiobooks" in _before["shelves"])
              and _plan["skip_reason"] == "", str(_plan)[:300])
        _applied = req("/api/organize/apply", {"id": _hid, "plan": _plan})
        _hb = _applied["book"]
        check("hindi audio applied", _hb["title"] == "The Power of Self-Love"
              and _hb["language"] == "Hindi" and "आप सबका" in _hb["description"]
              and bool(_hb["cover_name"]) and _hb["cover_source"] == "id3"
              and {"Personal Development", "Audiobooks"} <= set(_hb["shelves"]), str(_hb)[:400])
        check("hindi audio changed list", {"title", "language", "genre", "description", "cover"}
              <= set(_applied["changed"]), str(_applied["changed"]))
        _plan2 = req("/api/organize/preview", {"id": _hid})["plan"]
        check("organized hindi audio preview keeps cover/title",
              _plan2["cover"]["kind"] == "none" and "title" not in _plan2["changes"], str(_plan2)[:300])
        # Thinking with Type -> Design genre + shelf, Dutch fixed to English
        _imp = req("/api/books/import", {"files": [{"name": "Thinking with Type.txt",
            "data": base64.b64encode(b"Typography and letterforms. A unique organize test chapter about type.").decode()}]})
        _tid = _imp["imported"][0]
        req(f"/api/books/{_tid}/update", {"author": "", "genre": "", "language": "Dutch",
            "publisher": "My Own Publisher", "description": "My own notes.", "shelves": []})
        _plan = req("/api/organize/preview", {"id": _tid})["plan"]
        check("thinking with type design plan", _plan["changes"].get("genre") == "Design"
              and "Design" in _plan["shelves_add"]
              and _plan["changes"].get("author") == "Ellen Lupton", str(_plan)[:300])
        check("thinking dutch fixed, good fields kept in plan",
              _plan["changes"].get("language") == "English"
              and "publisher" not in _plan["changes"] and "description" not in _plan["changes"]
              and "title" not in _plan["changes"], str(_plan["changes"]))
        _applied = req("/api/organize/apply", {"id": _tid, "plan": _plan})
        _tb2 = _applied["book"]
        check("thinking with type applied", _tb2["genre"] == "Design" and _tb2["language"] == "English"
              and _tb2["author"] == "Ellen Lupton" and "Design" in _tb2["shelves"]
              and _tb2["publisher"] == "My Own Publisher", str(_tb2)[:400])
        # apply revalidates: a tampered plan cannot overwrite good fields
        _tamper = {"id": _tid, "current_title": _tb2["title"],
                   "changes": {"publisher": "Evil Publisher", "title": "Other Title", "genre": "Business"},
                   "cover": {"kind": "url", "url": "https://evil.example.com/x.jpg", "book_id": None},
                   "shelves_add": ["Fiction", "No Such Shelf XYZ"], "notes": [], "skip_reason": ""}
        _applied = req("/api/organize/apply", {"id": _tid, "plan": _tamper})
        _tb3 = _applied["book"]
        check("apply revalidation keeps good fields", _tb3["publisher"] == "My Own Publisher"
              and _tb3["title"] == _tb2["title"] and _tb3["genre"] == "Design"
              and not _tb3["cover_name"], str(_tb3)[:300])
        check("apply revalidation skipped reported",
              any(s.startswith("publisher") for s in _applied["skipped"])
              and any(s.startswith("title") for s in _applied["skipped"])
              and any("No Such Shelf" in s for s in _applied["skipped"]), str(_applied["skipped"]))
        check("apply shelves add-only", "Design" in _tb3["shelves"] and "Fiction" in _tb3["shelves"])
        # epub metadata fills weak author, Dutch fixed
        _eid = by_fmt["epub"]["id"]
        req(f"/api/books/{_eid}/update", {"author": "Unknown Author", "genre": "", "language": "Dutch"})
        _plan = req("/api/organize/preview", {"id": _eid})["plan"]
        check("epub organize author+language plan", _plan["changes"].get("author") == "Jane Tester"
              and _plan["changes"].get("language") == "English", str(_plan["changes"]))
        _applied = req("/api/organize/apply", {"id": _eid, "plan": _plan})
        check("epub organize applied", _applied["book"]["author"] == "Jane Tester"
              and _applied["book"]["language"] == "English")
        # pdf without embedded/online cover -> pdf-page for the client to render
        _pdf2 = mod.text_to_pdf("Organize cover page unique text for the first page.",
                                "Organize Cover Test")
        _imp = req("/api/books/import", {"files": [{"name": "organize-cover.pdf",
            "data": base64.b64encode(_pdf2).decode()}]})
        _pid = _imp["imported"][0]
        check("organize pdf starts coverless", not _book(_pid)["cover_name"])
        _plan = req("/api/organize/preview", {"id": _pid})["plan"]
        check("pdf organize cover is pdf-page", _plan["cover"]["kind"] == "pdf-page", str(_plan["cover"]))
        _applied = req("/api/organize/apply", {"id": _pid, "plan": _plan})
        check("pdf-page apply leaves rendering to client", "cover" not in _applied["changed"]
              and any("pdf" in s.lower() for s in _applied["skipped"])
              and not _applied["book"]["cover_name"], str(_applied)[:300])
        # --- backup dedupe / labels / summary ---
        _b1 = req("/api/backup/create", {"label": "before-organize"})
        _b2 = req("/api/backup/create", {"label": "before-organize"})
        check("before-organize backup deduped same day", _b1["name"] == _b2["name"]
              and _b2.get("reused") is True, str((_b1["name"], _b2)))
        _a1 = req("/api/backup/create", {"label": "auto"})
        _a2 = req("/api/backup/create", {"label": "auto"})
        check("auto backup deduped same day", _a1["name"] == _a2["name"] and _a2.get("reused") is True)
        try:
            req("/api/backup/create", {"label": "evil-label"}); _ok = False
        except AssertionError:
            _ok = True
        check("backup label whitelist", _ok)
        _lst = req("/api/backup/list")
        check("backup list total_size+warning", _lst["total_size"] == sum(b["size"] for b in _lst["backups"])
              and "warning" in _lst and "duplicate_count" in _lst, str(_lst)[:200])
        _m1 = req("/api/backup/create", {"label": "manual"})
        _m2 = req("/api/backup/create", {})
        check("manual backups always fresh", _m1["name"] != _m2["name"]
              and _m1.get("reused") is False and _m2.get("reused") is False)
        _sum = mod.backup_summary([
            {"name": "afghan-reader-backup-auto-20260101-010000.zip", "size": 3 * 1024 ** 3},
            {"name": "afghan-reader-backup-auto-20260101-020000.zip", "size": 10}])
        check("backup summary 2GB+duplicate warning", _sum["total_size"] > 2 * 1024 ** 3
              and "GB" in _sum["warning"] and "duplicate" in _sum["warning"]
              and _sum["duplicate_count"] == 1, str(_sum))
        # unit: make_backup reuse + maybe_auto_backup pruning (temp dirs)
        import sqlite3 as _sq3
        _orig = (mod.BACKUP_DIR, mod.DB_PATH, mod.FILES_DIR)
        _btmp = tempfile.mkdtemp(prefix="lumen-backup-unit-")
        try:
            mod.BACKUP_DIR = os.path.join(_btmp, "backups")
            mod.FILES_DIR = os.path.join(_btmp, "files")
            mod.DB_PATH = os.path.join(_btmp, "lumen.db")
            os.makedirs(mod.BACKUP_DIR); os.makedirs(mod.FILES_DIR)
            open(os.path.join(mod.FILES_DIR, "book.txt"), "w").write("hello")
            _conn = _sq3.connect(mod.DB_PATH); _conn.row_factory = _sq3.Row
            _conn.execute("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)")
            _conn.execute("CREATE TABLE activity(id INTEGER PRIMARY KEY, text TEXT, created_at TEXT)")
            _conn.executemany("INSERT INTO settings VALUES(?,?)",
                              [("auto_backup_enabled", "1"),
                               ("auto_backup_last_date", mod.kabul_today())])
            _conn.commit()
            _n1, _r1 = mod.make_backup_result(_conn, None, "before-organize")
            _n2, _r2 = mod.make_backup_result(_conn, None, "before-organize")
            check("unit before-organize reuse", _n1 == _n2 and _r1 is False and _r2 is True
                  and len([f for f in os.listdir(mod.BACKUP_DIR) if "before-organize" in f]) == 1)
            _today = mod.datetime.now().date()
            for _i in range(10):
                _day = _today - mod.timedelta(days=0 if _i < 3 else _i - 2)
                _fn = f"afghan-reader-backup-auto-{_day.strftime('%Y%m%d')}-0{_i}0000.zip"
                _fp = os.path.join(mod.BACKUP_DIR, _fn)
                open(_fp, "wb").write(b"zip")
                os.utime(_fp, (1000000 + _i * 100, 1000000 + _i * 100))
            open(os.path.join(mod.BACKUP_DIR,
                 f"afghan-reader-backup-manual-{_today.strftime('%Y%m%d')}-010000.zip"), "wb").write(b"zip")
            check("unit maybe_auto_backup prunes", mod.maybe_auto_backup(_conn) is None)
            _autos = [f for f in os.listdir(mod.BACKUP_DIR) if "-auto-" in f]
            _same_day = [f for f in _autos if _today.strftime("%Y%m%d") in f]
            check("unit auto prune keep 7, one per day", len(_autos) == 7 and len(_same_day) == 1
                  and any("-manual-" in f for f in os.listdir(mod.BACKUP_DIR)),
                  str(sorted(os.listdir(mod.BACKUP_DIR))))
            _conn.close()
        finally:
            mod.BACKUP_DIR, mod.DB_PATH, mod.FILES_DIR = _orig
            shutil.rmtree(_btmp, ignore_errors=True)
        # --- resumable organize job + AI settings + summary job + PDF ---
        import re as _re, sqlite3 as _sq, stat as _stat, threading as _th
        from http.server import BaseHTTPRequestHandler as _BHR, HTTPServer as _HS
        _ai_calls = []
        class _MockAI(_BHR):
            def log_message(self, *a): pass
            def do_POST(self):
                _n = int(self.headers.get("Content-Length") or 0)
                _body = json.loads(self.rfile.read(_n) or b"{}")
                _ai_calls.append((self.path, _body,
                                  self.headers.get("Authorization"),
                                  self.headers.get("x-goog-api-key")))
                if "generateContent" in self.path:
                    _prompt = _body["contents"][0]["parts"][0]["text"]
                    _text = ("OK" if "exactly" in _prompt else
                             "Gemini mock chunk summary about courage and knowledge.")
                    _out = {"candidates": [{"content": {"parts": [{"text": _text}]}}]}
                else:
                    _prompt = _body["messages"][0]["content"]
                    if "Combine these" in _prompt:
                        _text = ("# Mock Book — Summary\n\n## Introduction\nCombined intro.\n\n"
                                 "## Overview\nCombined overview.\n\n"
                                 "## Chapter-by-Chapter Summary\n### Chapter 1\nCombined chapter.\n\n"
                                 "## Key Concepts\n- Courage\n\n## Examples\n- An example.\n\n"
                                 "## Lessons\n- Keep learning.\n\n"
                                 "## Important Quotes\n> Knowledge gives courage.\n\n"
                                 "## Conclusion\nDone.\n\n## Critical Notes\nMock critical note.")
                    elif "exactly" in _prompt:
                        _text = "OK"
                    else:
                        _text = "Mock chunk summary about courage, knowledge and patient practice."
                    _out = {"choices": [{"message": {"content": _text}}]}
                _raw = json.dumps(_out).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(_raw)))
                self.end_headers(); self.wfile.write(_raw)
        _mock = _HS(("127.0.0.1", 0), _MockAI)
        _mock_base = f"http://127.0.0.1:{_mock.server_address[1]}"
        _th.Thread(target=_mock.serve_forever, daemon=True).start()
        try:
            # AI settings: masked, chmod 600, never in backup/transfer
            _s = req("/api/ai/settings")["settings"]
            check("ai settings default masked empty", _s["api_key"] == ""
                  and _s["has_api_key"] is False and _s["api_key_masked"] == "")
            _s = req("/api/ai/settings", {"provider": "openai", "model": "mock-model",
                     "base_url": _mock_base + "/v1",
                     "api_key": "sk-test-secret-1234"})["settings"]
            check("ai settings save masked", _s["provider"] == "openai"
                  and _s["api_key"] == "" and _s["has_api_key"] is True
                  and _s["api_key_masked"] == "••••1234"
                  and "sk-test-secret" not in json.dumps(_s), str(_s))
            _key_file = os.path.join(app, "data", "ai_settings.json")
            check("ai key file chmod 600", os.path.isfile(_key_file)
                  and (_stat.S_IMODE(os.stat(_key_file).st_mode) == 0o600))
            _t = req("/api/ai/test", {})
            check("ai test openai-compatible", _t["ok"] is True and _t["reply"] == "OK"
                  and _ai_calls[-1][0] == "/v1/chat/completions"
                  and _ai_calls[-1][2] == "Bearer sk-test-secret-1234", str(_ai_calls[-1]))
            _bk = req("/api/backup/create", {"label": "manual"})
            with zipfile.ZipFile(os.path.join(app, "backups", _bk["name"])) as _z:
                _names = _z.namelist()
                _blob = b"".join(_z.read(_n) for _n in _names)
            check("ai key excluded from backup zip",
                  not any("ai_settings" in _n for _n in _names)
                  and b"sk-test-secret" not in _blob, str(_names))
            _code, _raw, _h = req("/api/transfer/export", raw=True)
            check("ai key excluded from transfer", b"sk-test-secret" not in _raw
                  and b"ai_settings" not in _raw)
            # summary book: 3 chapters of varied sentences
            _adverbs = ["patiently", "bravely", "quietly", "honestly", "carefully",
                        "gladly", "wisely", "kindly", "steadily", "hopefully"]
            _topics = ["courage", "knowledge", "education", "reading", "patience",
                       "imagination", "determination", "community", "opportunity",
                       "understanding"]
            _chapters = []
            for _c in range(1, 4):
                _sents = [f"Learners in chapter {_c} build {_topics[(i + _c) % 10]} "
                          f"{_adverbs[(i * 3 + _c) % 10]} through daily practice, "
                          f"honest questions, and careful reading with their teachers."
                          for i in range(30)]
                _sents.append("For example, a small village library can change "
                              "the future of every child who reads there.")
                _sents.append("Students should remember that knowledge and "
                              "courage together make education powerful.")
                _chapters.append(f"Chapter {_c}\n" + " ".join(_sents))
            _imp = req("/api/books/import", {"files": [
                {"name": "summary-job-book.txt",
                 "data": base64.b64encode(("\n".join(_chapters)).encode()).decode()}]})
            _sid = _imp["imported"][0]
            # extractive job: pause/cancel/resume, chunk steps, combine step
            _job = req(f"/api/books/{_sid}/summary/job/start",
                       {"mode": "extractive", "restart": True})["job"]
            check("summary job start chunks", _job["status"] == "running"
                  and _job["total_chunks"] == 3 and _job["done_chunks"] == 0, str(_job))
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("summary job step one chunk", _job["done_chunks"] == 1
                  and len(_job["chunk_summaries"]) == 1
                  and _job["chunk_summaries"][0]["title"] == "Chapter 1")
            req(f"/api/books/{_sid}/summary/job/pause", {})
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("summary job paused step no-op", _job["status"] == "paused"
                  and _job["done_chunks"] == 1)
            req(f"/api/books/{_sid}/summary/job/resume", {})
            req(f"/api/books/{_sid}/summary/job/cancel", {})
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("summary job cancelled step no-op", _job["status"] == "cancelled"
                  and _job["done_chunks"] == 1)
            _job = req(f"/api/books/{_sid}/summary/job/start",
                       {"mode": "extractive"})["job"]
            check("summary job start resumes without restart",
                  _job["status"] == "running" and _job["done_chunks"] == 1)
            req(f"/api/books/{_sid}/summary/job/step", {})
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("summary job chunks done, combine pending",
                  _job["done_chunks"] == 3 and _job["phase"] == "combine"
                  and _job["percent"] < 100 and not _job["final_text"], str(_job)[:300])
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            _sections = ["Introduction", "Overview", "Chapter-by-Chapter Summary",
                         "Key Concepts", "Examples", "Lessons", "Important Quotes",
                         "Conclusion", "Critical Notes"]
            check("extractive final structured sections", _job["status"] == "done"
                  and _job["percent"] == 100
                  and all(f"## {s}" in _job["final_text"] for s in _sections)
                  and "### Chapter 3" in _job["final_text"], _job["final_text"][:400])
            _saved = req(f"/api/books/{_sid}/summary/saved")
            check("summary saved extractive", _saved["saved"]["mode"] == "extractive"
                  and "## Lessons" in _saved["saved"]["text"])
            for _style in ("professional", "handwritten"):
                _code, _raw, _h = req(
                    f"/api/books/{_sid}/summary.pdf?style={_style}", raw=True)
                _pages = len(_re.findall(rb"/Type /Page[^s]", _raw))
                check(f"summary pdf {_style} multi-page",
                      _code == 200 and _raw[:4] == b"%PDF" and _pages >= 3
                      and b"Contents" in _raw and b"Page 1 of" in _raw
                      and b"Chapter-by-Chapter Summary" in _raw
                      and _h.get_content_type() == "application/pdf",
                      f"pages={_pages} len={len(_raw)}")
            try:
                req(f"/api/books/{_sid}/summary.pdf?style=fancy", raw=True)
                _ok = False
            except Exception:
                _ok = True
            _code, _raw, _h = req(f"/api/books/{_sid}/summary.pdf?style=fancy", raw=True)
            check("summary pdf bad style rejected", _code == 400)
            # Gemini generateContent via base_url override (mock)
            req("/api/ai/settings", {"provider": "gemini", "model": "gemini-mock",
                "base_url": _mock_base, "api_key": "gemini-secret-9876"})
            _t = req("/api/ai/test", {})
            check("ai test gemini generateContent", _t["ok"] is True
                  and "gemini-mock:generateContent" in _ai_calls[-1][0]
                  and _ai_calls[-1][3] == "gemini-secret-9876", str(_ai_calls[-1][0]))
            req(f"/api/books/{_sid}/summary/job/start", {"mode": "ai", "restart": True})
            _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("gemini chunk summary", "Gemini mock chunk" in
                  _job["chunk_summaries"][0]["text"], str(_job)[:300])
            req(f"/api/books/{_sid}/summary/job/cancel", {})
            # OpenAI-compatible AI job: chunk prompts + final combine prompt
            req("/api/ai/settings", {"provider": "openai", "model": "mock-model",
                "base_url": _mock_base + "/v1", "api_key": "sk-test-secret-1234"})
            _calls_before = len(_ai_calls)
            req(f"/api/books/{_sid}/summary/job/start", {"mode": "ai", "restart": True})
            for _i in range(4):
                _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            _prompts = [_c[1]["messages"][0]["content"] for _c in _ai_calls[_calls_before:]]
            check("mock AI chunk + combine", _job["status"] == "done"
                  and "Combined intro." in _job["final_text"]
                  and len(_prompts) == 4 and "TEXT:" in _prompts[0]
                  and "Chapter 1" in _prompts[0]
                  and "Combine these" in _prompts[-1]
                  and "Mock chunk summary" in _prompts[-1],
                  f"calls={len(_prompts)} final={_job['final_text'][:120]!r} "
                  f"p0={_prompts[0][:160]!r} plast={_prompts[-1][:160]!r}")
            check("summary saved ai", req(f"/api/books/{_sid}/summary/saved?mode=ai")
                  ["saved"]["mode"] == "ai")
            # local AI (Ollama/LM Studio shape, no key)
            _s = req("/api/ai/settings", {"provider": "local", "model": "mock-local",
                     "base_url": _mock_base + "/v1"})["settings"]
            check("local ai settings no key", _s["has_api_key"] is False)
            req(f"/api/books/{_sid}/summary/job/start", {"mode": "local", "restart": True})
            for _i in range(4):
                _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
            check("local AI summary job done", _job["status"] == "done"
                  and _ai_calls[-1][2] is None, str(_job)[:200])
            # env base-url override (unit)
            os.environ["LUMEN_AI_BASE_URL"] = "http://127.0.0.1:9/v1"
            try:
                check("ai env base url override",
                      mod._ai_effective({"provider": "openai"})["base_url"]
                      == "http://127.0.0.1:9/v1")
            finally:
                os.environ.pop("LUMEN_AI_BASE_URL", None)
            # --- offline AI: status, download resume/pause/hash, Ask, actions, summary mode ---
            _oa = req("/api/offline-ai/status")
            check("offline ai status not downloaded",
                  _oa["state"] == "not_downloaded" and _oa["total"] == 484220320
                  and _oa["model"]["file"] == "Qwen_Qwen3-0.6B-Q4_K_M.gguf"
                  and _oa["model"]["ram_mb"] == 1536
                  and _oa["model"]["license"] == "Apache-2.0", str(_oa))
            import hashlib as _hl
            _payload = (b"GGUF-fake-qwen-model-" * 70000)[:1500000]
            _payload_sha = _hl.sha256(_payload).hexdigest()
            _range_seen = []
            class _MockModel(_BHR):
                def log_message(self, *a): pass
                def do_GET(self):
                    _start = 0
                    _rng = self.headers.get("Range") or ""
                    if _rng.startswith("bytes="):
                        _range_seen.append(_rng)
                        _start = int(_rng[6:].split("-")[0] or 0)
                    _body = _payload[_start:]
                    self.send_response(206 if _start else 200)
                    self.send_header("Content-Length", str(len(_body)))
                    if _start:
                        self.send_header("Content-Range",
                            f"bytes {_start}-{len(_payload)-1}/{len(_payload)}")
                    self.end_headers()
                    _slow = "slow" in self.path
                    for _i in range(0, len(_body), 16384):
                        try: self.wfile.write(_body[_i:_i+16384]); self.wfile.flush()
                        except Exception: return
                        if _slow: time.sleep(0.03)
            _mmock = _HS(("127.0.0.1", 0), _MockModel)
            _th.Thread(target=_mmock.serve_forever, daemon=True).start()
            _models_dir = os.path.join(tmp, "models-unit")
            _oa_env = {"LUMEN_MODELS_DIR": _models_dir,
                       "LUMEN_OFFLINE_AI_FILE": "test-model.gguf",
                       "LUMEN_OFFLINE_AI_SIZE": str(len(_payload)),
                       "LUMEN_OFFLINE_AI_SHA256": _payload_sha,
                       "LUMEN_OFFLINE_AI_URL":
                           f"http://127.0.0.1:{_mmock.server_address[1]}/slow-model.gguf"}
            os.environ.update(_oa_env)
            def _oa_wait(states, timeout=30):
                _end = time.time() + timeout
                while time.time() < _end:
                    _st = mod.offline_ai_status()
                    if _st["state"] in states: return _st
                    time.sleep(0.1)
                return mod.offline_ai_status()
            try:
                mod.offline_ai_download_start()
                for _i in range(100):
                    if mod.offline_ai_status()["downloaded"] > 0: break
                    time.sleep(0.05)
                _st = mod.offline_ai_pause()
                check("offline ai pause", _st["state"] == "paused"
                      and 0 < _st["downloaded"] < len(_payload), str(_st))
                time.sleep(0.8)  # let the in-flight block land, then settle
                _paused_size = mod.offline_ai_status()["downloaded"]
                time.sleep(0.5)
                check("offline ai paused size stable",
                      mod.offline_ai_status()["state"] == "paused"
                      and mod.offline_ai_status()["downloaded"] == _paused_size
                      and _paused_size < len(_payload),
                      str(mod.offline_ai_status()))
                mod.offline_ai_download_start()  # resume same thread
                _st = _oa_wait(("ready", "error"))
                # (resume may continue the same connection or re-request
                # with Range; the leftover-.part case below proves Range)
                check("offline ai resume to ready (hash verified)",
                      _st["state"] == "ready" and _st["percent"] == 100,
                      str(_st))
                # resume from a leftover .part (app closed mid-download)
                mod.offline_ai_delete()
                os.makedirs(_models_dir, exist_ok=True)
                with open(os.path.join(_models_dir, "test-model.gguf.part"), "wb") as _fh:
                    _fh.write(_payload[:600000])
                check("offline ai leftover part is paused",
                      mod.offline_ai_status()["state"] == "paused"
                      and mod.offline_ai_status()["downloaded"] == 600000)
                _range_seen.clear()
                os.environ["LUMEN_OFFLINE_AI_URL"] = \
                    f"http://127.0.0.1:{_mmock.server_address[1]}/model.gguf"
                mod.offline_ai_download_start()
                _st = _oa_wait(("ready", "error"))
                check("offline ai range resume from part",
                      _st["state"] == "ready"
                      and _range_seen == ["bytes=600000-"], str(_range_seen))
                # hash mismatch: refused and removed, never ready
                mod.offline_ai_delete()
                os.environ["LUMEN_OFFLINE_AI_SHA256"] = "0" * 64
                mod.offline_ai_download_start()
                _st = _oa_wait(("ready", "error"))
                check("offline ai hash mismatch refused",
                      _st["state"] == "error" and "SHA-256" in _st["error"]
                      and not os.path.exists(
                          os.path.join(_models_dir, "test-model.gguf")), str(_st))
                os.environ["LUMEN_OFFLINE_AI_SHA256"] = _payload_sha
                mod.offline_ai_download_start()
                check("offline ai re-download after bad hash",
                      _oa_wait(("ready", "error"))["state"] == "ready")
                _st = mod.offline_ai_delete()
                check("offline ai delete", _st["state"] == "not_downloaded"
                      and not os.listdir(_models_dir))
            finally:
                try: mod.offline_ai_delete()
                except Exception: pass
                for _k in _oa_env: os.environ.pop(_k, None)
                _mmock.shutdown()
            # API Ask/actions/summary with a fake llama-server beside the
            # payload (../llama) and a sparse model file of the exact size.
            _llama_dir = os.path.join(tmp, "llama"); os.makedirs(_llama_dir, exist_ok=True)
            _fake = os.path.join(_llama_dir, "llama-server")
            with open(_fake, "w") as _fh:
                _fh.write("#!/usr/bin/env python3\n"
                    "import json,sys\n"
                    "from http.server import BaseHTTPRequestHandler,HTTPServer\n"
                    "port=int(sys.argv[sys.argv.index('--port')+1])\n"
                    "class H(BaseHTTPRequestHandler):\n"
                    " def log_message(self,*a): pass\n"
                    " def do_GET(self):\n"
                    "  b=b'{\"status\":\"ok\"}';self.send_response(200)\n"
                    "  self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)\n"
                    " def do_POST(self):\n"
                    "  n=int(self.headers.get('Content-Length') or 0)\n"
                    "  body=json.loads(self.rfile.read(n) or b'{}')\n"
                    "  prompt=body['messages'][-1]['content']\n"
                    "  if 'QUESTION:' in prompt: text='The village library can change the future of every child who reads there [1].'\n"
                    "  elif 'flashcards' in prompt: text='Q: What builds courage?\\nA: Daily practice and reading [1].'\n"
                    "  elif 'quiz' in prompt: text='1. What builds knowledge? A. Reading B. Sleeping C. Waiting\\nAnswers: 1-A'\n"
                    "  elif 'reading plan' in prompt: text='7-day plan: read one part each day. 30-day plan: read a little daily.'\n"
                    "  elif 'Translate this paragraph' in prompt: text='Da kitab der gattawar dai.'\n"
                    "  elif 'Explain this paragraph' in prompt: text='In simple words: reading every day makes you brave and wise.'\n"
                    "  elif 'Combine these' in prompt: text='# Mock Book — Summary\\n\\n## Introduction\\nOffline intro.\\n\\n## Overview\\nOffline overview.\\n\\n## Chapter-by-Chapter Summary\\n### Chapter 1\\nOffline chapter.\\n\\n## Key Concepts\\n- Courage\\n\\n## Examples\\n- Library.\\n\\n## Lessons\\n- Keep learning.\\n\\n## Important Quotes\\n> Knowledge.\\n\\n## Conclusion\\nDone.\\n\\n## Critical Notes\\nSmall model note.'\n"
                    "  elif 'Summarize this part' in prompt: text='Offline chunk summary about courage, knowledge and the village library.'\n"
                    "  else: text='Mock offline answer [1].'\n"
                    "  out=json.dumps({'choices':[{'message':{'content':text}}]}).encode()\n"
                    "  self.send_response(200);self.send_header('Content-Type','application/json')\n"
                    "  self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)\n"
                    "HTTPServer(('127.0.0.1',port),H).serve_forever()\n")
            os.chmod(_fake, 0o755)
            _model_path = os.path.join(app, "data", "models",
                                       "Qwen_Qwen3-0.6B-Q4_K_M.gguf")
            os.makedirs(os.path.dirname(_model_path), exist_ok=True)
            with open(_model_path, "wb") as _fh:
                _fh.truncate(484220320)  # sparse; size is what status checks
            check("offline ai ready with model file",
                  req("/api/offline-ai/status")["state"] == "ready")
            _ask = req(f"/api/books/{_sid}/ask",
                       {"question": "What can the village library change?",
                        "mode": "offline"})
            check("ask offline answer with citations",
                  _ask["mode"] == "offline" and "[1]" in _ask["answer"]
                  and _ask["citations"] and _ask["citations"][0]["title"]
                  and _ask["citations"][0]["location"]
                  and "library" in _ask["citations"][0]["excerpt"].lower(),
                  str(_ask)[:400])
            _code, _raw, _h = req(f"/api/books/{_sid}/ask",
                {"question": "What can the village library change?",
                 "mode": "online"}, raw=True)
            check("ask online without key is honest error (key optional)",
                  _code == 400 and b"Offline" in _raw, _raw[:200])
            for _action, _body, _needle in (
                    ("explain", {"text": "Learners build courage through "
                                         "daily practice."}, "simple words"),
                    ("translate", {"text": "This book is useful.",
                                   "target_lang": "Pashto"}, "dictionary"),
                    ("chapter-summary", {"chapter": 0}, "Offline chunk"),
                    ("flashcards", {}, "Q:"),
                    ("quiz", {}, "Answers"),
                    ("reading-plan", {}, "7-day")):
                _r = req(f"/api/books/{_sid}/ai",
                         {"action": _action, "mode": "offline", **_body})
                check(f"offline ai action {_action}",
                      _r["mode"] == "offline" and _needle in _r["result"]
                      and "citations" in _r, str(_r)[:300])
            req(f"/api/books/{_sid}/summary/job/start",
                {"mode": "offline-ai", "restart": True})
            for _i in range(6):
                _job = req(f"/api/books/{_sid}/summary/job/step", {})["job"]
                if _job["status"] in ("done", "failed"): break
            check("offline-ai summary job done",
                  _job["status"] == "done" and _job["mode"] == "offline-ai"
                  and "Offline intro" in _job["final_text"], str(_job)[:300])
            check("summary saved offline-ai",
                  req(f"/api/books/{_sid}/summary/saved?mode=offline-ai")
                  ["saved"]["mode"] == "offline-ai")
            _st = req("/api/offline-ai/delete", {})
            check("offline ai delete via api",
                  _st["state"] == "not_downloaded"
                  and not os.path.exists(_model_path))
            shutil.rmtree(_llama_dir, ignore_errors=True)
            # --- organize job: 1,000 books, cancel/resume/restart-skip ---
            _conn = _sq.connect(":memory:"); _conn.row_factory = _sq.Row
            _conn.execute("CREATE TABLE books(id INTEGER PRIMARY KEY)")
            _conn.executemany("INSERT INTO books(id) VALUES(?)",
                              [(i,) for i in range(1, 1001)]); _conn.commit()
            _orig_prev, _orig_apply = mod.organize_preview, mod.organize_apply
            mod.organize_preview = lambda c, bid: {"id": bid}
            mod.organize_apply = lambda c, bid, plan: {"changed": []}
            try:
                _r = mod.organize_job_start(_conn, restart=True)
                check("unit organize 1000 start", _r["job"]["total"] == 1000
                      and _r["remaining"] == 1000 and _r["percent"] == 0)
                _r = mod.organize_job_step(_conn, 50)
                check("unit organize step limit clamped 20",
                      len(_r["processed"]) == 20 and _r["job"]["done"] == 20)
                mod.organize_job_control(_conn, "cancel")
                _r = mod.organize_job_step(_conn, 20)
                check("unit organize cancelled no-op", _r["processed"] == []
                      and _r["job"]["done"] == 20)
                mod.organize_job_control(_conn, "resume")
                for _i in range(60):
                    _r = mod.organize_job_step(_conn, 20)
                    if _r["job"]["status"] == "done": break
                check("unit organize 1000 complete no-change done",
                      _r["job"]["done"] == 1000 and _r["remaining"] == 0
                      and _r["percent"] == 100 and _r["job"]["status"] == "done")
                _r = mod.organize_job_start(_conn, restart=False)
                _r2 = mod.organize_job_step(_conn, 20)
                check("unit organize skip done without restart",
                      _r["job"]["done"] == 1000 and _r2["processed"] == [])
                _r = mod.organize_job_start(_conn, restart=True)
                _r2 = mod.organize_job_step(_conn, 20)
                check("unit organize restart clears state",
                      _r["job"]["done"] == 0 and _r2["processed"] == list(range(1, 21)))
            finally:
                mod.organize_preview, mod.organize_apply = _orig_prev, _orig_apply
                _conn.close()
            # API organize over a real 1,000-book library + server restart
            _db = _sq.connect(os.path.join(app, "data", "lumen.db"))
            _db.executemany(
                "INSERT INTO books(title,author,publisher,year,isbn,language,genre,"
                "description,format,file_name,stored_name,cover_name,file_size,pages,"
                "content_text,added_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [(f"Organize Scale Book {i}", "Scale Author", "Scale Publisher",
                  "2020", f"978000000{i:04d}", "English", "Science",
                  "A complete description of this scale test book for organizing.",
                  "txt", f"scale-{i}.txt", "", "", 100, 10,
                  "Chapter 1\nScale text about knowledge and courage.",
                  "2026-01-01 00:00:00") for i in range(1000)])
            _db.commit(); _db.close()
            _r = req("/api/organize/job/start", {"restart": True})
            check("api organize 1000-book start", _r["job"]["total"] >= 1000
                  and _r["job"]["status"] == "running" and _r["job"]["done"] == 0,
                  str(_r["job"]))
            _seen = []
            _r = req("/api/organize/job/step", {"limit": 20}); _seen += _r["processed"]
            check("api organize step 20", len(_r["processed"]) == 20
                  and _r["job"]["done"] == 20 and _r["remaining"] == _r["job"]["total"] - 20)
            req("/api/organize/job/cancel", {})
            _r = req("/api/organize/job/step", {"limit": 20})
            check("api organize cancel blocks step", _r["processed"] == []
                  and req("/api/organize/job")["job"]["status"] == "cancelled")
            req("/api/organize/job/resume", {})
            _r = req("/api/organize/job/step", {"limit": 20})
            check("api organize resume skips done",
                  len(_r["processed"]) == 20
                  and not (set(_r["processed"]) & set(_seen))
                  and _r["job"]["done"] == 40)
            _seen += _r["processed"]
            req("/api/organize/job/pause", {})
            _r = req("/api/organize/job/step", {"limit": 20})
            check("api organize pause blocks step", _r["processed"] == []
                  and _r["job"]["done"] == 40)
            req("/api/organize/job/resume", {})
            # restart simulation: a fresh server process on the same data
            _proc2 = subprocess.Popen(
                [sys.executable, os.path.join(app, "server", "app.py"),
                 "--port", "18780", "--no-browser"],
                env=dict(os.environ, LUMEN_METADATA_OFFLINE="1"),
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            try:
                def _req2(path, body=None, tok=""):
                    _rq = urllib.request.Request(
                        "http://127.0.0.1:18780" + path,
                        data=json.dumps(body).encode() if body is not None else None,
                        headers={"Content-Type": "application/json",
                                 "Authorization": "Bearer " + tok},
                        method="POST" if body is not None else "GET")
                    with urllib.request.urlopen(_rq, timeout=30) as _resp:
                        return json.loads(_resp.read() or b"{}")
                for _i in range(50):
                    try: _req2("/api/status"); break
                    except Exception: time.sleep(0.2)
                _tok2 = _req2("/api/login", {"username": "admin",
                                             "password": "test1234"})["token"]
                _job2 = _req2("/api/organize/job", tok=_tok2)["job"]
                check("organize job persists across restart",
                      _job2["done"] == 40 and _job2["status"] == "running",
                      str(_job2))
                _r2 = _req2("/api/organize/job/step", {"limit": 20}, tok=_tok2)
                check("organize after restart skips done",
                      len(_r2["processed"]) == 20
                      and not (set(_r2["processed"]) & set(_seen))
                      and _r2["job"]["done"] == 60, str(_r2["job"]))
            finally:
                _proc2.terminate()
                try: _proc2.wait(timeout=5)
                except Exception: _proc2.kill()
            req("/api/organize/job/cancel", {})
        finally:
            _mock.shutdown()
    finally:
        proc.terminate()
        try: proc.wait(timeout=5)
        except Exception: proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{PASS} passed, {FAIL} failed")
    sys.exit(1 if FAIL else 0)
if __name__ == "__main__":
    main()
