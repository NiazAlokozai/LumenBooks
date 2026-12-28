#!/usr/bin/env python3
"""Lumen Books workflow tests — run: python3 tests/test_workflow.py"""
import base64, io, json, os, shutil, subprocess, sys, tempfile, time, urllib.request, zipfile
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
        <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest>
        <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>''')
        z.writestr("OEBPS/c1.xhtml", "<html><head><title>Departure</title></head><body><h1>Departure</h1><p>The ship left at dawn. Focus matters.</p></body></html>")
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
        d = req("/api/demo/load", {}); check("demo loads 3", len(d["ids"]) == 3)
        books = req("/api/books")["books"]; check("books listed", len(books) == 3)
        check("demo marked", all("(DEMO)" in b["title"] for b in books))
        epub = make_epub(); docx = make_docx(); pdf, mod = make_pdf()
        imp = req("/api/books/import", {"files": [
            {"name": "voyage.epub", "data": base64.b64encode(epub).decode()},
            {"name": "notes.docx", "data": base64.b64encode(docx).decode()},
            {"name": "sample.PDF", "data": base64.b64encode(pdf).decode()},
            {"name": "plain.txt", "data": base64.b64encode(b"Chapter 1\nPlain text book about focus.\n").decode()},
            {"name": "bad.exe", "data": base64.b64encode(b"MZ").decode()}]})
        check("import 4 ok 1 error", len(imp["imported"]) == 4 and len(imp["errors"]) == 1, str(imp))
        books = req("/api/books")["books"]
        by_fmt = {b["format"]: b for b in books if not b["demo"]}
        check("epub metadata", by_fmt["epub"]["title"] == "Test Voyage" and by_fmt["epub"]["author"] == "Jane Tester")
        check("docx metadata", by_fmt["docx"]["title"] == "Docx Notes")
        content = req(f"/api/books/{by_fmt['epub']['id']}/content")
        check("epub chapters", content["kind"] == "chapters" and len(content["chapters"]) == 2)
        check("epub chapter title", content["chapters"][0]["title"] == "Departure")
        content = req(f"/api/books/{by_fmt['docx']['id']}/content")
        check("docx readable", "Hello from docx" in content["chapters"][0]["html"])
        content = req(f"/api/books/{by_fmt['pdf']['id']}/content")
        check("pdf content kind", content["kind"] == "pdf" and content["pages"] >= 1)
        code, raw, headers = req(f"/api/books/{by_fmt['pdf']['id']}/file", raw=True)
        check("pdf inline mime", headers.get_content_type() == "application/pdf" and raw[:4] == b"%PDF")
        check("pdf inline disposition", "inline" in (headers.get("Content-Disposition") or ""))
        # search content + notes
        res = req("/api/search?q=focus")["books"]
        check("content search finds books", len(res) >= 2, str([b['title'] for b in res]))
        bid = by_fmt["epub"]["id"]
        req(f"/api/books/{bid}/notes", {"kind": "highlight", "chapter": 0, "quote": "Focus matters.", "text": ""})
        req(f"/api/books/{bid}/notes", {"kind": "bookmark", "chapter": 1, "text": "Bookmark"})
        notes = req(f"/api/books/{bid}/notes")["notes"]; check("notes saved", len(notes) == 2)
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
        d = req("/api/demo/clear", {}); check("demo cleared", d["removed"] == 3)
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
        gloss = _json.load(open(os.path.join(ROOT,"server","glossary.json"), encoding="utf-8"))
        check("glossary 500+ words", len(gloss) >= 500, str(len(gloss)))
        ent = req("/api/dictionary?word=remarkable")["entry"]
        check("dictionary glossary ps/ur", bool(ent["en"]) and bool(ent["ps"]) and bool(ent["ur"]))
        ent2 = req("/api/dictionary?word=Remarkable")["entry"]
        check("dictionary cached", bool(ent2.get("cached")) and ent2["ps"] == ent["ps"])
        # dictionary API key: save masked, never in backup, remove
        fake_key = "TESTKEY-1234567890abcd"
        st = req("/api/settings", {"dict_provider":"gemini","dict_model":"","dict_api_key":fake_key})["settings"]
        check("api key masked", st["dict_api_key_set"] and fake_key not in str(st)
              and st["dict_api_key_masked"].endswith("abcd"))
        bk2 = req("/api/backup/create", {})
        import zipfile as _zf
        zpath = os.path.join(app, "backups", bk2["name"])
        with _zf.ZipFile(zpath) as z:
            blob = b"".join(z.read(n) for n in z.namelist())
        check("api key excluded from backup", fake_key.encode() not in blob)
        # lookup still works with a (fake) key present: AI fails -> glossary fallback
        ent3 = req("/api/dictionary?word=habit")["entry"]
        check("lookup fallback with key", bool(ent3["ps"]) and bool(ent3["ur"]))
        st = req("/api/settings", {"dict_api_key":"__REMOVE__"})["settings"]
        check("api key removed", not st["dict_api_key_set"])
        try:
            req("/api/dictionary?word=zzqxwunknownword")
            check("dictionary unknown honest", False)
        except Exception:
            check("dictionary unknown honest", True)
    finally:
        proc.terminate()
        try: proc.wait(timeout=5)
        except Exception: proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{PASS} passed, {FAIL} failed")
    sys.exit(1 if FAIL else 0)
if __name__ == "__main__":
    main()
