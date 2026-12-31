#!/usr/bin/env python3
"""Exact-highlight anchor storage tests (PC server).

Run: python3 tests/test_highlight_anchor_server.py
A highlight now stores char offsets (notes.anchor JSON) so repainting
paints only the selected words. Checks: fresh DB has the column, an
older DB (notes without anchor) migrates in place keeping its notes,
and the save/transfer paths carry the anchor. No server is started;
init_db runs against a temp data dir."""
import importlib.util, os, sqlite3, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PASS = FAIL = 0

def check(name, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1; print(f"  ok  {name}")
    else:
        FAIL += 1; print(f"FAIL  {name} {extra}")

def load_server(data_dir):
    os.environ["LUMEN_DATA_DIR"] = data_dir
    os.environ["LUMEN_BACKUP_DIR"] = os.path.join(data_dir, "backups")
    spec = importlib.util.spec_from_file_location(
        "lumenapp_hl", os.path.join(ROOT, "server", "app.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

with tempfile.TemporaryDirectory() as tmp:
    # fresh database
    fresh = os.path.join(tmp, "fresh"); os.makedirs(os.path.join(fresh, "files"))
    mod = load_server(fresh)
    mod.init_db()
    c = mod.db()
    cols = {r[1] for r in c.execute("PRAGMA table_info(notes)")}
    check("fresh DB notes has anchor column", "anchor" in cols, str(cols))
    c.execute("INSERT INTO notes(book_id,kind,page,quote,anchor) VALUES(1,'highlight',65,'some words',?)",
              ('{"v":1,"start":10,"end":20}',))
    c.commit()
    row = c.execute("SELECT anchor FROM notes").fetchone()
    check("anchor round-trips", row[0] == '{"v":1,"start":10,"end":20}', row[0])
    c.close()

    # older database: notes table without anchor, one saved highlight
    old = os.path.join(tmp, "old"); os.makedirs(os.path.join(old, "files"))
    raw = sqlite3.connect(os.path.join(old, "lumen.db"))
    raw.execute("""CREATE TABLE notes(id INTEGER PRIMARY KEY, book_id INTEGER,
        kind TEXT DEFAULT 'note', page INTEGER DEFAULT 0, chapter INTEGER DEFAULT 0,
        quote TEXT DEFAULT '', text TEXT DEFAULT '', color TEXT DEFAULT 'yellow',
        created_at TEXT, scroll REAL DEFAULT 0)""")
    raw.execute("INSERT INTO notes(book_id,kind,page,quote) VALUES(1,'highlight',65,'some words')")
    raw.commit(); raw.close()
    mod = load_server(old)
    mod.init_db()
    c = mod.db()
    cols = {r[1] for r in c.execute("PRAGMA table_info(notes)")}
    check("old DB migrates: anchor column added", "anchor" in cols, str(cols))
    row = c.execute("SELECT quote, anchor FROM notes").fetchone()
    check("old highlight kept, anchor empty (quote repaint)",
          row[0] == "some words" and row[1] == "", str(tuple(row)))
    c.close()

src = open(os.path.join(ROOT, "server", "app.py"), encoding="utf-8").read()
check("notes POST saves anchor", 'str(data.get("anchor") or "")[:200]' in src)
check("transfer export carries anchor", '"anchor": n["anchor"]' in src)
check("transfer import saves anchor", 'str(n.get("anchor") or "")[:200]' in src)

and_api = os.path.expanduser(
    "~/workspace/afghan-reader-android/www/js/android-api.js")
if os.path.exists(and_api):
    a = open(and_api, encoding="utf-8").read()
    check("android notes save anchor", "anchor:String(body.anchor" in a)
    check("android transfer carries anchor",
          "anchor:n.anchor" in a and "anchor:String(n.anchor" in a)

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
