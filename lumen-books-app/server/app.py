#!/usr/bin/env python3
"""Afghan Reader — premium personal digital library & reader.
Developer: Niaz Ur Rehman Alokozai.
Offline, Python stdlib + SQLite. Books stay on this computer.
Run: python3 server/app.py [--port 8777] [--no-browser]"""
import argparse, atexit, base64, hashlib, html, io, json, math, os, re, secrets, shutil, socket, sqlite3, time
import gzip, struct, subprocess, sys, threading, unicodedata, webbrowser, zipfile, zlib
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote, quote as urlquote
import urllib.error, urllib.request
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.environ.get("LUMEN_DATA_DIR") or os.path.join(ROOT, "data")
FILES_DIR = os.path.join(DATA_DIR, "files")
BACKUP_DIR = os.environ.get("LUMEN_BACKUP_DIR") or os.path.join(ROOT, "backups")
STATIC_DIR = os.environ.get("LUMEN_STATIC_DIR") or os.path.join(ROOT, "static")
DB_PATH = os.path.join(DATA_DIR, "lumen.db")
os.makedirs(FILES_DIR, exist_ok=True); os.makedirs(BACKUP_DIR, exist_ok=True)
DB_LOCK = threading.RLock()
MAX_UPLOAD = 200 * 1024 * 1024
FORMATS = ("pdf", "epub", "txt", "docx", "mobi", "azw3", "mp3", "m4a", "m4b", "ogg", "wav", "aac", "flac", "amr", "webm")
# App version. RELEASING A NEW VERSION: bump VERSION here AND the version in
# lumen-books-desktop/package.json, then publish a GitHub Release tagged
# v<VERSION> (e.g. v1.0.1) with AfghanReader-Setup-<VERSION>.exe attached.
# Installed apps check that release and remind the user to update.
VERSION = "1.6.9"
AUDIO_EXTS = ("mp3", "m4a", "m4b", "ogg", "wav", "aac", "flac", "amr", "webm", "wma")
APP_NAME = "Afghan Reader"
DEVELOPER = "Niaz Ur Rehman Alokozai"
# GitHub repo that publishes releases (rename here if the repo is renamed).
UPDATE_REPO = "NiazAlokozai/LumenBooks"
UPDATE_API_URL = os.environ.get("LUMEN_UPDATE_API_URL") or \
    f"https://api.github.com/repos/{UPDATE_REPO}/releases/latest"
DEFAULT_SETTINGS = {"app_name": "My Library", "setup_done": "0",
    "auto_backup_enabled": "1", "auto_backup_last_date": "", "auto_backup_last_file": "",
    "daily_goal_minutes": "30", "daily_goal_pages": "20", "accent": "violet",
    "update_auto_check": "1", "update_last_checked": "", "update_cached": "",
    "update_snooze_until": "", "update_skip_version": ""}

def now_iso(): return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
def kabul_today():
    return (datetime.now(timezone.utc) + timedelta(hours=4, minutes=30)).date().isoformat()
def db():
    c = sqlite3.connect(DB_PATH); c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON"); return c
def init_db():
    with DB_LOCK:
        c = db()
        c.executescript("""
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT,
          password_hash TEXT, salt TEXT, role TEXT DEFAULT 'admin', created_at TEXT);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT, expires_at TEXT DEFAULT '', persistent INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY, title TEXT, author TEXT DEFAULT '',
          publisher TEXT DEFAULT '', year TEXT DEFAULT '', isbn TEXT DEFAULT '', language TEXT DEFAULT '',
          genre TEXT DEFAULT '', description TEXT DEFAULT '', format TEXT, file_name TEXT,
          stored_name TEXT, cover_name TEXT DEFAULT '', cover_source TEXT DEFAULT '', file_size INTEGER DEFAULT 0,
          pages INTEGER DEFAULT 0, progress REAL DEFAULT 0, position TEXT DEFAULT '{}',
          status TEXT DEFAULT 'want', favorite INTEGER DEFAULT 0, rating INTEGER DEFAULT 0,
          content_text TEXT DEFAULT '', demo INTEGER DEFAULT 0, added_at TEXT, last_opened TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS shelves(id INTEGER PRIMARY KEY, name TEXT UNIQUE, color TEXT DEFAULT '#7c5cff', created_at TEXT);
        CREATE TABLE IF NOT EXISTS book_shelves(book_id INTEGER, shelf_id INTEGER, PRIMARY KEY(book_id,shelf_id));
        CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, book_id INTEGER, kind TEXT DEFAULT 'note',
          page INTEGER DEFAULT 0, chapter INTEGER DEFAULT 0, quote TEXT DEFAULT '', text TEXT DEFAULT '',
          color TEXT DEFAULT 'yellow', created_at TEXT);
        CREATE TABLE IF NOT EXISTS reading_sessions(id INTEGER PRIMARY KEY, book_id INTEGER,
          minutes REAL DEFAULT 0, pages INTEGER DEFAULT 0, day TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, text TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS dictionary_cache(word TEXT PRIMARY KEY, en TEXT DEFAULT '',
          ps TEXT DEFAULT '', ur TEXT DEFAULT '', phonetic TEXT DEFAULT '', example TEXT DEFAULT '',
          source TEXT DEFAULT '', created_at TEXT);
        CREATE TABLE IF NOT EXISTS organize_state(book_id INTEGER PRIMARY KEY,
          status TEXT DEFAULT 'pending', updated_at TEXT DEFAULT '', changes TEXT DEFAULT '[]');
        CREATE TABLE IF NOT EXISTS organize_job(id INTEGER PRIMARY KEY CHECK(id=1),
          status TEXT DEFAULT 'idle', total INTEGER DEFAULT 0, done INTEGER DEFAULT 0,
          failed INTEGER DEFAULT 0, started TEXT DEFAULT '', updated TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS summary_jobs(book_id INTEGER PRIMARY KEY,
          mode TEXT DEFAULT 'extractive', status TEXT DEFAULT 'idle',
          total_chunks INTEGER DEFAULT 0, done_chunks INTEGER DEFAULT 0,
          chunk_summaries TEXT DEFAULT '[]', final_text TEXT DEFAULT '',
          error TEXT DEFAULT '', updated TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS saved_summaries(id INTEGER PRIMARY KEY,
          book_id INTEGER, mode TEXT DEFAULT 'extractive', text TEXT DEFAULT '',
          created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '',
          UNIQUE(book_id, mode));
        """)
        scols = {r[1] for r in c.execute("PRAGMA table_info(sessions)")}
        if "expires_at" not in scols:
            c.execute("ALTER TABLE sessions ADD COLUMN expires_at TEXT DEFAULT ''")
        if "persistent" not in scols:
            c.execute("ALTER TABLE sessions ADD COLUMN persistent INTEGER DEFAULT 0")
        # Migrate legacy plaintext session tokens to SHA-256 hashes in place,
        # so an already signed-in computer stays signed in after the update.
        for r in c.execute("SELECT token FROM sessions").fetchall():
            t = r[0]
            if t and not re.fullmatch(r"[0-9a-f]{64}", t):
                c.execute("UPDATE OR IGNORE sessions SET token=? WHERE token=?",
                          (hashlib.sha256(t.encode()).hexdigest(), t))
        cols = {r[1] for r in c.execute("PRAGMA table_info(books)")}
        if "cover_source" not in cols:
            c.execute("ALTER TABLE books ADD COLUMN cover_source TEXT DEFAULT ''")
        if "file_hash" not in cols:
            c.execute("ALTER TABLE books ADD COLUMN file_hash TEXT DEFAULT ''")
        for k, v in DEFAULT_SETTINGS.items():
            c.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))
        for name, color in [("Computer Science","#38bdf8"),("English Learning","#34d399"),
                ("Psychology","#f472b6"),("Philosophy","#a78bfa"),("Business","#fbbf24"),
                ("Science","#22d3ee"),("Free Books","#f2b04e"),("Personal Development","#fb923c"),("Fiction","#f87171"),("History","#d4a373"),("Design","#e879f9")]:
            c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)", (name, color, now_iso()))
        c.commit(); c.close()
def get_settings(c): return {r["key"]: r["value"] for r in c.execute("SELECT * FROM settings")}
def set_setting(c, k, v): c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", (k, str(v)))
def public_settings(c):
    d = get_settings(c)
    d["app_version"] = VERSION
    d["app_display_name"] = APP_NAME
    d["developer"] = DEVELOPER
    d["update_repo"] = UPDATE_REPO
    d.pop("update_cached", None)
    return d
def hash_password(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 120000).hex(), salt
# --- sessions: random token to the client, only its SHA-256 hash is stored.
# "Keep me signed in" = persistent 90-day session; otherwise 12-hour session.
SESSION_DAYS_PERSISTENT = 90
SESSION_HOURS = 12
def token_hash(tok): return hashlib.sha256((tok or "").encode()).hexdigest()
def create_session(c, user_id, keep):
    tok = secrets.token_urlsafe(32)
    exp = datetime.now() + (timedelta(days=SESSION_DAYS_PERSISTENT) if keep
                            else timedelta(hours=SESSION_HOURS))
    c.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,persistent) VALUES(?,?,?,?,?)",
              (token_hash(tok), user_id, now_iso(), exp.strftime("%Y-%m-%d %H:%M:%S"), 1 if keep else 0))
    return tok, exp
class ApiError(Exception):
    def __init__(self, code, msg): self.code, self.msg = code, msg
def log_activity(c, text): c.execute("INSERT INTO activity(text,created_at) VALUES(?,?)", (text, now_iso()))
def safe_name(name, fallback="book"):
    # Keep Unicode combining marks (Devanagari vowel signs/nukta, Arabic
    # harakat): \\w alone strips them and breaks Hindi titles.
    base = os.path.basename(name or "")
    name = "".join(ch if (ch.isalnum() or ch in "-. _\u200c\u200d"
                          or unicodedata.category(ch).startswith("M")) else "_"
                   for ch in base).strip(" .")
    return name or fallback
def clean_meta_text(s):
    """Repair garbled metadata: UTF-16 decoded as UTF-8 leaves \ufffd or
    NUL between every letter (screenshot: �T�h�e�...). Strip those, control
    chars and collapse spaces. Keeps Pashto/Urdu script intact."""
    s = str(s or "")
    s = s.replace("\x00", "")
    if s.count("\ufffd") >= 2:
        s = s.replace("\ufffd", "")
    s = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", s)
    return re.sub(r"\s+", " ", s).strip()
def decode_pdf_string(raw):
    """PDF literal/hex string bytes -> text. Many PDFs store Title/Author
    as UTF-16BE with BOM; decoding that as UTF-8 garbles every letter."""
    raw = raw.strip()
    if raw.startswith(b"\xfe\xff"):
        return clean_meta_text(raw[2:].decode("utf-16-be", "ignore"))
    if raw.startswith(b"\xff\xfe"):
        return clean_meta_text(raw[2:].decode("utf-16-le", "ignore"))
    if len(raw) >= 4 and raw[0:1] == b"\x00" and raw[2:3] == b"\x00":
        return clean_meta_text(raw.decode("utf-16-be", "ignore"))
    if len(raw) >= 4 and raw[1:2] == b"\x00" and raw[3:4] == b"\x00":
        return clean_meta_text(raw.decode("utf-16-le", "ignore"))
    # unescape PDF literal escapes incl. octal
    out = bytearray(); i = 0
    while i < len(raw):
        b = raw[i]
        if b == 0x5c and i + 1 < len(raw):
            n = raw[i+1:i+2]
            if n in b"nrtbf":
                out.append({110:10,114:13,116:9,98:8,102:12}[raw[i+1]]); i += 2; continue
            if n.isdigit():
                j = i + 1; oct_digits = b""
                while j < len(raw) and len(oct_digits) < 3 and raw[j:j+1].isdigit():
                    oct_digits += raw[j:j+1]; j += 1
                out.append(int(oct_digits, 8) & 0xff); i = j; continue
            out += n; i += 2; continue
        out.append(b); i += 1
    raw = bytes(out)
    if raw.startswith(b"\xfe\xff"):
        return clean_meta_text(raw[2:].decode("utf-16-be", "ignore"))
    try:
        return clean_meta_text(raw.decode("utf-8"))
    except Exception:
        return clean_meta_text(raw.decode("latin-1", "ignore"))
def sniff_audio(raw):
    """(ext, mime, label) from actual bytes, whatever the filename says.
    Urdu audiobooks are often AAC/MP4 or AMR renamed .mp3 — serving those
    as audio/mpeg gives 'element has no supported sources'."""
    if not raw: return None
    if raw[:3] == b"ID3" and len(raw) > 10:
        # An ID3 tag can sit in front of MP4/AAC too (cover embedding tools
        # do this). Skip the tag and sniff the real payload; only fall back
        # to MP3 when the payload is not recognisable.
        _sz = ((raw[6] & 0x7f) << 21) | ((raw[7] & 0x7f) << 14) | ((raw[8] & 0x7f) << 7) | (raw[9] & 0x7f)
        _off = 10 + _sz + (10 if raw[5] & 0x10 else 0)
        if 10 < _off < len(raw):
            _inner = sniff_audio(raw[_off:_off + 128])
            if _inner: return _inner
        return ("mp3", "audio/mpeg", "MP3")
    if raw[:4] == b"RIFF" and raw[8:12] == b"WAVE": return ("wav", "audio/wav", "WAV")
    if raw[4:8] == b"ftyp":
        brand = raw[8:12].decode("latin-1", "ignore")
        return ("m4b" if brand.startswith("M4B") else "m4a", "audio/mp4", "M4A/M4B (AAC in MP4)")
    if raw[:4] == b"OggS":
        return ("ogg", "audio/ogg", "OGG Opus" if b"OpusHead" in raw[:64] else "OGG Vorbis")
    if raw[:4] == b"fLaC": return ("flac", "audio/flac", "FLAC")
    if raw[:5] == b"#!AMR": return ("amr", "audio/amr", "AMR voice audio")
    if raw[:4] == b"\x1a\x45\xdf\xa3": return ("webm", "audio/webm", "WebM audio")
    if raw[:16] == bytes.fromhex("3026b2758e66cf11a6d900aa0062ce6c"):
        return ("wma", "audio/x-ms-wma", "WMA")
    if len(raw) > 2 and raw[0] == 0xff and (raw[1] & 0xe0) == 0xe0:
        layer = (raw[1] >> 1) & 0x3
        if layer == 0: return ("aac", "audio/aac", "AAC")
        return ("mp3", "audio/mpeg", "MP3")
    return None

def detect_mime(raw, file_name="", stored=""):
    if raw[:4] == b"%PDF": return "application/pdf"
    if raw[:8] == b"\x89PNG\r\n\x1a\n": return "image/png"
    if raw[:3] == b"\xff\xd8\xff": return "image/jpeg"
    if raw[:6] in (b"GIF87a", b"GIF89a"): return "image/gif"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP": return "image/webp"
    _a = sniff_audio(raw)
    if _a: return _a[1]
    ext = os.path.splitext(file_name or "")[1].lower()
    return {".pdf":"application/pdf",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",
      ".gif":"image/gif",".webp":"image/webp",".epub":"application/epub+zip",".mp3":"audio/mpeg",".aac":"audio/aac",".flac":"audio/flac",".amr":"audio/amr",".webm":"audio/webm",".wma":"audio/x-ms-wma",".m4a":"audio/mp4",".m4b":"audio/mp4",".ogg":"audio/ogg",".wav":"audio/wav",".txt":"text/plain; charset=utf-8",
      ".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".mobi":"application/x-mobipocket-ebook",".azw3":"application/vnd.amazon.ebook"}.get(ext, stored or "application/octet-stream")


# Electron/Chromium builds ship without the proprietary AAC codec, so a real
# M4A/AAC file reports "no supported sources" on Windows even with the right
# MIME type. When ffmpeg is bundled (Windows installer) or on PATH, transcode
# AAC-family audio to MP3 once and cache it beside the original.
_TRANSCODE_EXTS = ("m4a", "m4b", "aac", "wma", "amr")
def _ffmpeg_path():
    env = os.environ.get("AFGHAN_READER_FFMPEG")
    if env and os.path.isfile(env): return env
    for cand in (os.path.join(ROOT, "ffmpeg", "ffmpeg.exe"),
                 os.path.join(ROOT, "ffmpeg", "ffmpeg"),
                 os.path.join(os.path.dirname(ROOT), "ffmpeg", "ffmpeg.exe"),
                 os.path.join(ROOT, "..", "ffmpeg", "ffmpeg.exe")):
        cand = os.path.normpath(cand)
        if os.path.isfile(cand): return cand
    return shutil.which("ffmpeg")
def playable_audio_path(fp, sniff, force=False):
    """(path, mime) the player can actually decode. Original file unless it
    is AAC-family and ffmpeg can make a cached MP3 copy."""
    if not force and (not sniff or sniff[0] not in _TRANSCODE_EXTS):
        return fp, (sniff[1] if sniff else "")
    cache = fp + (".norm.mp3" if force else ".play.mp3")
    if os.path.isfile(cache) and os.path.getsize(cache) > 1024:
        return cache, "audio/mpeg"
    ff = _ffmpeg_path()
    if not ff: return fp, sniff[1]
    tmp = cache + ".tmp.mp3"
    try:
        r = subprocess.run([ff, "-y", "-v", "error", "-i", fp, "-vn",
                            "-codec:a", "libmp3lame", "-q:a", "4", "-ar", "44100", tmp],
                           timeout=600, capture_output=True)
        if r.returncode == 0 and os.path.isfile(tmp) and os.path.getsize(tmp) > 1024:
            os.replace(tmp, cache); return cache, "audio/mpeg"
    except Exception:
        pass
    try: os.remove(tmp)
    except Exception: pass
    return fp, sniff[1]

# ---------- text / metadata extraction ----------
def clean_title_from_filename(fn):
    t = os.path.splitext(os.path.basename(fn))[0]
    t = re.sub(r"[_\-]+", " ", t); t = re.sub(r"\s+", " ", t).strip()
    return t[:1].upper() + t[1:] if t else "Untitled Book"
def strip_tags(s):
    s = re.sub(r"(?is)<(script|style).*?</\1>", " ", s or "")
    s = re.sub(r"(?s)<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()
def sanitize_html(s):
    s = re.sub(r"(?is)<(script|style|iframe|object|embed|form).*?</\1>", "", s or "")
    s = re.sub(r"(?i)\son\w+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", s)
    s = re.sub(r"(?i)(href|src)\s*=\s*([\"'])\s*javascript:[^\"']*\2", r"\1=\2#\2", s)
    m = re.search(r"(?is)<body[^>]*>(.*)</body>", s)
    return m.group(1) if m else s
def _epub_resolve(base, href):
    href = unquote((href or "").split("#")[0])
    return os.path.normpath(os.path.join(base, href)).replace("\\", "/")
def epub_parse(raw):
    """Return (meta, chapters [{title,html,words}], cover or None).
    Uses META-INF/container.xml to find the OPF, the EPUB3 nav / EPUB2 NCX
    for real chapter titles, and inlines chapter images as data URIs so
    illustrations show in the reader offline."""
    meta, chapters, cover = {}, [], None
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist(); nameset = set(names)
        opf_name = None
        if "META-INF/container.xml" in nameset:
            try:
                root = ET.fromstring(z.read("META-INF/container.xml"))
                for el in root.iter():
                    if el.tag.endswith("rootfile") and el.get("full-path"):
                        opf_name = el.get("full-path"); break
            except Exception: pass
        if not opf_name or opf_name not in nameset:
            opf_name = next((n for n in names if n.lower().endswith(".opf")), None)
        manifest, spine, base, toc_titles = {}, [], "", {}
        if opf_name:
            base = os.path.dirname(opf_name)
            root = ET.fromstring(z.read(opf_name))
            ns = {"dc": "http://purl.org/dc/elements/1.1/"}
            def dc(tag):
                el = root.find(f".//dc:{tag}", ns)
                return (el.text or "").strip() if el is not None and el.text else ""
            meta = {"title": dc("title"), "author": dc("creator"), "publisher": dc("publisher"),
                    "language": dc("language"), "description": strip_tags(dc("description"))[:2000]}
            d = dc("date"); meta["year"] = d[:4] if d else ""
            for ident in root.findall(".//dc:identifier", ns):
                if ident.text and re.search(r"97[89][\d\- ]{10,}", ident.text):
                    meta["isbn"] = ident.text.strip(); break
            for item in root.iter():
                if item.tag.endswith("item") and item.get("id"):
                    manifest[item.get("id")] = (item.get("href",""), item.get("media-type",""), item.get("properties",""))
            for ref in root.iter():
                if ref.tag.endswith("itemref"): spine.append(ref.get("idref"))
            cover_id = None
            for m in root.iter():
                if m.tag.endswith("meta") and m.get("name") == "cover": cover_id = m.get("content")
            for iid, (href, mt, props) in manifest.items():
                if "cover-image" in props or iid == cover_id:
                    path = _epub_resolve(base, href)
                    if path in nameset:
                        cover = (z.read(path), os.path.splitext(path)[1].lower() or ".jpg"); break
            # TOC titles: EPUB3 nav document, else EPUB2 NCX
            for iid, (href, mt, props) in manifest.items():
                if "nav" in props.split():
                    path = _epub_resolve(base, href)
                    if path in nameset:
                        doc = z.read(path).decode("utf-8", "ignore")
                        for m in re.finditer(r'(?is)<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', doc):
                            t = strip_tags(m.group(2))
                            if t: toc_titles[_epub_resolve(os.path.dirname(path), m.group(1))] = t[:120]
            if not toc_titles:
                for iid, (href, mt, props) in manifest.items():
                    if "ncx" in mt or href.lower().endswith(".ncx"):
                        path = _epub_resolve(base, href)
                        if path in nameset:
                            try:
                                nroot = ET.fromstring(z.read(path))
                                for np_ in nroot.iter():
                                    if np_.tag.endswith("navPoint"):
                                        label = src = ""
                                        for el in np_.iter():
                                            if el.tag.endswith("text") and el.text and not label: label = el.text.strip()
                                            if el.tag.endswith("content") and el.get("src"): src = el.get("src")
                                        if label and src:
                                            toc_titles[_epub_resolve(os.path.dirname(path), src)] = label[:120]
                            except Exception: pass
        def inline_images(body, chapter_path):
            cbase = os.path.dirname(chapter_path)
            def repl(m):
                attr, q, src = m.group(1), m.group(2), m.group(3)
                if src.startswith(("data:", "http://", "https://")): return m.group(0)
                path = _epub_resolve(cbase, src)
                if path not in nameset: return m.group(0)
                data = z.read(path)
                if len(data) > 3_000_000: return m.group(0)
                mime = detect_mime(data, path)
                return f'{attr}={q}data:{mime};base64,{base64.b64encode(data).decode()}{q}'
            return re.sub(r'(?i)(src|xlink:href)\s*=\s*(["\'])([^"\']+)\2', repl, body)
        seen = set()
        for iid in spine:
            if iid not in manifest: continue
            href, mt, props = manifest[iid]
            if "nav" in props.split(): continue
            if "html" not in mt and not href.lower().endswith((".xhtml", ".html", ".htm")): continue
            path = _epub_resolve(base, href)
            if path not in nameset or path in seen: continue
            seen.add(path)
            doc = z.read(path).decode("utf-8", "ignore")
            tm = re.search(r"(?is)<title[^>]*>(.*?)</title>", doc) or re.search(r"(?is)<h[12][^>]*>(.*?)</h[12]>", doc)
            title = toc_titles.get(path) or (strip_tags(tm.group(1))[:120] if tm else "")
            body = inline_images(sanitize_html(doc), path)
            text = strip_tags(body)
            if text or "<img" in body.lower():
                chapters.append({"title": title or f"Chapter {len(chapters)+1}", "html": body,
                                 "words": len(text.split())})
        if not chapters:
            for n in sorted(names):
                if n.lower().endswith((".xhtml", ".html", ".htm")):
                    doc = z.read(n).decode("utf-8", "ignore"); body = inline_images(sanitize_html(doc), n)
                    text = strip_tags(body)
                    if text: chapters.append({"title": toc_titles.get(n) or f"Chapter {len(chapters)+1}",
                                               "html": body, "words": len(text.split())})
    return meta, chapters, cover
def docx_parse(raw):
    meta, paras = {}, []
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        if "docProps/core.xml" in names:
            root = ET.fromstring(z.read("docProps/core.xml"))
            for el in root.iter():
                tag = el.tag.split("}")[-1]
                if tag == "title" and el.text: meta["title"] = el.text.strip()
                if tag == "creator" and el.text: meta["author"] = el.text.strip()
        if "word/document.xml" in names:
            root = ET.fromstring(z.read("word/document.xml"))
            for p in root.iter():
                if p.tag.endswith("}p"):
                    text = "".join(t.text or "" for t in p.iter() if t.tag.endswith("}t"))
                    if text.strip(): paras.append(text.strip())
    return meta, paras
def pdf_info_text(raw):
    meta = {}
    for key, field in [(b"Title","title"),(b"Author","author")]:
        m = re.search(rb"/" + key + rb"\s*\((?:\\.|[^()\\])*\)", raw[:400000])
        if m:
            s = m.group(0); s = s[s.index(b"(")+1:-1]
            v = decode_pdf_string(s)
            if v: meta[field] = v
            continue
        m = re.search(rb"/" + key + rb"\s*<([0-9A-Fa-f\s]+)>", raw[:400000])
        if m:
            try:
                v = decode_pdf_string(bytes.fromhex(re.sub(rb"\s", b"", m.group(1)).decode()))
                if v: meta[field] = v
            except Exception: pass
    texts = []
    if len(raw) > 40 * 1024 * 1024:
        return meta, ""  # huge PDF: metadata only; text is read in the reader
    scanned = 0
    for m in re.finditer(rb"stream\r?\n(.*?)endstream", raw, re.S):
        scanned += 1
        if scanned > 60: break
        data = m.group(1).rstrip(b"\r\n")
        if len(data) > 8 * 1024 * 1024: continue
        try: data = zlib.decompress(data, bufsize=4 * 1024 * 1024)
        except Exception: continue
        if len(data) > 8 * 1024 * 1024: continue
        for t in re.findall(rb"\((?:\\.|[^()\\])*\)\s*Tj", data):
            s = t[1:t.rindex(b")")]
            texts.append(s.decode("utf-8", "ignore").replace("\\(", "(").replace("\\)", ")"))
        for arr in re.findall(rb"\[(.*?)\]\s*TJ", data, re.S):
            texts.append("".join(x.decode("utf-8","ignore") for x in re.findall(rb"\((?:\\.|[^()\\])*\)", arr)))
        if sum(len(x) for x in texts) > 400000: break
    return meta, " ".join(texts)[:400000]
def mobi_title(raw):
    try:
        name_len = struct.unpack(">I", raw[0x54:0x58])[0]
        name_off = struct.unpack(">I", raw[0x50:0x54])[0]
        return raw[name_off:name_off+name_len].decode("utf-8", "ignore").strip()
    except Exception: return ""
def chapters_from_text(text):
    parts = re.split(r"\n(?=(?:chapter|CHAPTER|Chapter)\s+[\dIVXLC]+\b)", text or "")
    chapters = []
    for i, p in enumerate(parts):
        p = p.strip()
        if not p: continue
        lines = [l.strip() for l in p.splitlines() if l.strip()]
        title = lines[0][:100] if lines and len(lines[0]) < 100 else f"Part {i+1}"
        chapters.append({"title": title, "html": "".join(f"<p>{html.escape(l)}</p>" for l in lines)})
    if not chapters and text.strip():
        chapters = [{"title": "Book", "html": "".join(f"<p>{html.escape(l)}</p>" for l in text.splitlines() if l.strip())}]
    return chapters
def _pdf_escape(s):
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

def build_pdf(pages):
    """pages: list of (width_pt, height_pt, content_stream_bytes, extra_objects)
    extra_objects: list of (dict_bytes, stream_bytes_or_None) referenced from
    the content as /Im1.. /ImN in order. Returns PDF bytes."""
    objects = []  # bytes per object, 1-based
    def add(body): objects.append(body); return len(objects)
    font_id = None
    page_ids = []
    # reserve: 1 catalog, 2 pages, 3 font; fill later
    objects = [b"", b"", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for (w, h, content, extras) in pages:
        xobjs = ""
        for i, (d, stream) in enumerate(extras):
            if stream is not None:
                body = d + b"\nstream\n" + stream + b"\nendstream"
            else:
                body = d
            oid = add(body)
            xobjs += f" /Im{i+1} {oid} 0 R"
        content_id = add(b"<< /Length %d >>\nstream\n" % len(content) + content + b"\nendstream")
        page = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] "
                f"/Resources << /Font << /F1 3 0 R >>"
                + (f" /XObject <<{xobjs} >>" if xobjs else "")
                + f" >> /Contents {content_id} 0 R >>").encode()
        page_ids.append(add(page))
    kids = " ".join(f"{i} 0 R" for i in page_ids)
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects)+1}\n".encode()
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\n"
            f"startxref\n{xref}\n%%EOF\n").encode()
    return bytes(out)

def text_to_pdf(text, title=""):
    """Plain text -> clean A4 PDF (Helvetica). Non-Latin letters (Pashto /
    Dari script) cannot be drawn by this simple writer and become '?':
    the generators write in English, which is what scholarships ask for."""
    lines = []
    if title:
        lines.append((title, 16, True)); lines.append(("", 11, False))
    for para in str(text or "").split("\n"):
        if not para.strip():
            lines.append(("", 11, False)); continue
        # wrap at ~92 chars for 11pt Helvetica on A4
        words, cur = para.split(), ""
        for wd in words:
            if len(cur) + len(wd) + 1 > 92 and cur:
                lines.append((cur, 11, False)); cur = wd
            else:
                cur = (cur + " " + wd).strip()
        if cur: lines.append((cur, 11, False))
    pages, cur, y = [], [], 800
    for (line, size, bold) in lines:
        step = 22 if bold else 15
        if y - step < 50:
            pages.append(cur); cur, y = [], 800
        safe = line.encode("latin-1", "replace").decode("latin-1")
        cur.append(f"BT /F1 {size} Tf 50 {y} Td ({_pdf_escape(safe)}) Tj ET")
        y -= step
    pages.append(cur)
    return build_pdf([(595, 842, "\n".join(p).encode("latin-1"), []) for p in pages])

def jpeg_size(raw):
    """(width, height, components) from a JPEG SOF marker, or None."""
    if raw[:2] != b"\xff\xd8": return None
    i = 2
    while i + 9 < len(raw):
        if raw[i] != 0xFF: i += 1; continue
        marker = raw[i+1]
        if marker in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack(">HH", raw[i+5:i+9])
            return w, h, raw[i+9]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2; continue
        length = struct.unpack(">H", raw[i+2:i+4])[0]
        i += 2 + length
    return None

def png_decode_rgb(raw):
    """Decode an 8-bit non-interlaced PNG to (w, h, rgb_bytes).
    Supports colour types 0 (grey), 2 (RGB), 3 (palette), 4 (grey+alpha),
    6 (RGBA). Alpha is flattened onto white. Raises ApiError otherwise."""
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ApiError(400, "That file is not a PNG image.")
    pos, idat, plte, trns = 8, b"", None, None
    w = h = bit_depth = color_type = interlace = None
    while pos + 8 <= len(raw):
        length = struct.unpack(">I", raw[pos:pos+4])[0]
        ctype = raw[pos+4:pos+8]
        data = raw[pos+8:pos+8+length]
        if ctype == b"IHDR":
            w, h, bit_depth, color_type, _c, _f, interlace = struct.unpack(">IIBBBBB", data)
        elif ctype == b"PLTE": plte = data
        elif ctype == b"tRNS": trns = data
        elif ctype == b"IDAT": idat += data
        elif ctype == b"IEND": break
        pos += 12 + length
    if bit_depth != 8 or interlace:
        raise ApiError(400, "This PNG type is not supported here. Open it in the "
                            "Image Tools and save it as JPG first, then make the PDF.")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color_type)
    if not channels:
        raise ApiError(400, "This PNG type is not supported here. Save it as JPG first.")
    try:
        scan = zlib.decompress(idat)
    except Exception:
        raise ApiError(400, "That PNG file looks damaged.")
    stride = w * channels
    out_rows, prev, p = [], bytearray(stride), 0
    for _y in range(h):
        ftype = scan[p]; p += 1
        row = bytearray(scan[p:p+stride]); p += stride
        for i in range(stride):
            a = row[i-channels] if i >= channels else 0
            b = prev[i]
            c = prev[i-channels] if i >= channels else 0
            if ftype == 1: row[i] = (row[i] + a) & 0xFF
            elif ftype == 2: row[i] = (row[i] + b) & 0xFF
            elif ftype == 3: row[i] = (row[i] + (a + b) // 2) & 0xFF
            elif ftype == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        out_rows.append(bytes(row)); prev = row
    rgb = bytearray(w * h * 3)
    for y, row in enumerate(out_rows):
        for x in range(w):
            src = row[x*channels:(x+1)*channels]
            if color_type == 0: r = g = bch = src[0]
            elif color_type == 3:
                idx = src[0] * 3
                r, g, bch = (plte[idx], plte[idx+1], plte[idx+2]) if plte and idx+2 < len(plte) else (255, 255, 255)
            elif color_type == 2: r, g, bch = src
            elif color_type == 4:
                a = src[1] / 255; r = g = bch = int(src[0] * a + 255 * (1 - a))
            else:
                a = src[3] / 255
                r, g, bch = (int(src[i] * a + 255 * (1 - a)) for i in range(3))
            o = (y * w + x) * 3
            rgb[o], rgb[o+1], rgb[o+2] = r, g, bch
    return w, h, bytes(rgb)

PAGE_SIZES = {"A4": (595, 842), "Letter": (612, 792)}
def images_to_pdf(images, page_size="A4"):
    """images: list of raw bytes (JPEG or PNG). One image per page, fitted
    inside the page with a small margin, keeping its shape."""
    pw, ph = PAGE_SIZES.get(page_size, PAGE_SIZES["A4"])
    pages = []
    for raw in images:
        js = jpeg_size(raw)
        if js:
            w, h, comp = js
            space = "/DeviceGray" if comp == 1 else "/DeviceRGB" if comp == 3 else "/DeviceCMYK"
            extra = (f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} "
                     f"/ColorSpace {space} /BitsPerComponent 8 /Filter /DCTDecode "
                     f"/Length {len(raw)} >>").encode()
            stream = raw
        elif raw[:8] == b"\x89PNG\r\n\x1a\n":
            w, h, rgb = png_decode_rgb(raw)
            comp_data = zlib.compress(rgb, 6)
            extra = (f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} "
                     f"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode "
                     f"/Length {len(comp_data)} >>").encode()
            stream = comp_data
        else:
            raise ApiError(400, "Only JPG and PNG images can go into a PDF here. "
                                "Convert the file in the Image Tools first.")
        margin = 36
        scale = min((pw - 2 * margin) / w, (ph - 2 * margin) / h)
        dw, dh = round(w * scale, 2), round(h * scale, 2)
        x, y = round((pw - dw) / 2, 2), round((ph - dh) / 2, 2)
        content = f"q {dw} 0 0 {dh} {x} {y} cm /Im1 Do Q".encode()
        pages.append((pw, ph, content, [(extra, stream)]))
    if not pages:
        raise ApiError(400, "Choose at least one image first.")
    return build_pdf(pages)

# ------------------------------------------- merge / split (simple PDFs)
# Works on ordinary PDFs whose objects are stored plainly (most PDFs made
# by scanners, Word export and this app). Encrypted PDFs and PDFs with
# compressed object streams are refused with a clear message instead of
# producing a broken file.
def _pdf_objects(raw):
    if not raw.startswith(b"%PDF"):
        raise ApiError(400, "That file is not a PDF.")
    if b"/Encrypt" in raw:
        raise ApiError(400, "That PDF is password-protected, so it cannot be merged "
                            "or split here. Remove its password first.")
    if b"/ObjStm" in raw:
        raise ApiError(400, "That PDF uses compressed objects, which this simple tool "
                            "cannot read. It works with PDFs from scanners, Word "
                            "export, and this app.")
    objs = {}
    for m in re.finditer(rb"(\d+)\s+(\d+)\s+obj\b", raw):
        num = int(m.group(1))
        end = raw.find(b"endobj", m.end())
        if end < 0: continue
        objs[num] = raw[m.end():end].strip(b"\r\n")
    if not objs:
        raise ApiError(400, "No readable pages were found in that PDF.")
    return objs

def _obj_dict_part(body):
    i = body.find(b"stream")
    return body if i < 0 else body[:i]

def _pdf_pages(raw):
    objs = _pdf_objects(raw)
    pages = []
    for num, body in objs.items():
        d = _obj_dict_part(body)
        if re.search(rb"/Type\s*/Page(?![a-zA-Z])", d):
            pages.append(num)
    # Order pages by the /Kids list of the Pages tree when we can find it.
    for num, body in objs.items():
        d = _obj_dict_part(body)
        if re.search(rb"/Type\s*/Pages(?![a-zA-Z])", d):
            kids = re.search(rb"/Kids\s*\[([^\]]*)\]", d)
            if kids:
                order = [int(x) for x in re.findall(rb"(\d+)\s+\d+\s+R", kids.group(1))]
                flat = []
                def walk(n, depth=0):
                    if depth > 8 or n not in objs: return
                    dd = _obj_dict_part(objs[n])
                    if re.search(rb"/Type\s*/Page(?![a-zA-Z])", dd):
                        flat.append(n); return
                    km = re.search(rb"/Kids\s*\[([^\]]*)\]", dd)
                    if km:
                        for k in re.findall(rb"(\d+)\s+\d+\s+R", km.group(1)):
                            walk(int(k), depth + 1)
                for n in order: walk(n)
                if flat: pages = flat
            break
    if not pages:
        raise ApiError(400, "No pages were found in that PDF.")
    return objs, pages

def _extract_entry(dict_bytes, key):
    """Extract '/Key value' where value is a <<dict>>, [array], /Name,
    number or 'N G R' reference. Returns bytes or None."""
    m = re.search(rb"/" + key + rb"(?![a-zA-Z])\s*", dict_bytes)
    if not m: return None
    i = m.end()
    if dict_bytes[i:i+2] == b"<<":
        depth, j = 0, i
        while j < len(dict_bytes) - 1:
            if dict_bytes[j:j+2] == b"<<": depth += 1; j += 2
            elif dict_bytes[j:j+2] == b">>":
                depth -= 1; j += 2
                if depth == 0: break
            else: j += 1
        return dict_bytes[i:j]
    if dict_bytes[i:i+1] == b"[":
        j = dict_bytes.find(b"]", i)
        return dict_bytes[i:j+1] if j >= 0 else None
    m2 = re.match(rb"(\d+\s+\d+\s+R|/[^\s<>\[\]/]+|[\d.\-]+)", dict_bytes[i:])
    return m2.group(1) if m2 else None

def merge_split_pdf(sources, rotations=None):
    """sources: list of (raw_bytes, page_indexes_or_None_for_all).
    rotations: optional {output_page_index_0based: degrees} or list of
    degrees aligned with output pages; injects/replaces /Rotate.
    Returns a new PDF with those pages, copying every object they use."""
    new_objects = [b"", b""]  # 1 catalog, 2 pages
    page_new_ids = []
    def rotation_for(out_index):
        if not rotations: return 0
        try:
            deg = rotations.get(out_index, rotations.get(str(out_index), 0)) \
                if isinstance(rotations, dict) else rotations[out_index]
        except Exception:
            return 0
        try: return int(deg) % 360
        except Exception: return 0
    for raw, wanted in sources:
        objs, pages = _pdf_pages(raw)
        if wanted is not None:
            chosen = []
            for idx in wanted:
                if idx < 0 or idx >= len(pages):
                    raise ApiError(400, f"Page {idx+1} does not exist — that PDF has "
                                        f"{len(pages)} page(s).")
                chosen.append(pages[idx])
            pages = chosen
        id_map = {}
        def copy_obj(num):
            if num in id_map: return id_map[num]
            if num not in objs:
                raise ApiError(400, "That PDF is missing a piece, so it cannot be "
                                    "merged or split here.")
            new_objects.append(b"")  # reserve id first (circular refs)
            new_id = len(new_objects)
            id_map[num] = new_id
            body = objs[num]
            d, rest = _obj_dict_part(body), body[len(_obj_dict_part(body)):]
            def repl(m):
                return f"{copy_obj(int(m.group(1)))} 0 R".encode()
            d2 = re.sub(rb"(\d+)\s+\d+\s+R", repl, d)
            new_objects[new_id - 1] = d2 + rest
            return new_id
        for pnum in pages:
            body = objs[pnum]
            d = _obj_dict_part(body)
            # inherit Resources / MediaBox / Rotate from the parent if absent
            parent_m = re.search(rb"/Parent\s+(\d+)\s+\d+\s+R", d)
            extra = b""
            if parent_m and int(parent_m.group(1)) in objs:
                pd = _obj_dict_part(objs[int(parent_m.group(1))])
                for key in (b"Resources", b"MediaBox", b"Rotate"):
                    if not _extract_entry(d, key):
                        val = _extract_entry(pd, key)
                        if val: extra += b" /" + key + b" " + val
            if extra:
                # inject before the closing >> of the page dict
                close = d.rfind(b">>")
                if close >= 0:
                    objs = dict(objs)
                    objs[pnum] = d[:close] + extra + b" " + d[close:] + body[len(d):]
            new_id = copy_obj(pnum)
            # point /Parent at our new Pages object
            body2 = new_objects[new_id - 1]
            body2 = re.sub(rb"/Parent\s+\d+\s+\d+\s+R", b"/Parent 2 0 R", body2, count=1)
            if b"/Parent" not in _obj_dict_part(body2):
                close = body2.rfind(b">>", 0, len(_obj_dict_part(body2)))
                if close >= 0:
                    body2 = body2[:close] + b" /Parent 2 0 R " + body2[close:]
            deg = rotation_for(len(page_new_ids))
            if deg:
                dpart = _obj_dict_part(body2)
                rest = body2[len(dpart):]
                if re.search(rb"/Rotate\s+-?\d+", dpart):
                    dpart = re.sub(rb"/Rotate\s+-?\d+",
                                   f"/Rotate {deg}".encode(), dpart, count=1)
                else:
                    close = dpart.rfind(b">>")
                    if close >= 0:
                        dpart = dpart[:close] + f" /Rotate {deg} ".encode() + dpart[close:]
                body2 = dpart + rest
            new_objects[new_id - 1] = body2
            page_new_ids.append(new_id)
    if not page_new_ids:
        raise ApiError(400, "Choose at least one page first.")
    kids = " ".join(f"{i} 0 R" for i in page_new_ids)
    new_objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    new_objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_new_ids)} >>".encode()
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(new_objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(new_objects)+1}\n".encode() + b"0000000000 65535 f \n"
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (f"trailer\n<< /Size {len(new_objects)+1} /Root 1 0 R >>\n"
            f"startxref\n{xref}\n%%EOF\n").encode()
    return bytes(out)

def pdf_page_count(raw):
    # Fast count first: /Type /Page objects (not /Pages). The full object
    # parse is only a fallback for small files — it crawls on huge PDFs and
    # was one reason bulk import appeared stuck.
    n = len(re.findall(rb"/Type\s*/Page(?![a-zA-Z])", raw))
    if n: return n
    if len(raw) > 20 * 1024 * 1024: return 0
    try: return len(_pdf_pages(raw)[1])
    except Exception: return 0

def _pdf_stream_bytes(body):
    i = body.find(b"stream")
    if i < 0: return b""
    start = i + len(b"stream")
    if body[start:start+2] == b"\r\n": start += 2
    elif body[start:start+1] in (b"\n", b"\r"): start += 1
    m = re.search(rb"/Length\s+(\d+)", body[:i])
    if m:
        return body[start:start + int(m.group(1))]
    end = body.rfind(b"endstream")
    return body[start:end].strip(b"\r\n") if end > start else b""

def pdf_blank_pages(raw):
    """0-based indexes of pages that look blank: tiny/empty content stream,
    no text-showing operator, and no XObject (image) on the page."""
    objs, pages = _pdf_pages(raw)
    blank = []
    for idx, pnum in enumerate(pages):
        body = objs[pnum]
        d = _obj_dict_part(body)
        if b"/XObject" in d:
            continue
        content = b""
        cm = re.search(rb"/Contents\s+(\d+)\s+\d+\s+R", d)
        arr = re.search(rb"/Contents\s*\[([^\]]*)\]", d)
        refs = []
        if arr: refs = [int(x) for x in re.findall(rb"(\d+)\s+\d+\s+R", arr.group(1))]
        elif cm: refs = [int(cm.group(1))]
        for ref in refs:
            if ref in objs:
                content += _pdf_stream_bytes(objs[ref])
        stripped = re.sub(rb"\s+", b"", content)
        has_text = bool(re.search(rb"\b(Tj|TJ|Do|sh)\b", content))
        if not has_text and len(stripped) < 50:
            blank.append(idx)
    return blank

# ------------------------------------------------------------ pack export

# ---------- dictionary: offline glossary + online lookup + local cache ----------
_GLOSSARY = None
def glossary():
    global _GLOSSARY
    if _GLOSSARY is None:
        try:
            gz = os.path.join(ROOT, "server", "glossary.json.gz")
            if os.path.exists(gz):
                with gzip.open(gz, "rt", encoding="utf-8") as f: _GLOSSARY = json.load(f)
            else:
                with open(os.path.join(ROOT, "server", "glossary.json"), encoding="utf-8") as f:
                    _GLOSSARY = json.load(f)
        except Exception:
            _GLOSSARY = {}
    return _GLOSSARY
def _fetch_json(url, timeout=6):
    req = urllib.request.Request(url, headers={"User-Agent": "AfghanReader/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "ignore"))
def _translate_online(text, target):
    # Free no-key endpoints; whichever answers first wins.
    try:
        d = _fetch_json("https://api.mymemory.translated.net/get?q=" +
                        urlquote(text) + f"&langpair=en%7C{target}")
        t = (d.get("responseData") or {}).get("translatedText") or ""
        if t and "MYMEMORY WARNING" not in t and "INVALID" not in t.upper():
            return t.strip()
    except Exception:
        pass
    try:
        d = _fetch_json("https://translate.googleapis.com/translate_a/single?client=gtx"
                        f"&sl=en&tl={target}&dt=t&q=" + urlquote(text))
        t = "".join(seg[0] for seg in d[0] if seg and seg[0])
        if t: return t.strip()
    except Exception:
        pass
    return ""
# ---------- word-form morphology: every form translates ----------
# forms.json: generated derived forms for every glossary word
#   form -> [base, label]  (went->[go,past], children->[child,plural]...)
# Suffix-stripping below covers noun/adj family forms (-tion/-ness/-ful...).
_FORMS = None
def word_forms():
    global _FORMS
    if _FORMS is None:
        try:
            gz = os.path.join(ROOT, "server", "forms.json.gz")
            if os.path.exists(gz):
                with gzip.open(gz, "rt", encoding="utf-8") as f: _FORMS = json.load(f)
            else:
                with open(os.path.join(ROOT, "server", "forms.json"), encoding="utf-8") as f:
                    _FORMS = json.load(f)
        except Exception:
            _FORMS = {}
    return _FORMS
_MORPH_TABLES = {"labels": {"past": ["past form", "تېر وخت", "ماضی"], "participle": ["past participle form", "بشپړ بڼه", "مکمل صورت"], "ing": ["-ing form", "روان بڼه", "جاری صورت"], "s": ["-s form (present / plural)", "حال یا جمع بڼه", "حال یا جمع کی صورت"], "plural": ["plural form", "جمع", "جمع"], "comparative": ["comparative form (more)", "پرتلیزه بڼه، ترې زیات", "تقابلی صورت، زیادہ"], "superlative": ["superlative form (most)", "تر ټولو لوړه بڼه", "سب سے اعلیٰ صورت"], "adverb": ["adverb form", "قید بڼه", "متعلق فعل کی صورت"], "noun": ["noun form", "نوم بڼه", "اسم کی صورت"], "adjective": ["adjective form", "صفت بڼه", "صفت کی صورت"], "verb": ["verb form", "فعل بڼه", "فعل کی صورت"], "agent": ["person form (-er)", "کوونکی کس", "کرنے والا شخص"], "family": ["word-family form", "د کلمې کورنۍ بڼه", "لفظ کے خاندان کی صورت"], "contraction": ["short form", "لنډه بڼه", "مختصر صورت"], "possessive": ["possessive form (belonging)", "ملکیت بڼه", "ملکیت کی صورت"], "prefix": ["prefixed form", "مختاړی لرونکې بڼه", "سابقے والی صورت"]}, "form_psur": {"went": ["لاړ، ولاړ", "گیا"], "gone": ["تللی، لاړ", "گیا ہوا"], "children": ["ماشومان", "بچے"], "men": ["سړي، نارینه", "مرد"], "women": ["ښځې", "عورتیں"], "people": ["خلک", "لوگ"], "feet": ["پښې", "پاؤں"], "teeth": ["غاښونه", "دانت"], "geese": ["هېلۍ ګانې، قازان", "بطخیں، ہنس"], "mice": ["موږکان", "چوہے"], "better": ["ښه، ترې ښه", "بہتر، زیادہ اچھا"], "best": ["تر ټولو ښه", "سب سے اچھا، بہترین"], "worse": ["بدتر، ترې بد", "بدتر، زیادہ برا"], "worst": ["تر ټولو بد", "سب سے برا"], "was": ["و، وه", "تھا، تھی"], "were": ["وو، وې", "تھے، تھیں"], "been": ["و، شوی و", "رہا، ہوا تھا"], "being": ["اوسېدونکی، موجود", "ہوتے ہوئے"], "had": ["درلود، لرل یې", "رکھتا تھا، پاس تھا"], "did": ["وکړ، کړی و", "کیا، کیا تھا"], "done": ["شوی، بشپړ", "کیا ہوا، مکمل"], "saw": ["ولید، لیدلی و", "دیکھا"], "seen": ["لیدل شوی", "دیکھا ہوا"], "took": ["واخیست", "لیا"], "taken": ["اخیستل شوی", "لیا ہوا"], "gave": ["ورکړ", "دیا"], "given": ["ورکړل شوی", "دیا ہوا"], "came": ["راغی", "آیا"], "ran": ["منډه یې ووهله", "دوڑا"], "ate": ["وخوړ", "کھایا"], "wrote": ["ولیکل", "لکھا"], "written": ["لیکلی، لیکل شوی", "لکھا ہوا"], "spoke": ["وویل، خبرې یې وکړې", "بولا"], "spoken": ["ویل شوی", "بولا ہوا"], "thought": ["فکر یې وکړ، ګومان یې وکړ", "سوچا"], "bought": ["واخیست، پېرود یې وکړ", "خریدا"], "brought": ["راوړ", "لایا"], "taught": ["درس یې ورکړ، وښودل", "پڑھایا، سکھایا"], "found": ["وموند", "پایا، ملا"], "left": ["پرېښود، لاړ", "چھوڑا، گیا"], "felt": ["احساس یې وکړ", "محسوس کیا"], "kept": ["وساتل", "رکھا"], "slept": ["ویده شو", "سویا"], "met": ["ولیدل، سره مخ شو", "ملا"], "paid": ["ورکړ، پیسې یې ورکړې", "ادا کیا"], "said": ["وویل", "کہا"], "told": ["وویل، خبر یې ورکړ", "بتایا"], "became": ["شو، وګرځېد", "بن گیا، ہوا"], "began": ["پیل یې وکړ", "شروع کیا"], "drank": ["وڅښل", "پیا"], "sang": ["سندره یې وویله", "گایا"], "sat": ["کېناست", "بیٹھا"], "stood": ["ودرېد", "کھڑا ہوا"], "won": ["وګټل", "جیتا"], "lost": ["بایلل، ورک شو", "ہارا، کھو گیا"], "made": ["جوړ کړ، وکړ", "بنایا، کیا"], "heard": ["واورېدل", "سنا"], "knew": ["پوهېده، پېژندل یې", "جانتا تھا"], "grew": ["وده یې وکړه، لوی شو", "بڑھا"], "fell": ["ولوېد", "گرا"], "broke": ["مات کړ، مات شو", "توڑا، ٹوٹا"], "chose": ["وټاکل", "چنا"], "drove": ["موټر یې چلاوه", "چلایا"], "forgot": ["هېر کړ", "بھول گیا"], "understood": ["پوه شو", "سمجھ گیا"], "more": ["نور، زیات", "مزید، زیادہ"], "most": ["تر ټولو زیات، ډېر", "سب سے زیادہ، بیشتر"], "less": ["لږ، کم", "کم"], "least": ["تر ټولو لږ", "سب سے کم"]}, "special": {"decision": "decide", "truth": "true", "marriage": "marry", "student": "study", "responsible": "respond", "visible": "see", "admission": "admit", "permission": "permit", "explanation": "explain", "pronunciation": "pronounce", "comparison": "compare", "preparation": "prepare", "invitation": "invite", "imagination": "imagine", "historical": "history", "length": "long", "strength": "strong", "width": "wide", "depth": "deep", "strengthen": "strong", "simplify": "simple", "classification": "classify", "description": "describe", "destruction": "destroy", "introduction": "introduce", "production": "produce", "reduction": "reduce", "conclusion": "conclude", "inclusion": "include", "expansion": "expand", "extension": "extend", "tension": "tense", "division": "divide", "provision": "provide", "solution": "solve", "resolution": "resolve", "revolution": "revolve", "competition": "compete", "repetition": "repeat", "recognition": "recognize", "definition": "define", "construction": "construct", "instruction": "instruct", "connection": "connect", "collection": "collect", "protection": "protect", "selection": "select", "direction": "direct", "correction": "correct", "election": "elect", "injection": "inject", "inspection": "inspect", "objection": "object", "reflection": "reflect", "satisfaction": "satisfy", "attraction": "attract", "distraction": "distract", "extraction": "extract", "subtraction": "subtract", "addition": "add", "edition": "edit", "composition": "compose", "opposition": "oppose", "supposition": "suppose", "exposition": "expose", "deposition": "depose", "disposition": "dispose", "proposition": "propose", "transposition": "transpose", "knowledge": "know", "acknowledgement": "acknowledge", "judgement": "judge", "argument": "argue", "agreement": "agree", "movement": "move", "improvement": "improve", "achievement": "achieve", "announcement": "announce", "arrangement": "arrange", "appointment": "appoint", "assignment": "assign", "assistance": "assist", "existence": "exist", "insistence": "insist", "persistence": "persist", "resistance": "resist", "appearance": "appear", "disappearance": "disappear", "performance": "perform", "importance": "important", "difference": "different", "preference": "prefer", "reference": "refer", "conference": "confer", "inference": "infer", "interference": "interfere", "occurrence": "occur", "absence": "absent", "presence": "present", "silence": "silent", "violence": "violent", "confidence": "confident", "evidence": "evident", "residence": "resident", "president": "preside", "servant": "serve", "assistant": "assist", "active": "act", "creative": "create", "expensive": "expense", "effective": "effect", "attractive": "attract", "protective": "protect", "productive": "produce", "sensitive": "sense", "negative": "negate", "representative": "represent", "imaginative": "imagine", "informative": "inform", "educative": "educate", "national": "nation", "natural": "nature", "personal": "person", "original": "origin", "political": "politics", "believable": "believe", "changeable": "change", "desirable": "desire", "enjoyable": "enjoy", "lovable": "love", "memorable": "memory", "observable": "observe", "preferable": "prefer", "readable": "read", "recognizable": "recognize", "reliable": "rely", "remarkable": "remark", "removable": "remove", "respectable": "respect", "tolerable": "tolerate", "usable": "use", "washable": "wash", "wearable": "wear", "writable": "write", "healthy": "health", "wealthy": "wealth", "noisy": "noise", "sunny": "sun", "rainy": "rain", "cloudy": "cloud", "windy": "wind", "snowy": "snow", "dirty": "dirt", "hungry": "hunger", "angry": "anger", "thirsty": "thirst", "sleepy": "sleep", "easy": "ease", "heavy": "heaviness", "lucky": "luck", "funny": "fun", "growth": "grow", "health": "heal", "warmth": "warm", "youth": "young", "death": "die", "breath": "breathe", "bath": "bathe", "cloth": "clothe", "failure": "fail", "pleasure": "please", "measure": "measurable", "treasure": "treasury", "pressure": "press", "exposure": "expose", "closure": "close", "creature": "create", "structure": "construct", "adventure": "advent", "departure": "depart", "mixture": "mix", "signature": "sign", "furniture": "furnish", "architecture": "architect", "agriculture": "agricultural", "manufacture": "manufacturing"}, "contractions": {"don't": "do", "doesn't": "does", "didn't": "did", "can't": "can", "couldn't": "could", "won't": "will", "wouldn't": "would", "shouldn't": "should", "isn't": "is", "aren't": "are", "wasn't": "was", "weren't": "were", "haven't": "have", "hasn't": "has", "hadn't": "had", "mustn't": "must", "needn't": "need", "daren't": "dare", "i'm": "i", "you're": "you", "he's": "he", "she's": "she", "it's": "it", "we're": "we", "they're": "they", "i've": "i", "you've": "you", "we've": "we", "they've": "they", "i'll": "i", "you'll": "you", "he'll": "he", "she'll": "she", "we'll": "we", "they'll": "they", "i'd": "i", "you'd": "you", "he'd": "he", "she'd": "she", "we'd": "we", "they'd": "they", "let's": "let", "that's": "that", "there's": "there", "here's": "here", "what's": "what", "who's": "who", "where's": "where", "when's": "when", "why's": "why", "how's": "how", "ain't": "be", "shan't": "shall", "o'clock": "clock"}, "func": ["the", "a", "an", "of", "to", "in", "on", "at", "for", "with", "by", "from", "as", "and", "but", "or", "if", "when", "than", "then", "there", "here", "what", "which", "who", "how", "why", "where", "all", "any", "some", "no", "not", "very", "too", "also", "just", "can", "will", "may", "might", "must", "shall", "should", "would", "could", "ought", "is", "are", "was", "were", "am", "be", "been", "being", "have", "has", "had", "do", "does", "did", "i", "you", "he", "she", "it", "we", "they", "my", "your", "his", "her", "its", "our", "their", "this", "that", "these", "those", "me", "him", "us", "them", "mine", "yours", "hers", "ours", "theirs"]}
def _undouble(s):
    return s[:-1] if len(s) > 2 and s[-1] == s[-2] and s[-1] not in "aeiou" else s
def _morph_candidates(word):
    """Ordered (base_candidate, label) guesses for a tapped form."""
    w = word; out = []; seen = set()
    def add(cand, label):
        if cand and cand != w and len(cand) >= 2 and cand.isalpha() and cand not in seen:
            seen.add(cand); out.append((cand, label))
    t = _MORPH_TABLES
    if w in t["contractions"]: add(t["contractions"][w], "contraction")
    if w in t["special"]: add(t["special"][w], "family")
    if w.endswith("'s"): add(w[:-2], "possessive")
    if w.endswith("s'"): add(w[:-2], "possessive")
    # -ies/-ied/-ier/-iest/-ily/-iness -> y
    for suf, lab in (("iness","noun"),("iest","superlative"),("ier","comparative"),
                     ("ily","adverb"),("ies","s"),("ied","past")):
        if w.endswith(suf) and len(w) > len(suf) + 1:
            add(w[:-len(suf)] + "y", lab)
    if w.endswith("ves") and len(w) > 4:
        add(w[:-3] + "fe", "plural"); add(w[:-3] + "f", "plural")
    if re.search(r"(oes|ches|shes|sses|xes|zes)$", w): add(w[:-2], "s")
    if w.endswith("ying") and len(w) > 5: add(w[:-4] + "ie", "ing")
    if w.endswith("cking"): add(w[:-5] + "c", "ing")
    if w.endswith("ing") and len(w) > 4:
        s = w[:-3]; add(s, "ing"); add(s + "e", "ing"); add(_undouble(s), "ing")
    if w.endswith("ed") and len(w) > 3:
        s = w[:-2]; add(s, "past"); add(w[:-1], "past"); add(_undouble(s), "past")
    if w.endswith("est") and len(w) > 4:
        s = w[:-3]; add(s, "superlative"); add(s + "e", "superlative"); add(_undouble(s), "superlative")
    if w.endswith("er") and len(w) > 3:
        s = w[:-2]; add(s, "family"); add(s + "e", "family"); add(_undouble(s), "comparative")
    if w.endswith("or") and len(w) > 3:
        add(w[:-2], "agent"); add(w[:-2] + "e", "agent")
    if w.endswith("ly") and len(w) > 3:
        if w.endswith("ally"): add(w[:-4], "adverb"); add(w[:-2], "adverb")
        elif w.endswith("bly"): add(w[:-3] + "ble", "adverb")
        add(w[:-2], "adverb"); add(w[:-1] + "e", "adverb")
    if w.endswith("ness") and len(w) > 6: add(w[:-4], "noun")
    if w.endswith("ivity"): add(w[:-5] + "ive", "noun")
    if w.endswith("ility"): add(w[:-5] + "le", "noun")
    if w.endswith("osity"): add(w[:-5] + "ous", "noun")
    if w.endswith("ity") and len(w) > 4: add(w[:-3], "noun"); add(w[:-3] + "e", "noun")
    if w.endswith("ssion"): add(w[:-5] + "ss", "noun"); add(w[:-5] + "mit", "noun")
    if w.endswith("sion") and len(w) > 5:
        add(w[:-4] + "de", "noun"); add(w[:-4] + "d", "noun"); add(w[:-4] + "se", "noun")
    if w.endswith("tion") and len(w) > 5:
        add(w[:-4] + "t", "noun"); add(w[:-3], "noun"); add(w[:-3] + "e", "noun")
    if w.endswith("ation") and len(w) > 6:
        add(w[:-5], "noun"); add(w[:-5] + "e", "noun")
    if w.endswith("ion") and len(w) > 4:
        add(w[:-3], "noun"); add(w[:-3] + "e", "noun")
    if w.endswith("ment") and len(w) > 6: add(w[:-4], "noun")
    if w.endswith("ful") and len(w) > 5: add(w[:-3], "adjective")
    if w.endswith("less") and len(w) > 6: add(w[:-4], "adjective")
    if w.endswith(("able", "ible")) and len(w) > 6:
        s = w[:-4]; add(s, "adjective"); add(s + "e", "adjective"); add(_undouble(s), "adjective")
    if w.endswith("ive") and len(w) > 5:
        add(w[:-3], "adjective"); add(w[:-3] + "e", "adjective")
    if w.endswith("ous") and len(w) > 5:
        add(w[:-3], "adjective"); add(w[:-3] + "e", "adjective")
    if w.endswith("ical") and len(w) > 6: add(w[:-2], "adjective")
    if w.endswith("al") and len(w) > 4:
        add(w[:-2], "adjective"); add(w[:-2] + "e", "adjective")
    if w.endswith("ics") and len(w) > 5: add(w[:-1], "noun")
    if w.endswith("ic") and len(w) > 4: add(w[:-2], "adjective"); add(w[:-2] + "e", "adjective")
    if w.endswith("ish") and len(w) > 5: add(w[:-3], "adjective")
    if w.endswith("like") and len(w) > 6: add(w[:-4], "adjective")
    if w.endswith("wards"): add(w[:-5], "adverb")
    if w.endswith("ward") and len(w) > 6: add(w[:-4], "adverb")
    if w.endswith("wise") and len(w) > 6: add(w[:-4], "adverb")
    for suf, lab in (("hood","noun"),("ship","noun"),("dom","noun"),("ism","noun"),
                     ("ist","agent"),("ance","noun"),("ence","noun")):
        if w.endswith(suf) and len(w) > len(suf) + 2:
            add(w[:-len(suf)], lab)
            if suf == "ance": add(w[:-4] + "ant", lab)
            if suf == "ence": add(w[:-4] + "ent", lab)
    if w.endswith(("ant", "ent")) and len(w) > 5: add(w[:-3], "family")
    if w.endswith("age") and len(w) > 5: add(w[:-3], "noun"); add(w[:-3] + "e", "noun")
    if w.endswith("ure") and len(w) > 5: add(w[:-3], "noun"); add(w[:-3] + "e", "noun")
    if w.endswith("th") and len(w) > 4: add(w[:-2], "noun"); add(w[:-2] + "e", "noun")
    if w.endswith("ify") and len(w) > 5: add(w[:-3], "verb"); add(w[:-3] + "e", "verb")
    if w.endswith(("ize", "ise")) and len(w) > 5: add(w[:-3], "verb")
    if w.endswith("en") and len(w) > 4: add(w[:-2], "verb"); add(w[:-1], "verb")
    if w.endswith("y") and len(w) > 3:
        add(w[:-1], "adjective"); add(w[:-1] + "e", "adjective"); add(_undouble(w[:-1]), "adjective")
    if w.endswith("es") and len(w) > 3: add(w[:-2], "s"); add(w[:-1], "s")
    if w.endswith("s") and not w.endswith(("ss", "us", "is")) and len(w) > 3:
        add(w[:-1], "s")
    for pre in ("un", "re", "dis", "mis", "pre", "non", "anti", "over", "under",
                "out", "sub", "super", "inter", "trans", "de", "co"):
        if w.startswith(pre) and len(w) > len(pre) + 3 and w not in (
                "understand", "overcome", "outstanding", "research", "remember",
                "receive", "recent", "result", "return", "report", "reason",
                "respect", "response", "resource", "reduce", "require", "remain",
                "design", "detail", "decide", "describe", "develop", "discover",
                "discuss", "disease", "distance", "disturb", "prepare", "present",
                "prevent", "provide", "produce", "protect", "promise", "propose",
                "universe", "university", "unique", "united", "unit", "union",
                "unless", "until", "upon", "coast", "code", "cold", "collect",
                "college", "color", "colour", "come", "common", "company",
                "compare", "complete", "computer", "concern", "condition",
                "consider", "contain", "continue", "control", "correct", "cost",
                "country", "course", "cover", "create", "culture", "custom"):
            add(w[len(pre):], "prefix")
    return out
def _form_entry(word, base, label, exact=None):
    g = glossary(); be = g.get(base) or {}
    lab = _MORPH_TABLES["labels"].get(label, [label + " form", label, label])
    psur = _MORPH_TABLES["form_psur"].get(word)
    if exact:
        en = exact.get("en", ""); ps = exact.get("ps", ""); ur = exact.get("ur", "")
        example = exact.get("ex", "") or be.get("ex", "")
        phonetic = exact.get("phonetic", "")
    else:
        en = f"{lab[0]} of {base} — {be.get('en','')}".strip(" —")
        ps = f"({lab[1]} · {base}) {be.get('ps','')}".strip()
        ur = f"({lab[2]} · {base}) {be.get('ur','')}".strip()
        example = be.get("ex", ""); phonetic = be.get("phonetic", "")
    if example.lower().startswith("please " + word.lower()):
        example = be.get("ex", "")
        if example.lower().startswith("please " + base.lower()):
            example = ""
    if psur:
        ps, ur = psur[0], psur[1]
    return {"word": word, "base": base, "form": label,
            "form_label": f"{word} → {base} · {lab[0]}",
            "en": en, "ps": ps, "ur": ur, "phonetic": phonetic,
            "example": example, "source": "glossary"}

_PREFIX_MEANINGS = {"un":("not / opposite","نه / برعکس","نہیں / الٹ"),"re":("again","بیا","دوبارہ"),
 "pre":("before","مخکې","پہلے"),"mis":("wrongly","غلط","غلطی سے"),"dis":("not / opposite","نه / برعکس","نہیں / الٹ"),
 "over":("too much / above","ډېر / پورته","زیادہ / اوپر"),"under":("too little / below","کم / لاندې","کم / نیچے"),
 "anti":("against","خلاف","خلاف"),"non":("not","نه","نہیں"),"inter":("between","ترمنځ","درمیان"),
 "trans":("across","په اوږدو کې","پار"),"sub":("under","لاندې","نیچے"),"super":("above / more","پورته / زیات","اوپر / زیادہ"),
 "out":("more / beyond","زیات / هاخوا","زیادہ / آگے"),"co":("together","یوځای","ساتھ"),"de":("remove / down","لرې کول / ښکته","ہٹانا / نیچے"),
 "pro":("for / in favour","لپاره / ملاتړ","کے لیے / حمایت"),"auto":("self","خپله","خود"),
 "micro":("very small","ډېر کوچنی","بہت چھوٹا"),"macro":("large","لوی","بڑا"),"multi":("many","ډېر","کئی"),
 "semi":("half","نیم","آدھا"),"bi":("two","دوه","دو"),"tri":("three","درې","تین"),"mono":("one","یو","ایک"),
 "poly":("many","ډېر","کئی"),"tele":("far","لرې","دور"),"photo":("light","رڼا","روشنی"),"bio":("life","ژوند","زندگی"),
 "geo":("earth","ځمکه","زمین"),"hydro":("water","اوبه","پانی"),"thermo":("heat","تودوخه","گرمی"),
 "chrono":("time","وخت","وقت"),"psych":("mind","ذهن","ذہن"),"phil":("love","مینه","محبت")}
_SUFFIX_MEANINGS = {"ology":("study of","مطالعه","مطالعہ"),"phobia":("fear of","وېره","خوف"),
 "cide":("killing","وژنه","قتل"),"vore":("eating","خوړل","کھانا"),"graph":("writing / drawing","لیکل","لکھنا"),
 "scope":("seeing instrument","لیدلو آله","دیکھنے کا آلہ"),"phone":("sound","غږ","آواز"),
 "itis":("inflammation","پړسوب","سوجن"),"ectomy":("removal by surgery","عملیات لرې کول","آپریشن سے نکالنا"),
 "able":("can be done","کېدای شي","ہو سکتا ہے"),"less":("without","پرته","بغیر"),"ful":("full of","ډک","بھرا ہوا")}
def _spelling_variants(w):
    out=[]
    def add(x):
        if x and x!=w and x not in out: out.append(x)
    if w.endswith("our"): add(w[:-3]+"or")
    if w.endswith("or"): add(w[:-2]+"our")
    if w.endswith("re"): add(w[:-2]+"er")
    if w.endswith("er"): add(w[:-2]+"re")
    if w.endswith("ise"): add(w[:-3]+"ize")
    if w.endswith("ize"): add(w[:-3]+"ise")
    if w.endswith("yse"): add(w[:-3]+"yze")
    if w.endswith("yze"): add(w[:-3]+"yse")
    if w.endswith("ogue"): add(w[:-4]+"og")
    if w.endswith("og"): add(w[:-2]+"ogue")
    if "ae" in w: add(w.replace("ae","e"))
    if "oe" in w: add(w.replace("oe","e"))
    if "ll" in w: add(w.replace("ll","l"))
    if w.endswith("l") and not w.endswith("ll"): add(w+"l")
    if w.endswith("amme"): add(w[:-4]+"am")
    if w.endswith("ette"): add(w[:-4]+"et")
    return out
def _fallback_entry(word):
    """Offline last resort: spelling variants, hyphen/compound split,
    prefix/suffix meaning + known root. Never needs internet."""
    g=glossary(); forms=word_forms()
    def known(x):
        if x in g: return (x,g[x])
        if x in forms and forms[x][0] in g: return (forms[x][0],g[forms[x][0]])
        for cand,_lab in _morph_candidates(x):
            if cand in g: return (cand,g[cand])
        return None
    for v in _spelling_variants(word):
        k=known(v)
        if k: return _form_entry(word,k[0],"family")
    if "-" in word:
        parts=[p for p in word.split("-") if p]
        ks=[known(p) for p in parts]
        if parts and all(ks):
            return {"word":word,"base":" + ".join(parts),"form":"compound",
              "form_label":f"{word} = {' + '.join(parts)}",
              "en":"; ".join(f"{p}: {k[1].get('en','')}" for p,k in zip(parts,ks)),
              "ps":" + ".join(k[1].get("ps","") for k in ks),
              "ur":" + ".join(k[1].get("ur","") for k in ks),
              "phonetic":"","example":"","source":"glossary"}
        k=known(word.replace("-",""))
        if k: return _form_entry(word,k[0],"family")
    # compound split: bookstore, sunlight, wellbeing...
    if len(word)>=6 and word.isalpha():
        best=None
        for i in range(3,len(word)-2):
            a,b=word[:i],word[i:]
            ka,kb=known(a),known(b)
            if ka and kb and (best is None or min(len(a),len(b))>best[0]):
                best=(min(len(a),len(b)),a,b,ka,kb)
        if best:
            _,a,b,ka,kb=best
            return {"word":word,"base":f"{a} + {b}","form":"compound",
              "form_label":f"{word} = {a} + {b}",
              "en":f"{a}: {ka[1].get('en','')}; {b}: {kb[1].get('en','')}",
              "ps":f"{ka[1].get('ps','')} + {kb[1].get('ps','')}",
              "ur":f"{ka[1].get('ur','')} + {kb[1].get('ur','')}",
              "phonetic":"","example":"","source":"glossary"}
    for pre,(en,ps,ur) in sorted(_PREFIX_MEANINGS.items(),key=lambda x:-len(x[0])):
        if word.startswith(pre) and len(word)>len(pre)+2:
            k=known(word[len(pre):])
            if k:
                return {"word":word,"base":f"{pre}- + {word[len(pre):]}","form":"prefix",
                  "form_label":f"{word} = {pre}- ({en}) + {word[len(pre):]}",
                  "en":f"{pre}- means {en}; {word[len(pre):]}: {k[1].get('en','')}",
                  "ps":f"{ps} + {k[1].get('ps','')}","ur":f"{ur} + {k[1].get('ur','')}",
                  "phonetic":"","example":k[1].get("ex",""),"source":"glossary"}
    for suf,(en,ps,ur) in _SUFFIX_MEANINGS.items():
        if word.endswith(suf) and len(word)>len(suf)+2:
            k=known(word[:-len(suf)]) or known(word[:-len(suf)]+"e")
            if k:
                return {"word":word,"base":f"{word[:-len(suf)]} + -{suf}","form":"family",
                  "form_label":f"{word} = {word[:-len(suf)]} + -{suf} ({en})",
                  "en":f"-{suf} means {en}; {k[0]}: {k[1].get('en','')}",
                  "ps":f"{k[1].get('ps','')} + {ps}","ur":f"{k[1].get('ur','')} + {ur}",
                  "phonetic":"","example":"","source":"glossary"}
    return None
def _offline_entry(word):
    """Exact form first, then generated forms, then family morphology."""
    g = glossary(); forms = word_forms()
    if " " in word:
        e = g.get(word)
        if e:
            return {"word": word, "en": e.get("en",""), "ps": e.get("ps",""),
                    "ur": e.get("ur",""), "phonetic": e.get("phonetic",""),
                    "example": e.get("ex",""), "source": "glossary"}
        return None
    exact = g.get(word)
    if word in forms:
        base, label = forms[word]
        if base in g:
            return _form_entry(word, base, label, exact)
    if exact:
        if word not in _MORPH_TABLES["func"]:
            for cand, label in _morph_candidates(word):
                if cand in g:
                    return _form_entry(word, cand, label, exact)
        return {"word": word, "en": exact.get("en",""), "ps": exact.get("ps",""),
                "ur": exact.get("ur",""), "phonetic": exact.get("phonetic",""),
                "example": exact.get("ex",""), "source": "glossary"}
    for cand, label in _morph_candidates(word):
        if cand in g:
            return _form_entry(word, cand, label)
        if cand in forms and forms[cand][0] in g:
            return _form_entry(word, forms[cand][0], label)
    # reverse family: base tapped, only derived form in glossary
    for suf in ("tion", "sion", "ment", "ness", "ity", "er", "ing", "ed", "ly",
                "ful", "less", "able", "ive", "ous", "al", "y", "s"):
        for cand in (word + suf, (word[:-1] + suf) if word.endswith("e") else None):
            if cand and cand in g:
                return _form_entry(word, cand, "family")
    return _fallback_entry(word)
# ---------- reverse dictionary: Pashto/Urdu -> English (offline) ----------
# Built lazily on the first Pashto/Urdu tap, from the same offline glossary:
# every ps/ur field is indexed whole, by segment (split on ،,;/ etc.) and by
# token (lower priority), so tapping کتاب/اوبه/پانی finds book/water without
# any internet. Verb glosses like مینه کول / محبت کرنا also index their noun
# part (مینه / محبت). Ranking prefers exact matches over tokens, curated
# core vocabulary over auto-generated/proper-name junk entries, the tapped
# language's field, then the shorter English key.
_ARABIC_RE = re.compile(r"[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
_PRESENTATION_RE = re.compile(r"[\ufb50-\ufdff\ufe70-\ufeff]")
_REVERSE_INDEX = None
_REVERSE_LOCK = threading.Lock()
# One translate table: drop harakat, tatweel and ZWNJ/ZWJ; unify the Arabic
# ي/ك/ه spellings with the Pashto/Urdu ی/ک/ہ used in the glossary.
_REVERSE_TRANSLATE = {c: None for c in
    list(range(0x064b, 0x0660)) + list(range(0x06d6, 0x06ee)) +
    [0x0640, 0x0670, 0x200c, 0x200d]}
_REVERSE_TRANSLATE.update({0x064a: 0x06cc, 0x0643: 0x06a9, 0x0647: 0x06c1,
    0x0629: 0x06c1, 0x0649: 0x06cc, 0x0622: 0x0627, 0x0623: 0x0627,
    0x0625: 0x0627, 0x0624: 0x0648, 0x0626: 0x06cc})
_REVERSE_PUNCT = ".,،;؛:!?؟«»()[]{}<>\"'“”‘’|•·-–—/\\*_=+@#$%^&~`"
_REVERSE_SEG_SPLIT = re.compile(r"[،,;؛/|•·\n]+")
def _reverse_norm(s):
    s = s or ""
    if _PRESENTATION_RE.search(s):
        s = unicodedata.normalize("NFKC", s)
    s = s.translate(_REVERSE_TRANSLATE)
    s = " ".join(s.split())
    if s and (s[0] in _REVERSE_PUNCT or s[-1] in _REVERSE_PUNCT):
        s = s.strip(_REVERSE_PUNCT + " ")
    return s
# Verb auxiliaries stripped from a gloss segment: مینه کول -> مینه (love),
# محبت کرنا -> محبت (love). Function words are never indexed as tokens
# (د/په/کا/کی inside a longer gloss must not hijack a tap), though they
# still match when a whole gloss/segment is exactly that word.
_REVERSE_AUX = {_reverse_norm(w) for w in
    "کول کېدل شول کړل کوي کرنا کرے کرتا کرتی ہونا ہوتا دینا لینا".split()}
_REVERSE_STOP = {_reverse_norm(w) for w in
    "د په له او دی ده چې نه به هم کې تر پر لپاره سره کا کی کے ہے ہیں اور میں سے کو نے بھی یہ وہ تو یا ایک".split()}
_PASHTO_CHARS = set("ښږړډټڼېځڅګۍ")
_URDU_CHARS = set("ٹڈڑھےہ")
def _reverse_core_tier(key, entry):
    """0 = curated core vocabulary (templated learner examples), 1 = short
    hand-written example, 2 = long real example, 3 = auto-generated /
    proper-name / foreign-word junk entry (amor -> محبت, fauve -> پانی)
    that must not outrank the real word."""
    ex = entry.get("ex", "") or ""
    if ex.startswith(("We learned about ", "Please ", "It was a ",
                      "We need to ", "She did it ", "She spoke ",
                      "We talked about the ", "I learned about the ")) \
            or (ex.startswith("They ") and ex.endswith(" every day.")) \
            or ex.endswith(" was easy to see."):
        return 0
    cap = key[:1].upper() + key[1:]
    if ex in (f"The {key} is important.", f"It is {key}.", f"{cap} is here.") \
            or ex.startswith(("The phrase ", f"{cap} means ")) \
            or f"'{key}' means" in ex or f'"{key}" means' in ex \
            or re.match(re.escape(cap) + r" is .+ in (Hindi|Spanish|French|German|Latin|Italian)\b", ex) \
            or " is a name" in ex or " person's name" in ex \
            or " woman's name" in ex or " man's name" in ex \
            or " is a place mentioned" in ex or len(ex) > 110:
        return 3
    return 1 if len(ex) <= 30 else 2
_REVERSE_JUNK_RE = re.compile(
    r"\(born|\(died|Old Testament|astronomer"
    r"|in (?:Spanish|French|German|Latin|Italian|Portuguese|Hindi)\b"
    r"|\((?:1[0-9]{3}|20[0-9]{2})\)")
def _reverse_junk(key, entry):
    return 1 if (_REVERSE_JUNK_RE.search(entry.get("en", "") or "")
                 or any(ch.isdigit() for ch in key)) else 0
def _reverse_index():
    global _REVERSE_INDEX
    if _REVERSE_INDEX is not None:
        return _REVERSE_INDEX
    with _REVERSE_LOCK:
        if _REVERSE_INDEX is not None:
            return _REVERSE_INDEX
        index = {}
        def add(key, eng, lang_bit, sub):
            # sub: 0 whole field, 1 auxiliary-stripped, 2 segment, 3 token
            if key and not key.isascii():
                index.setdefault(key, []).append((eng, sub * 2 + lang_bit))
        for eng, entry in glossary().items():
            if not isinstance(entry, dict):
                continue
            for lang_bit, lang in ((0, "ps"), (1, "ur")):
                field = entry.get(lang) or ""
                whole = _reverse_norm(field)
                if whole:
                    add(whole, eng, lang_bit, 0)
                segs = _REVERSE_SEG_SPLIT.split(field)
                for seg in segs:
                    seg_n = whole if len(segs) == 1 else _reverse_norm(seg)
                    if not seg_n:
                        continue
                    if seg_n != whole:
                        add(seg_n, eng, lang_bit, 2)
                    toks = [t.strip(_REVERSE_PUNCT) if t[0] in _REVERSE_PUNCT
                            or t[-1] in _REVERSE_PUNCT else t
                            for t in seg_n.split(" ")]
                    toks = [t for t in toks if t]
                    if len(toks) >= 2 and toks[-1] in _REVERSE_AUX:
                        add(" ".join(toks[:-1]), eng, lang_bit, 1)
                    if 2 <= len(toks) <= 6:
                        for t in toks:
                            if len(t) >= 2 and t not in _REVERSE_STOP and t != seg_n:
                                add(t, eng, lang_bit, 3)
        _REVERSE_INDEX = index
        return index
def _reverse_lookup(tapped):
    g = glossary(); index = _reverse_index()
    ps_chars = sum(ch in _PASHTO_CHARS for ch in tapped)
    ur_chars = sum(ch in _URDU_CHARS for ch in tapped)
    # Ambiguous script (کتاب، محبت) prefers the Pashto field: Afghan readers
    # first, unless the matched entry only exists on the Urdu side.
    pref_bit = 1 if ur_chars > ps_chars else 0
    def candidates(query):
        best = {}
        for eng, code in index.get(query, []):
            sub, lang_bit = divmod(code, 2)
            cur = best.get(eng)
            if cur is None or sub < cur[0]:
                best[eng] = [sub, 1 << lang_bit]
            elif sub == cur[0]:
                cur[1] |= 1 << lang_bit
        return best
    query = _reverse_norm(tapped)
    best = candidates(query)
    if not best and " " in query:
        # A selected phrase with no exact entry: fall back to its longest
        # real word (زما کتاب -> کتاب -> book) rather than nothing.
        for tok in sorted(query.split(" "), key=len, reverse=True):
            tok = tok.strip(_REVERSE_PUNCT)
            if len(tok) >= 2 and tok not in _REVERSE_STOP:
                best = candidates(tok)
                if best:
                    break
    if not best:
        label = "Urdu → English" if pref_bit else "Pashto → English"
        return {"word": tapped, "english_word": "", "base": "",
                "en": "Not in offline dictionary yet. Check the spelling, "
                      "or try the word in its basic form.",
                "ps": "دا کلمه لا په افلاین قاموس کې نشته. املا وګورئ، یا کلمه په بنسټیز شکل کې وازمویئ.",
                "ur": "یہ لفظ ابھی آف لائن لغت میں نہیں ہے۔ املا دیکھیں، یا لفظ کو بنیادی شکل میں آزمائیں۔",
                "phonetic": "", "example": "", "form_label": label,
                "source": "offline", "reverse": True}
    if any(sub <= 2 for sub, _mask in best.values()):
        best = {e: v for e, v in best.items() if v[0] <= 2}  # exact > token
    tier_weight = (0, 0.5, 2.5, 3)
    def rank(item):
        eng, (sub, mask) = item
        entry = g.get(eng) or {}
        tier = _reverse_core_tier(eng, entry)
        # Weighted exactness: whole(0) > auxiliary-stripped(1) > segment(2),
        # but a core word's stripped form (مینه کول -> love) still beats a
        # whole-field obscure entry (enamour/adored), and the tapped
        # language's field beats the other language's (کلی village, not bud).
        score = sub + tier_weight[tier] + (0 if mask & (1 << pref_bit) else 1)
        ex = entry.get("ex", "") or ""
        if sub == 0 and not query.endswith(("ل", "نا")) \
                and (ex.startswith(("Please ", "We need to ", "She did it ",
                                    "She spoke "))
                     or (ex.startswith("They ") and ex.endswith(" every day."))):
            # Verb entry with a bare noun gloss (wive -> ښځه). A tapped
            # infinitive (خوړل، کھانا) is a real verb gloss: no penalty.
            score += 1.5
        if " " in eng:
            score += 2    # phrase key (ground out -> ځمکه) below single words
        return (1 if tier == 3 else 0,          # junk entries last
                _reverse_junk(eng, entry),      # proper-name junk last
                score, tier, len(eng), len(eng.split()), eng)
    eng, (sub, mask) = min(best.items(), key=rank)
    entry = g.get(eng) or {}
    if ps_chars > ur_chars:
        lang = "ps"
    elif ur_chars > ps_chars:
        lang = "ur"
    elif mask == 0b10:
        lang = "ur"
    else:
        lang = "ps"
    gloss = entry.get("en", "")
    return {"word": tapped, "english_word": eng, "base": eng,
            "en": f"{eng} — {gloss}" if gloss else eng,
            "ps": entry.get("ps", ""), "ur": entry.get("ur", ""),
            "phonetic": entry.get("phonetic", ""),
            "example": entry.get("ex", ""),
            "form_label": "Pashto → English" if lang == "ps" else "Urdu → English",
            "source": "glossary", "reverse": True}
def dictionary_lookup(c, word):
    # One word by click, or a short phrase by selecting text in the reader.
    _raw = (word or "").strip()
    if _ARABIC_RE.search(_raw):
        # Pashto/Urdu tap: reverse lookup in the offline glossary.
        tapped = re.sub(r"\s+", " ", _raw).strip(_REVERSE_PUNCT + " ").strip()
        if not tapped or len(tapped) > 60 or len(tapped.split()) > 6:
            raise ApiError(400, "Select one Pashto or Urdu word or a short phrase first.")
        return _reverse_lookup(tapped)
    _proper = bool(re.match(r"^[A-Z][a-z]+$", _raw))
    word = re.sub(r"\s+", " ", _raw.lower()).strip("'- ")
    if not word or len(word) > 60 or len(word.split()) > 6:
        raise ApiError(400, "Select one English word or a short phrase first.")
    # Glossary keys keep their original punctuation (e.g. "good idea.");
    # also try the punctuation-free form a reader selection would give.
    if word not in glossary():
        alt = re.sub(r"[^a-z0-9' \-]", "", word).strip("'- ")
        alt = re.sub(r"\s+", " ", alt)
        if alt in glossary():
            word = alt
        elif " " not in word:
            word = alt
    offline = _offline_entry(word)
    if offline:
        return offline  # glossary first: never let old cache/AI hide grammar words
    if _proper:
        return {"word": _raw, "en": "a name (person or place) — names are not translated, read it as it is",
                "ps": "نوم دی (سړی یا ځای) — نومونه نه ژباړل کېږي",
                "ur": "نام ہے (شخص یا جگہ) — ناموں کا ترجمہ نہیں ہوتا",
                "phonetic": "", "example": "", "source": "glossary"}
    row = c.execute("SELECT * FROM dictionary_cache WHERE word=?", (word,)).fetchone()
    if row:
        d = dict(row); d["word"] = word; d["cached"] = True; return d
    # online: English meaning + Pashto + Urdu (only when internet is available)
    en = phonetic = example = ""
    try:
        data = _fetch_json("https://api.dictionaryapi.dev/api/v2/entries/en/" + urlquote(word))
        entry = data[0]
        phonetic = entry.get("phonetic") or ""
        for meaning in entry.get("meanings", []):
            for dfn in meaning.get("definitions", []):
                if dfn.get("definition") and not en: en = dfn["definition"]
                if dfn.get("example") and not example: example = dfn["example"]
            if en and example: break
    except Exception:
        pass
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=2) as ex:
        f_ps = ex.submit(_translate_online, word, "ps")
        f_ur = ex.submit(_translate_online, word, "ur")
        ps, ur = f_ps.result(), f_ur.result()
    # Translation services echo unknown words back (sometimes + "word" in
    # Pashto/Urdu). That is not a meaning — discard echoes so unknown words
    # get the honest "no meaning found" message instead of a fake entry.
    def _echo(t):
        # A real Pashto/Urdu meaning has no Latin letters; any Latin text
        # left in the result is the service echoing the English word back.
        t = (t or "").strip()
        return not t or bool(re.search(r"[A-Za-z]{3,}", t))
    if _echo(ps): ps = ""
    if _echo(ur): ur = ""
    if not en and not ps and not ur:
        raise ApiError(404, f"No meaning found for “{word}”. It is not in the offline glossary, "
                            "and online lookup needs internet. Connect to internet once and "
                            "the word will be saved for offline use.")
    d = {"word": word, "en": en, "ps": ps, "ur": ur, "phonetic": phonetic,
         "example": example, "source": "online"}
    c.execute("INSERT OR REPLACE INTO dictionary_cache VALUES(?,?,?,?,?,?,?,?)",
              (word, en, ps, ur, phonetic, example, "online", now_iso()))
    return d

# ---------- books ----------
def pdf_embedded_cover(raw):
    """Fallback: largest portrait JPEG (DCTDecode) embedded in the PDF.
    The browser pdf.js renderer replaces this with true page 1 when it can."""
    best = None
    if len(raw) > 60 * 1024 * 1024: return None  # cover is made later in background
    seen_images = 0
    for m in re.finditer(rb"/Subtype\s*/Image", raw):
        seen_images += 1
        if seen_images > 80: break
        start = raw.rfind(b"<<", 0, m.start())
        sidx = raw.find(b"stream", m.end())
        if start < 0 or sidx < 0 or sidx - m.end() > 4000: continue
        dic = raw[start:sidx]
        if b"DCTDecode" not in dic: continue
        wm = re.search(rb"/Width\s+(\d+)", dic); hm = re.search(rb"/Height\s+(\d+)", dic)
        if not wm or not hm: continue
        w, h = int(wm.group(1)), int(hm.group(1))
        if w < 300 or h < 400 or h < w * 1.05: continue
        data_start = sidx + 6
        if raw[data_start:data_start+2] == b"\r\n": data_start += 2
        elif raw[data_start:data_start+1] in (b"\n", b"\r"): data_start += 1
        end = raw.find(b"endstream", data_start)
        if end < 0: continue
        img = raw[data_start:end].strip(b"\r\n")
        if img[:3] != b"\xff\xd8\xff" or len(img) < 8000: continue
        if best is None or w * h > best[0]: best = (w * h, img)
    return (best[1], ".jpg") if best else None
def book_dict(c, r):
    d = dict(r); d.pop("content_text", None)
    for _f in ("title","author","publisher","genre","language","description"):
        if d.get(_f): d[_f] = clean_meta_text(d[_f])
    d["shelves"] = [x["name"] for x in c.execute(
        "SELECT s.name FROM shelves s JOIN book_shelves bs ON bs.shelf_id=s.id WHERE bs.book_id=?", (r["id"],))]
    d["notes_count"] = c.execute("SELECT COUNT(*) n FROM notes WHERE book_id=?", (r["id"],)).fetchone()["n"]
    try: d["position"] = json.loads(d.get("position") or "{}")
    except Exception: d["position"] = {}
    return d

SHELF_RULES = [
    ("Design", r"thinking with type|design|typograph|typeface|graphic|branding|logo|illustration|photoshop|figma|ux design|ui design|layout"),
    ("Computer Science", r"programming|python|javascript|computer|coding|software|algorithm|data science|machine learning|artificial intelligence|web development|java|c\+\+|developer|hacking|database"),
    ("Personal Development", r"habit|ikigai|self-help|self help|productivity|motivation|mindset|discipline|atomic habits|deep work|success|focus|happiness|longevity|purpose"),
    ("Business", r"business|marketing|entrepreneur|startup|management|finance|investing|investment|sales|leadership|economics|money|rich dad"),
    ("Psychology", r"psychology|cognitive|behaviour|behavior|therapy|brain|mental health|emotional intelligence"),
    ("Philosophy", r"philosophy|stoic|ethics|plato|aristotle|existential|meditations"),
    ("Science", r"science|physics|chemistry|biology|astronomy|mathematics|evolution|universe|quantum|cosmos"),
    ("History", r"history|historical|ancient|empire|civilization|civilisation|world war"),
    ("English Learning", r"english grammar|vocabulary|language learning|learn english|dictionary|essential english"),
    ("Religion", r"islam|quran|qur'an|religion|spiritual|prophet|hadith"),
    ("Health", r"health|fitness|nutrition|medicine|medical|yoga|diet"),
    ("Poetry", r"poetry|poems|poet|ghazal|verses|divan"),
    ("Children", r"children|kids|picture book|fairy tale"),
    ("Biography", r"biography|memoir|autobiography"),
    ("Audiobooks", r"audiobook"),
    ("Fiction", r"novel|fiction|fantasy|mystery|romance|thriller|adventure|stories|tale"),
]
def suggest_shelf(*texts):
    """Guess a shelf from genre/title/author keywords. None if unsure."""
    hay = " ".join(str(t or "") for t in texts).lower()
    for name, pat in SHELF_RULES:
        if re.search(r"(?<![a-z])(" + pat + r")", hay):
            return name
    return None
def assign_suggested_shelf(c, book_id, *texts):
    name = suggest_shelf(*texts)
    if not name: return None
    c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)",
              (name, "#e879f9" if name == "Design" else "#7c5cff", now_iso()))
    s = c.execute("SELECT id FROM shelves WHERE name=?", (name,)).fetchone()
    if s: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)", (book_id, s["id"]))
    return name

def import_book(c, user, item, fast=False):
    bid, _dup = import_book_result(c, user, item, fast=fast)
    return bid
def import_book_result(c, user, item, fast=False):
    name = safe_name(item.get("name") or "book")
    ext = os.path.splitext(name)[1].lower().lstrip(".")
    if ext not in FORMATS: raise ApiError(400, f"Unsupported file type: {name}. Use PDF, EPUB, TXT, DOCX, MOBI or audio (MP3, M4A, M4B, OGG, WAV).")
    try: raw = base64.b64decode(item.get("data") or "", validate=False)
    except Exception: raise ApiError(400, f"Could not read {name}.")
    if not raw: raise ApiError(400, f"{name} is empty.")
    if len(raw) > MAX_UPLOAD: raise ApiError(400, f"{name} is too large (max 200 MB).")
    file_hash = hashlib.sha256(raw).hexdigest()
    try:
        dup = c.execute("SELECT id FROM books WHERE file_hash=?", (file_hash,)).fetchone()
    except Exception:
        dup = None
    if dup: return dup[0], True  # already in library: open the existing copy
    meta, content, pages, cover = {}, "", 0, None
    try:
        if ext == "epub":
            if fast and len(raw) > 25 * 1024 * 1024:
                meta = {}  # huge ePUB: store now, chapters parse when opened
            else:
                meta, chapters, cover = epub_parse(raw)
                content = " ".join(strip_tags(ch["html"]) for ch in chapters)[:400000]
                pages = len(chapters)
        elif ext == "docx":
            meta, paras = docx_parse(raw); content = "\n".join(paras)[:400000]
            pages = max(1, len(content) // 1800)
        elif ext == "txt":
            content = raw.decode("utf-8", "ignore")[:400000]; pages = max(1, len(content) // 1800)
        elif ext == "pdf":
            if raw[:4] != b"%PDF": raise ApiError(400, f"{name} is not a real PDF file.")
            if fast:
                # Bulk import must never hang on one book: metadata + page
                # count only. Search text and the real cover are made later
                # in the background (cover) / when the book is opened.
                meta, _ = pdf_info_text(raw[:300000]); pages = pdf_page_count(raw)
            else:
                meta, content = pdf_info_text(raw); pages = pdf_page_count(raw)
                cover = pdf_embedded_cover(raw)
        elif ext in AUDIO_EXTS:
            sniff = sniff_audio(raw[:262144])
            if sniff:
                ext = sniff[0]  # real container wins over the filename
                meta = id3_meta(raw) if sniff[0] == "mp3" else {}
            elif raw[:4] == b"%PDF" or raw[:15].lower().find(b"<html") >= 0 or raw[:9].lower() == b"<!doctype":
                raise ApiError(400, f"{name} is not really an audio file (it looks like a web page or PDF saved as audio). Download the audio file itself and import that.")
            else:
                meta = id3_meta(raw) if ext == "mp3" else {}
            if not item.get("genre"): item = {**item, "genre": "Audiobook"}
        elif ext in ("mobi", "azw3"):
            t = mobi_title(raw)
            if t: meta["title"] = t
    except ApiError: raise
    except Exception:
        meta = meta or {}
    meta = {k: clean_meta_text(v) for k, v in (meta or {}).items()}
    title = (meta.get("title") or "").strip() or clean_title_from_filename(name)
    stored = f"{secrets.token_hex(8)}_{name}"
    with open(os.path.join(FILES_DIR, stored), "wb") as f: f.write(raw)
    cover_name, cover_source = "", ""
    if cover:
        cover_source = "epub" if ext == "epub" else "pdf-image"
        cover_name = f"cover_{secrets.token_hex(6)}{cover[1]}"
        with open(os.path.join(FILES_DIR, cover_name), "wb") as f: f.write(cover[0])
    cur = c.execute("""INSERT INTO books(title,author,publisher,year,isbn,language,genre,description,format,
      file_name,stored_name,cover_name,cover_source,file_size,pages,content_text,added_at,file_hash)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
      (title, meta.get("author",""), meta.get("publisher",""), meta.get("year",""), meta.get("isbn",""),
       meta.get("language",""), item.get("genre",""), meta.get("description",""), ext, name, stored,
       cover_name, cover_source, len(raw), pages, content, now_iso(), file_hash))
    assign_suggested_shelf(c, cur.lastrowid, item.get("genre",""), title, meta.get("author",""), name)
    log_activity(c, f"Imported “{title}”")
    return cur.lastrowid, False
def book_file_path(r): return os.path.join(FILES_DIR, r["stored_name"])
def read_book_content(c, r):
    path = book_file_path(r)
    if not os.path.exists(path): raise ApiError(404, "Book file is missing from the library folder.")
    raw = open(path, "rb").read()
    if r["format"] == "epub":
        _, chapters, _ = epub_parse(raw); return {"kind": "chapters", "format": "epub", "chapters": chapters}
    if r["format"] == "docx":
        _, paras = docx_parse(raw); return {"kind": "chapters", "chapters": chapters_from_text("\n".join(paras))}
    if r["format"] == "txt":
        return {"kind": "chapters", "chapters": chapters_from_text(raw.decode("utf-8", "ignore"))}
    if r["format"] == "pdf":
        return {"kind": "pdf", "pages": r["pages"], "text": (r["content_text"] or "")[:200000]}
    if r["format"] in AUDIO_EXTS:
        sniff = sniff_audio(raw[:262144])
        return {"kind": "audio", "format": sniff[0] if sniff else r["format"],
                "mime": ("audio/mpeg" if sniff and sniff[0] in _TRANSCODE_EXTS and _ffmpeg_path() else sniff[1] if sniff else ""),
                "detected": sniff[2] if sniff else ""}
    return {"kind": "unsupported", "message": "MOBI/AZW3 is stored safely in your library, but this app cannot render it yet. Convert it to EPUB or PDF (for example with Calibre) and import that copy to read here."}
def _id3_frames(raw):
    """Yield (frame_id, payload) from an ID3v2.2/2.3/2.4 tag. Frame sizes
    are synchsafe only in v2.4 — reading them as plain big-endian (the old
    parser) silently lost every frame after the first in v2.4 tags."""
    if not raw or raw[:3] != b"ID3" or len(raw) < 10: return
    major, flags = raw[3], raw[5]
    size = ((raw[6] & 0x7f) << 21) | ((raw[7] & 0x7f) << 14) | ((raw[8] & 0x7f) << 7) | (raw[9] & 0x7f)
    body = raw[10:10 + size]
    if flags & 0x80:  # unsynchronisation: encoder inserted 00 after FF
        body = body.replace(b"\xff\x00", b"\xff")
    i = 0
    if flags & 0x40 and major >= 3 and len(body) >= 4:  # extended header
        if major == 4:
            i = ((body[0] & 0x7f) << 21) | ((body[1] & 0x7f) << 14) | ((body[2] & 0x7f) << 7) | (body[3] & 0x7f)
        else:
            i = 4 + int.from_bytes(body[0:4], "big")
    while True:
        if major == 2:
            if i + 6 > len(body): break
            fid = body[i:i+3].decode("ascii", "ignore")
            fsize = int.from_bytes(body[i+3:i+6], "big"); head = 6
        else:
            if i + 10 > len(body): break
            fid = body[i:i+4].decode("ascii", "ignore")
            if major >= 4:
                fsize = ((body[i+4] & 0x7f) << 21) | ((body[i+5] & 0x7f) << 14) | \
                        ((body[i+6] & 0x7f) << 7) | (body[i+7] & 0x7f)
            else:
                fsize = int.from_bytes(body[i+4:i+8], "big")
            head = 10
        if not fid.strip("\x00") or fsize <= 0 or i + head + fsize > len(body): break
        yield fid, body[i+head:i+head+fsize]
        i += head + fsize
def _id3_text(data):
    if not data: return ""
    codec = {0: "latin-1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}.get(data[0], "utf-8")
    return clean_meta_text(data[1:].decode(codec, "ignore").replace("\x00", " "))
def id3_meta(raw):
    """Best-effort MP3 ID3v2 title/artist/album/genre/year. Filename is the fallback."""
    meta = {}
    frames = {"TIT2": "title", "TT2": "title", "TPE1": "author", "TP1": "author",
              "TALB": "description", "TAL": "description", "TCON": "genre", "TCO": "genre",
              "TYER": "year", "TYE": "year", "TDRC": "year", "TPUB": "publisher",
              "TLAN": "language"}
    try:
        for fid, data in _id3_frames(raw or b""):
            if fid in frames and frames[fid] not in meta:
                v = _id3_text(data)
                if frames[fid] == "year": v = v[:4]
                if frames[fid] == "genre": v = re.sub(r"^\(\d+\)", "", v).strip()
                if v: meta[frames[fid]] = v
    except Exception:
        pass
    return meta
def id3_apic_cover(raw):
    """Embedded cover from an ID3 APIC (v2.3/2.4) or PIC (v2.2) frame.
    Returns (image_bytes, ext) like epub/pdf cover extraction, or None."""
    try:
        for fid, data in _id3_frames(raw or b""):
            img = None
            if fid == "APIC" and len(data) > 4:
                enc = data[0]
                nul = data.find(b"\x00", 1)
                if nul < 0: continue
                # mime string, then 1 picture-type byte, then description
                rest = data[nul+2:]
                if enc in (1, 2):  # UTF-16 description ends with double NUL
                    end = -1
                    for j in range(0, len(rest) - 1, 2):
                        if rest[j:j+2] == b"\x00\x00": end = j; break
                    if end < 0: continue
                    img = rest[end+2:]
                else:
                    end = rest.find(b"\x00")
                    if end < 0: continue
                    img = rest[end+1:]
            elif fid == "PIC" and len(data) > 5:
                enc = data[0]; rest = data[5:]  # enc + 3-char format + type
                if enc in (1, 2):
                    end = -1
                    for j in range(0, len(rest) - 1, 2):
                        if rest[j:j+2] == b"\x00\x00": end = j; break
                    if end < 0: continue
                    img = rest[end+2:]
                else:
                    end = rest.find(b"\x00")
                    if end < 0: continue
                    img = rest[end+1:]
            if img and len(img) >= 50:
                mime = detect_mime(img)
                ext = {"image/png": ".png", "image/jpeg": ".jpg",
                       "image/webp": ".webp", "image/gif": ".gif"}.get(mime)
                if ext: return (img, ext)
    except Exception:
        pass
    return None
FALLBACK_QUOTES = [
  ("A reader lives a thousand lives before he dies. The man who never reads lives only one.", "George R.R. Martin"),
  ("Knowledge is power. Information is liberating.", "Kofi Annan"),
  ("Reading is essential for those who seek to rise above the ordinary.", "Jim Rohn"),
  ("There is no friend as loyal as a book.", "Ernest Hemingway"),
  ("Once you learn to read, you will be forever free.", "Frederick Douglass"),
  ("A book is a gift you can open again and again.", "Garrison Keillor"),
  ("Today a reader, tomorrow a leader.", "Margaret Fuller"),
]
FREE_QUOTE_TITLES = {"Aesop's Fables","The Wonderful Wizard of Oz","Alice's Adventures in Wonderland",
  "A Christmas Carol","The Time Machine","Treasure Island","The Adventures of Sherlock Holmes","Pride and Prejudice"}
def clean_quote_sentence(sent):
    """Return a clean sentence or None. PDF text extraction often yields
    garbled fragments like 'These oft)(en ser)(v)e as formativ(e )...' —
    such text must never become Quote of the Day."""
    sent = re.sub(r"\s+", " ", (sent or "").replace("\u00ad", "")).strip(" \"\u201c\u201d")
    sent = re.sub(r"^\d{1,4}[.)]?\s+", "", sent)          # leading page number
    sent = re.sub(r"\s+([,.;:!?])", r"\1", sent)          # space before punctuation
    if not (55 <= len(sent) <= 190): return None
    if not sent[0].isupper() or sent[-1] not in ".!?": return None
    # any bracket/parenthesis fragment = extraction garble (real quotes rarely need them)
    if re.search(r"[()\[\]{}<>|\\/@#$%^*+=_~`]", sent): return None
    if sum(ch.isdigit() for ch in sent) > 2: return None
    words = sent.split()
    if not (8 <= len(words) <= 30): return None
    good = [w for w in words if re.fullmatch(r"[A-Za-z][A-Za-z'\u2019-]*[.,;:!?]?", w)]
    if len(good) < len(words) * 0.95: return None
    if sum(1 for w in words if len(w.strip(".,;:!?")) == 1) > 2: return None
    alpha = sum(ch.isalpha() or ch.isspace() for ch in sent)
    if alpha < len(sent) * 0.9: return None
    if re.search(r"chapter|exact title|speculum|gutenberg|copyright|illustration|contents|transcriber|figure \d|table \d|http|www\.", sent, re.I): return None
    if not re.search(r"\b(the|and|of|to|a|in|is|that|it|was|for|on|are|with|as|his|they|be|at|one|have|this)\b", sent, re.I): return None
    return sent
def quote_of_day(c):
    import hashlib as _h
    today = kabul_today()
    seed = int(_h.sha256(today.encode()).hexdigest()[:8], 16)
    rows = c.execute("SELECT title,author,format,content_text FROM books WHERE content_text!=''").fetchall()
    def prio(r):
        if r["title"] in FREE_QUOTE_TITLES: return 0
        return {"epub":1,"txt":2,"docx":3}.get((r["format"] or "").lower(), 4)  # PDF last
    cands = []
    for r in sorted(rows, key=prio):
        text = re.sub(r"\s+", " ", r["content_text"] or "")
        for raw in re.split(r"(?<=[.!?])\s+", text):
            sent = clean_quote_sentence(raw)
            if sent: cands.append({"text": sent, "title": r["title"], "author": r["author"] or ""})
        if len(cands) > 400: break
    if cands:
        return cands[seed % len(cands)]
    text, author = FALLBACK_QUOTES[seed % len(FALLBACK_QUOTES)]
    return {"text": text, "title": "Free Books", "author": author}

# ---------- book summary (offline, extractive: the book's own sentences) ----------
# No AI and no internet: sentences are scored by word frequency, position
# and length, then the best diverse ones are shown in the book's own words.
# A scanned book (pictures of pages, no text) gets an honest note and empty
# sections -- a summary is never invented.
_SUMMARY_STOP = set("""a an the and or but if then else when while of at by for with about into
through after over between out against during without before under around among to from in on
is am are was were be been being have has had do does did will would shall should can could may
might must i you he she it we they me him her us them my your his its our their this that these
those there here what which who whom whose why how all any both each few more most other some
such no nor not only own same so than too very as every also often always never really just
even still already well much many one two first""".split())
def _summary_words(s):
    return [w.lower().strip("'-’") for w in
            re.findall(r"[A-Za-z][A-Za-z'’-]*|[\u0600-\u06ff]+", s or "")]
def _summary_content_words(s):
    return [w for w in _summary_words(s) if len(w) >= 3 and w not in _SUMMARY_STOP]
def _summary_clean_sentence(sent):
    """Clean sentence or None (relaxed cousin of clean_quote_sentence:
    summary sentences may be shorter/longer and may contain parentheses,
    but extraction garble like 'oft)(en ser)(v)e' is still rejected)."""
    sent = re.sub(r"\s+", " ", (sent or "").replace("\u00ad", "")).strip(" \"“”")
    sent = re.sub(r"^\d{1,4}[.)]?\s+", "", sent)                       # page number
    sent = re.sub(r"(?i)^(chapter|part|book)\s+[\divxlc]+\b[:.\-]?\s+", "", sent)
    sent = re.sub(r"\s+([,.;:!?])", r"\1", sent)
    if not (25 <= len(sent) <= 340) or sent[-1:] not in ".!?": return None
    words = sent.split()
    if not (5 <= len(words) <= 50): return None
    if re.search(r"\)\(|[\[\]{}<>|\\/@#$%^*+=_~`]", sent): return None
    if re.search(r"[A-Za-z]\([A-Za-z]|[A-Za-z]\)[A-Za-z]", sent): return None
    if sum(ch.isdigit() for ch in sent) > 4: return None
    if re.search(r"(?i)gutenberg|copyright|transcriber|contents|illustration|"
                 r"figure \d|table \d|https?|www\.", sent): return None
    arabic = sum(1 for ch in sent if "\u0600" <= ch <= "\u06ff")
    if arabic < len(sent) * 0.3:  # Latin text: most words must look like words
        good = [w for w in words if re.fullmatch(
            r"\(?[A-Za-z][A-Za-z'’-]*\)?[.,;:!?]?|\d[\d,.]*[.,;:!?]?", w)]
        if len(good) < len(words) * 0.9: return None
        if sum(1 for w in words if len(w.strip(".,;:!?()")) == 1) > 2: return None
    if sum(ch.isalpha() or ch.isspace() for ch in sent) < len(sent) * 0.82: return None
    if len(_summary_content_words(sent)) < 3: return None
    return sent
def _summary_sentences(text):
    lines = []
    for line in (text or "").splitlines():
        s = line.strip()
        if not s or re.fullmatch(r"\d{1,4}", s): continue
        if len(s) < 90 and re.match(r"(?i)(chapter|part|book)\s+[\divxlc]+\b", s) \
                and not re.search(r"[.!?]\s+\w", s):
            continue  # standalone chapter heading, not a sentence
        lines.append(s)
    flat = " ".join(lines)
    flat = re.sub(r"\b(Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|vs|etc)\.", r"\1" + chr(1), flat, flags=re.I)
    flat = re.sub(r"\b(e\.g|i\.e)\.", lambda m: m.group(0).replace(".", chr(1)), flat, flags=re.I)
    flat = re.sub(r"(\d)\.(\d)", r"\1" + chr(1) + r"\2", flat)
    out, seen, pos, total = [], set(), 0, max(1, len(flat))
    for raw in re.split(r"(?<=[.!?])\s+", flat):
        start, pos = pos, pos + len(raw) + 1
        sent = _summary_clean_sentence(raw.replace(chr(1), "."))
        if sent and sent.lower() not in seen:
            seen.add(sent.lower())
            out.append({"text": sent, "index": len(out), "frac": min(1.0, start / total)})
    return out
def _summary_pdf_text(raw, limit=400000):
    """pdf_info_text first; if that finds nothing, also read uncompressed
    content streams directly (pdf_info_text only decompresses Flate streams,
    so a plain uncompressed PDF would otherwise look like a scanned book)."""
    _, text = pdf_info_text(raw)
    if text.strip() or len(raw) > 40 * 1024 * 1024: return text
    texts, scanned = [], 0
    for m in re.finditer(rb"stream\r?\n(.*?)endstream", raw, re.S):
        scanned += 1
        if scanned > 60: break
        data = m.group(1).rstrip(b"\r\n")
        if len(data) > 8 * 1024 * 1024: continue
        try: data = zlib.decompress(data, bufsize=4 * 1024 * 1024)
        except Exception: pass  # uncompressed stream: read its Tj/TJ as-is
        if len(data) > 8 * 1024 * 1024: continue
        for t in re.findall(rb"\((?:\\.|[^()\\])*\)\s*Tj", data):
            texts.append(t[1:t.rindex(b")")].decode("utf-8", "ignore")
                         .replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\"))
        for arr in re.findall(rb"\[(.*?)\]\s*TJ", data, re.S):
            texts.append("".join(x.decode("utf-8", "ignore")
                                 for x in re.findall(rb"\((?:\\.|[^()\\])*\)", arr)))
        if sum(len(x) for x in texts) > limit: break
    return " ".join(texts)[:limit]
def _summary_book_text(r, limit=400000):
    """content_text if the book has it; otherwise extract from the file.
    limit=None reads the whole book (summary jobs); the quick summary keeps
    its 400k cap. PDF text extraction itself is capped by pdf_info_text."""
    content = (r["content_text"] or "").strip()
    if content: return content if limit is None else content[:limit]
    fmt = (r["format"] or "").lower()
    if fmt not in ("epub", "txt", "docx", "pdf"): return ""
    cap = 8000000 if limit is None else limit
    try:
        path = book_file_path(r)
        if not os.path.exists(path): return ""
        with open(path, "rb") as fh: raw = fh.read()
        if fmt == "epub":
            _, chapters, _ = epub_parse(raw)
            return "\n".join(strip_tags(ch["html"]) for ch in chapters)[:cap]
        if fmt == "docx":
            _, paras = docx_parse(raw); return "\n".join(paras)[:cap]
        if fmt == "txt": return raw.decode("utf-8", "ignore")[:cap]
        return _summary_pdf_text(raw, cap)
    except Exception:
        return ""
def _summary_location(fmt, pages, frac):
    if fmt == "pdf" and pages:
        page = min(pages, max(1, int(frac * pages) + 1))
        return f"about page {page} of {pages} (estimated)"
    where = "near start" if frac < 1 / 3 else "near middle" if frac < 2 / 3 else "near end"
    return where + " (approximate)"
def _summary_shorten(sent, max_words=18):
    words = sent.split()
    if len(words) <= max_words: return sent
    for i in range(min(len(words), max_words + 6) - 1, 8, -1):
        if words[i].endswith((",", ";", ":")):  # cut at a clause boundary
            return " ".join(words[:i + 1]).rstrip(",;:") + "."
    return " ".join(words[:max_words]).rstrip(",;:") + "…"
def _summary_difficult_words(text, title, author):
    freq = Counter(w for w in _summary_words(text) if w.isascii() and w.isalpha())
    lower = Counter(re.findall(r"\b[a-z]+\b", text))  # capitalised-only = likely a name
    skip = set(_summary_words(title + " " + author)) | _SUMMARY_STOP
    cands = []
    for w, n in freq.items():
        if w in skip or len(w) < 6 or not lower.get(w): continue
        if len(w) < 7 and n > 2: continue  # keep long words, and rare shorter ones
        cands.append((-(len(w) * 2 + min(n, 6)), w))
    out = []
    for _, w in sorted(cands)[:120]:  # bounded glossary lookups, best first
        if len(out) >= 12: break
        e = _offline_entry(w)
        if e and e.get("ps") and e.get("ur"):
            out.append({"word": w, "en": (e.get("en") or "")[:160],
                        "ps": e["ps"], "ur": e["ur"]})
    return out
def _summary_questions(title, ideas, freq):
    def keywords(sent):
        ws = {w for w in _summary_content_words(sent) if len(w) >= 4 and w.isascii()}
        return sorted(ws, key=lambda w: (-freq.get(w, 0), -len(w)))[:2]
    name = title[:80] if title else "this book"
    qs = [f"What is the main idea of {name}?"]
    for i, idea in enumerate(ideas):
        kw = keywords(idea)
        if not kw: continue
        phrase = " and ".join(kw)
        qs.append([f"What does the book say about {phrase}?",
                   f"Why is {kw[0]} important in this book?",
                   f"What can you learn about {phrase} from this book?",
                   f"What example does the book give about {phrase}?"][i % 4])
    for q in (f"What is the most important lesson you learned from {name}?",
              "Which idea in this book do you want to remember, and why?",
              "What would you tell a friend about this book?"):
        if len(qs) >= 5: break
        if q not in qs: qs.append(q)
    return qs[:5]
def book_summary(r):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    fmt, pages = (r["format"] or "").lower(), r["pages"] or 0
    out = {"title": title, "author": author, "short_summary": "",
           "important_lines": [], "key_ideas": [], "difficult_words": [],
           "questions": [], "honest_note": "", "word_count": 0}
    if fmt in AUDIO_EXTS:
        out["honest_note"] = ("This is an audiobook, so there is no book text to summarize "
            "offline. Import the same book as EPUB, PDF, TXT or DOCX to make a summary.")
        return out
    text = _summary_book_text(r).lstrip()
    if title and text.lower().startswith(title.lower()):
        text = text[len(title):].lstrip(" \n:-")  # title drawn on the first page
    out["word_count"] = len(text.split())
    if not out["word_count"]:
        out["honest_note"] = ("No readable text was found in this book. It may be a scanned "
            "book (pictures of pages) or its text could not be extracted, so no summary "
            "was made — nothing here is guessed.")
        return out
    sentences = _summary_sentences(text)
    if not sentences:
        out["honest_note"] = (f"Text was found ({out['word_count']} words), but no clean "
            "complete sentences could be read from it, so no summary was made — "
            "nothing here is guessed.")
        return out
    freq = Counter(w for s in sentences for w in _summary_content_words(s["text"]))
    title_words = set(_summary_content_words(title))
    for s in sentences:
        words, uniq = s["text"].split(), set(_summary_content_words(s["text"]))
        s["words"] = uniq
        position = 0.7 if s["frac"] < 0.08 or s["frac"] > 0.92 else \
            0.35 if s["frac"] < 0.2 or s["frac"] > 0.8 else 0.0
        length = 0.5 if 10 <= len(words) <= 30 else 0.2 if 7 <= len(words) <= 40 else -0.3
        s["score"] = (sum(math.log1p(freq[w]) for w in uniq) / math.sqrt(max(1, len(words)))
                      + position + length + min(0.6, 0.2 * len(uniq & title_words)))
    # Diverse top sentences (MMR): a near-copy of an already chosen sentence
    # is penalised, so the summary covers the book instead of repeating itself.
    pool, rest = [], list(sentences)
    while rest and len(pool) < min(20, len(sentences)):
        def mmr(s):
            overlap = max((len(s["words"] & p["words"]) / max(1, len(s["words"] | p["words"]))
                           for p in pool), default=0.0)
            return s["score"] - 1.2 * overlap
        best = max(rest, key=mmr); pool.append(best); rest.remove(best)
    n = min(len(pool), 8 if out["word_count"] > 3000 else 6 if out["word_count"] > 800 else 5)
    chosen = sorted(pool[:n], key=lambda s: s["index"])  # original order
    out["short_summary"] = " ".join(s["text"] for s in chosen)
    out["important_lines"] = [{"text": s["text"],
                               "location": _summary_location(fmt, pages, s["frac"])}
                              for s in pool[:6]]
    idea_src = pool[n:n + 5] if len(sentences) >= 15 and len(pool) >= n + 5 else pool[:5]
    ideas = []
    for s in idea_src + pool:  # fill up to 5 from the pool if needed
        short = _summary_shorten(s["text"])
        if short not in ideas: ideas.append(short)
        if len(ideas) >= 5: break
    out["key_ideas"] = ideas[:5]
    out["difficult_words"] = _summary_difficult_words(text, title, author)
    out["questions"] = _summary_questions(title, out["key_ideas"], freq)
    out["honest_note"] = ("Made offline from the book's own sentences, so it uses the "
        "author's words and may miss some ideas. Locations are approximate.")
    if out["word_count"] < 300:
        out["honest_note"] += (f" Only {out['word_count']} words of text were found, "
                               "so this summary is based on that small part.")
    return out

def dashboard(c):
    books = c.execute("SELECT * FROM books").fetchall()
    today = kabul_today()
    week_ago = (date.fromisoformat(today) - timedelta(days=6)).isoformat()
    mins_today = c.execute("SELECT COALESCE(SUM(minutes),0) m FROM reading_sessions WHERE day=?", (today,)).fetchone()["m"]
    mins_week = c.execute("SELECT COALESCE(SUM(minutes),0) m FROM reading_sessions WHERE day>=?", (week_ago,)).fetchone()["m"]
    days = {r["day"] for r in c.execute("SELECT DISTINCT day FROM reading_sessions WHERE minutes>0")}
    streak, d = 0, date.fromisoformat(today)
    if d.isoformat() not in days: d -= timedelta(days=1)
    while d.isoformat() in days: streak += 1; d -= timedelta(days=1)
    daily = []
    for i in range(6, -1, -1):
        day = (date.fromisoformat(today) - timedelta(days=i)).isoformat()
        m = c.execute("SELECT COALESCE(SUM(minutes),0) m FROM reading_sessions WHERE day=?", (day,)).fetchone()["m"]
        daily.append({"day": day, "minutes": round(m, 1)})
    s = get_settings(c)
    return {"total": len(books), "reading": sum(1 for b in books if b["status"]=="reading"),
      "completed": sum(1 for b in books if b["status"]=="completed"),
      "favorites": sum(1 for b in books if b["favorite"]),
      "minutes_today": round(mins_today,1), "minutes_week": round(mins_week,1),
      "minutes_total": round(c.execute("SELECT COALESCE(SUM(minutes),0) m FROM reading_sessions").fetchone()["m"],1),
      "pages_read": c.execute("SELECT COALESCE(SUM(pages),0) p FROM reading_sessions").fetchone()["p"],
      "streak": streak, "daily": daily,
      "goal_minutes": int(s.get("daily_goal_minutes") or 30), "goal_pages": int(s.get("daily_goal_pages") or 20),
      "activity": [dict(r) for r in c.execute("SELECT * FROM activity ORDER BY id DESC LIMIT 12")],
      "quote": quote_of_day(c)}
DEMO_BOOKS = [
 ("The Art of Focus (DEMO)", "Demo Author", "Personal Development", "#7c5cff",
  "Chapter 1\nAttention is a skill. Like a muscle, it grows when you use it every day in small, honest steps.\nPut the phone in another room. Open one book. Read ten pages. That is enough for today.\nChapter 2\nSmall steps compound. Ten pages a day is more than three thousand pages in a year.\nDo not wait for a perfect day. Begin with the page in front of you.\nChapter 3\nWhen your mind wanders, notice it kindly and return to the sentence. Returning is the exercise.\nFocus is not force. Focus is returning, again and again."),
 ("Computer Science Basics (DEMO)", "Demo Author", "Computer Science", "#0ea5e9",
  "Chapter 1\nA computer follows instructions. A program is a list of instructions written so clearly that a machine can follow them.\nVariables remember values. Loops repeat work. Conditions choose a path.\nChapter 2\nData structures organize information: lists, dictionaries, stacks and queues.\nChoose the structure that makes the next step simple.\nChapter 3\nGood programmers read more code than they write. Read, test small pieces, and improve step by step."),
 ("English Stories for Learners (DEMO)", "Demo Author", "English Learning", "#10b981",
  "Chapter 1\nAli woke before the sun. He made tea, opened his notebook, and wrote three new English words.\nHe read them aloud. He made a sentence with each word. Then he smiled and began his day.\nChapter 2\nAt the market, Ali asked for bread in English. The shopkeeper understood him.\nSmall courage, used every day, becomes confidence.\nChapter 3\nIn the evening Ali read one short story. He did not understand every word, but he understood the heart of it.\nThat is how reading grows."),
]

# ---------- book metadata auto-fill (Edit Book: write name, fill form) ----------
# Online: Open Library + Google Books (both free, no key). Offline: the 8
# bundled free starter books + books already in the user's library.
STARTER_META = {
 "aesop's fables": {"genre":"Fiction","year":"1912","publisher":"Project Gutenberg","language":"English",
   "description":"Short animal fables with a moral lesson at the end of each story. Easy English, one story at a time."},
 "the wonderful wizard of oz": {"genre":"Fiction","year":"1900","publisher":"George M. Hill Company","language":"English",
   "description":"Dorothy and her dog Toto are carried to the magical Land of Oz and journey to the Emerald City to find the Wizard."},
 "alice's adventures in wonderland": {"genre":"Fiction","year":"1865","publisher":"Macmillan","language":"English",
   "description":"Alice falls down a rabbit hole into Wonderland, a strange world of talking animals, riddles and curious characters."},
 "a christmas carol": {"genre":"Fiction","year":"1843","publisher":"Chapman & Hall","language":"English",
   "description":"Ebenezer Scrooge, a cold and greedy old man, is visited by three spirits who teach him kindness and generosity."},
 "the time machine": {"genre":"Science","year":"1895","publisher":"William Heinemann","language":"English",
   "description":"A scientist invents a machine that travels through time and journeys far into the future of humankind."},
 "treasure island": {"genre":"Fiction","year":"1883","publisher":"Cassell & Co.","language":"English",
   "description":"Young Jim Hawkins finds a treasure map and sails with pirates, including the famous Long John Silver, to find buried gold."},
 "the adventures of sherlock holmes": {"genre":"Fiction","year":"1892","publisher":"George Newnes","language":"English",
   "description":"Twelve detective stories: Sherlock Holmes and Dr Watson solve difficult mysteries in London with logic and observation."},
 "pride and prejudice": {"genre":"Fiction","year":"1813","publisher":"T. Egerton","language":"English",
   "description":"Elizabeth Bennet and Mr Darcy learn to overcome pride and prejudice in this classic novel of love, family and society."},
}
_LANG_NAMES = {"eng":"English","en":"English","spa":"Spanish","fre":"French","ger":"German","ara":"Arabic",
  "urd":"Urdu","pus":"Pashto","per":"Persian","hin":"Hindi","rus":"Russian","tur":"Turkish","ita":"Italian",
  "por":"Portuguese","jpn":"Japanese","chi":"Chinese","kor":"Korean","dut":"Dutch","nld":"Dutch","nl":"Dutch",
  "lat":"Latin","prs":"Dari","ps":"Pashto","ur":"Urdu","hi":"Hindi","fa":"Persian","ar":"Arabic","de":"German","fr":"French","es":"Spanish"}
def _norm_title(s):
    return re.sub(r"[^a-z0-9 ]", " ", clean_meta_text(s).lower()).split()
def normalize_search_title(s):
    """Strip filename noise so real books are found: 'Believe It to Achieve
    It Pashto Meaning', '... (PDF)', '... by Author', edition markers."""
    t = clean_meta_text(s)
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", t)
    t = re.sub(r"(?i)\b(pashto|urdu|dari|english)?\s*(meaning|translation|summary|audiobook|ebook|pdf|epub|free download|download)\b", " ", t)
    t = re.sub(r"(?i)\b\d+(st|nd|rd|th)\s+edition\b|\bedition\b", " ", t)
    t = re.sub(r"(?i)\s+by\s+[A-Z][\w. ]+$", "", t)
    t = re.sub(r"[_\-]+", " ", t)
    return re.sub(r"\s+", " ", t).strip(" .,-")
def _meta_score(query_title, query_author, cand):
    qt, ct = _norm_title(query_title), _norm_title(cand.get("title"))
    if not qt and not query_author: return 1
    score = 0
    if qt and ct:
        if " ".join(qt) == " ".join(ct): score += 100
        elif " ".join(qt) in " ".join(ct) or " ".join(ct) in " ".join(qt): score += 60
        score += 40 * len(set(qt) & set(ct)) / max(1, len(set(qt)))
    qa, ca = set(_norm_title(query_author)), set(_norm_title(cand.get("author")))
    if qa and ca: score += 30 * len(qa & ca) / max(1, len(qa))
    if cand.get("cover_url"): score += 3
    if cand.get("description"): score += 3
    import math as _math
    score += min(30, 6 * _math.log10(1 + (cand.get("popularity") or 0)))
    if re.search(r"(?i)summary|workbook|study guide|analysis of", cand.get("title") or ""): score -= 40
    return score
def _pick_isbn(isbns):
    clean = [re.sub(r"[^0-9Xx]", "", str(i)) for i in (isbns or [])]
    for i in clean:
        if len(i) == 13 and i.startswith("978"): return i
    for i in clean:
        if len(i) in (10, 13): return i
    return clean[0] if clean else ""
def _clean_genre(subjects):
    shelf = suggest_shelf(" ".join(str(x) for x in (subjects or [])))
    if shelf: return shelf
    for s in subjects or []:
        s = str(s).strip()
        if 2 < len(s) <= 40 and not re.search(r"\d{4}|accessible|protected|in library|large type", s, re.I):
            return s.title() if s.islower() or s.isupper() else s
    return ""
def _offline_candidates(c, title, author, isbn):
    out = []
    try:
        man = json.load(open(os.path.join(ROOT, "starter-books", "manifest.json"), encoding="utf-8"))
    except Exception:
        man = {"books": []}
    for bk in man.get("books", []):
        cand = {"title": bk.get("title",""), "author": bk.get("author",""), "genre":"", "language":"English",
                "publisher":"", "year":"", "isbn":"", "description":"", "cover_url":"",
                "source":"Free book in this app (offline)"}
        cand.update(STARTER_META.get((bk.get("title") or "").lower(), {}))
        cand["score"] = _meta_score(title, author, cand)
        if cand["score"] >= 25: out.append(cand)
    try:
        # One shelves query for the whole library: per-book queries made
        # Auto-Organize preview O(n^2) on a 300-book library.
        shelf_map = {}
        for x in c.execute("SELECT bs.book_id bid, s.name FROM shelves s JOIN book_shelves bs ON bs.shelf_id=s.id"):
            shelf_map.setdefault(x["bid"], []).append(x["name"])
        for r in c.execute("SELECT id,title,author,genre,language,publisher,year,isbn,description,cover_name FROM books").fetchall():
            cand = {k: clean_meta_text(r[k] or "") for k in ("title","author","genre","language","publisher","year","isbn","description")}
            if isbn and cand["isbn"] and re.sub(r"[^0-9Xx]","",cand["isbn"]) == re.sub(r"[^0-9Xx]","",isbn):
                cand["score"] = 120
            else:
                cand["score"] = _meta_score(title, author, cand)
            if cand["score"] >= 25:
                cand.update({"cover_url":"", "source":"Your library (offline)",
                             "cover_book_id": r["id"] if r["cover_name"] else None,
                             "shelves": shelf_map.get(r["id"], [])})
                out.append(cand)
    except Exception:
        pass
    return out
def _openlibrary_candidates(title, author, isbn):
    base = os.environ.get("LUMEN_OPENLIBRARY_URL") or "https://openlibrary.org"
    if isbn:
        url = f"{base}/search.json?isbn={urlquote(isbn)}&limit=5"
    else:
        url = f"{base}/search.json?q={urlquote((title + ' ' + author).strip())}&limit=10"
    url += "&fields=title,subtitle,author_name,first_publish_year,publish_year,isbn,publisher,language,subject,cover_i,first_sentence,key"
    data = _fetch_json(url, timeout=8)
    out = []
    for d in (data.get("docs") or [])[:8]:
        langs = d.get("language") or []
        lang = _LANG_NAMES.get(langs[0], "") if langs else ""
        if "eng" in langs: lang = "English"
        fs = d.get("first_sentence") or []
        cand = {"title": d.get("title",""), "author": ", ".join(d.get("author_name") or []),
          "genre": _clean_genre(d.get("subject")), "subjects": [str(x) for x in (d.get("subject") or [])][:12], "language": lang,
          "publisher": (d.get("publisher") or [""])[0],
          "year": str(d.get("first_publish_year") or (d.get("publish_year") or [""])[0] or ""),
          "isbn": _pick_isbn(d.get("isbn")), "description": (fs[0] if fs else ""),
          "cover_url": f"https://covers.openlibrary.org/b/id/{d['cover_i']}-M.jpg" if d.get("cover_i") else "",
          "popularity": (d.get("edition_count") or 0) + (d.get("ratings_count") or 0),
          "source": "Open Library", "_key": d.get("key","")}
        if cand["title"]: out.append(cand)
    # Description lives on the work record; fetch it for the top matches only.
    for cand in out[:3]:
        if cand["description"] or not cand.get("_key"): continue
        try:
            w = _fetch_json(base + cand["_key"] + ".json", timeout=5)
            desc = w.get("description") or ""
            if isinstance(desc, dict): desc = desc.get("value","")
            if desc: cand["description"] = re.sub(r"\s+", " ", str(desc)).strip()[:1500]
            if w.get("subjects"): cand["subjects"] = [str(x) for x in w["subjects"]][:12]
            cand["genre"] = _clean_genre(cand.get("subjects")) or cand["genre"]
        except Exception:
            pass
    for cand in out: cand.pop("_key", None)
    return out
def _googlebooks_candidates(title, author, isbn):
    base = os.environ.get("LUMEN_GOOGLEBOOKS_URL") or "https://www.googleapis.com/books/v1"
    if isbn:
        q = f"isbn:{isbn}"
    else:
        q = f'"{title}"' + (f" {author}" if author else "")
    data = _fetch_json(f"{base}/volumes?q={urlquote(q)}&maxResults=8&printType=books", timeout=8)
    out = []
    for item in (data.get("items") or [])[:8]:
        v = item.get("volumeInfo") or {}
        ids = [x.get("identifier","") for x in (v.get("industryIdentifiers") or [])]
        img = ((v.get("imageLinks") or {}).get("thumbnail") or "").replace("http://", "https://")
        cand = {"title": v.get("title",""), "author": ", ".join(v.get("authors") or []),
          "genre": _clean_genre(v.get("categories")), "subjects": [str(x) for x in (v.get("categories") or [])][:12],
          "language": _LANG_NAMES.get(v.get("language",""), v.get("language","") or ""),
          "publisher": v.get("publisher",""),
          "year": (v.get("publishedDate") or "")[:4],
          "isbn": _pick_isbn(ids),
          "description": re.sub(r"<[^>]+>", "", v.get("description") or "").strip()[:1500],
          "popularity": v.get("ratingsCount") or 0,
          "cover_url": img, "source": "Google Books"}
        if cand["title"]: out.append(cand)
    return out
def metadata_search(c, title, author, isbn):
    title = normalize_search_title(title)[:200] or clean_meta_text(title)[:200]
    author = clean_meta_text(author)[:120]
    isbn = re.sub(r"[^0-9Xx]", "", isbn or "")[:13]
    if not title and not isbn:
        raise ApiError(400, "Write the book name first, then press Fill automatically.")
    candidates = _offline_candidates(c, title, author, isbn)
    online = False; online_error = ""
    if os.environ.get("LUMEN_METADATA_OFFLINE") == "1":
        online_error = "offline"
    else:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as ex:
            futs = [ex.submit(_openlibrary_candidates, title, author, isbn),
                    ex.submit(_googlebooks_candidates, title, author, isbn)]
            for f in futs:
                try:
                    got = f.result(timeout=12)
                    if got is not None: online = True
                    candidates += got or []
                except Exception as e:
                    online_error = str(e)[:120]
    # Dedupe by ISBN or title+author, merging missing fields (e.g. a Google
    # Books description into the Open Library match with the better cover).
    # Cap before the O(n^2) merge: a 300-book library of similar titles
    # otherwise makes every Auto-Organize preview take seconds.
    candidates = sorted(candidates, key=lambda x: -(x.get("score") or 0))[:24]
    merged = {}
    for cand in candidates:
        for f in ("title","author","genre","language","publisher","description"):
            if cand.get(f): cand[f] = clean_meta_text(cand[f])
        # Open Library sometimes returns a broken work title ("No, original
        # English-language work" for Housel) for a popular matched book:
        # trust the searched title instead of filling nonsense.
        _qt, _ct = set(_norm_title(title)), set(_norm_title(cand.get("title")))
        if _qt and _ct and len(_qt & _ct) / max(1, len(_qt)) < 0.3 and (cand.get("popularity") or 0) > 50:
            cand["title"] = title
        cand["score"] = _meta_score(title, author, cand) if "score" not in cand else cand["score"]
        # Same book from library (author may be blank/garbled) and online
        # must merge into ONE candidate that fills everything, not two
        # half-empty cards where the offline one fills nothing.
        tkey = " ".join(_norm_title(cand.get("title")))
        key = None
        for k, keep in merged.items():
            kt = " ".join(_norm_title(keep.get("title")))
            if (cand.get("isbn") and keep.get("isbn") and cand["isbn"] == keep["isbn"]) or \
               (tkey and kt and (tkey == kt or tkey in kt or kt in tkey)):
                key = k; break
        if key is None:
            key = cand.get("isbn") or (tkey + "|" + " ".join(_norm_title(cand.get("author"))[:2]))
        if key in merged:
            keep = merged[key]
            for f in ("author","genre","subjects","language","publisher","year","isbn","description","cover_url","cover_book_id","shelves"):
                if not keep.get(f) and cand.get(f): keep[f] = cand[f]
            if len(cand.get("description") or "") > len(keep.get("description") or ""):
                keep["description"] = cand["description"]
            keep["score"] = max(keep["score"], cand["score"])
            if cand["source"] not in keep["source"]: keep["source"] += " + " + cand["source"]
        else:
            merged[key] = cand
    out = sorted(merged.values(), key=lambda x: -x["score"])[:8]
    for cand in out: cand.pop("score", None)
    if out and not online:
        msg = "Offline matches from free books and your library. Connect to internet for more books."
    elif not out and not online:
        msg = ("No offline match for this book. Connect to internet once and press "
               "Fill automatically — author, year, description and cover will be found for you.")
    elif not out:
        msg = "No match found online. Check the book name spelling, or write the ISBN and try again."
    else:
        msg = "Tap the correct book and the form fills automatically. Check it, then press Save."
    return {"candidates": out, "online": online, "message": msg}
def download_cover_url(url):
    """Download a candidate cover (Open Library / Google Books only)."""
    from urllib.parse import urlparse as _up
    host = (_up(url or "").hostname or "").lower()
    if not (url or "").startswith("https://") or not (
            host == "covers.openlibrary.org" or host == "books.google.com" or
            host == "books.googleapis.com" or host.endswith(".googleusercontent.com")):
        raise ApiError(400, "That cover address is not allowed.")
    req = urllib.request.Request(url, headers={"User-Agent": f"AfghanReader/{VERSION}"})
    with urllib.request.urlopen(req, timeout=10) as r:
        raw = r.read(6 * 1024 * 1024 + 1)
    if len(raw) > 6 * 1024 * 1024 or detect_mime(raw) not in ("image/png", "image/jpeg", "image/webp"):
        raise ApiError(400, "Cover image could not be downloaded. The other fields are still saved.")
    return raw

# ---------- Auto-Organize (server side: preview -> apply) ----------
# Preview never writes. Apply revalidates every proposed change against the
# book as it is NOW: only empty / garbled / Unknown (or generic) fields are
# overwritten, shelves are add-only, and nothing is ever deleted. The two
# deliberate exceptions are a recognised audiobook summary getting its real
# book title (original Hindi title preserved in an empty description) and a
# clearly wrong language (Dutch on an English book, English on a Hindi /
# Pashto / Urdu-script title) being corrected.
KNOWN_AUDIO_BOOKS = [
    ("Stolen Focus", "Johann Hari", "Personal Development", (), ""),
    ("Rich Dad Poor Dad", "Robert T. Kiyosaki", "Business", (), ""),
    ("Think and Grow Rich", "Napoleon Hill", "Personal Development", (), ""),
    ("The Art of Thinking Clearly", "Rolf Dobelli", "Psychology", (), ""),
    ("The Status Game", "Will Storr", "Psychology", (), ""),
    ("Essentialism", "Greg McKeon", "Personal Development", (), ""),
    ("Ikigai", "Héctor García, Francesc Miralles", "Personal Development", (), ""),
    ("Discipline Is Destiny", "Ryan Holiday", "Personal Development", (), ""),
    ("The Wealth Money Can't Buy", "Robin Sharma", "Personal Development", (), ""),
    ("Never Split the Difference", "Chris Voss, Tahl Raz", "Business", (), ""),
    ("The Power of Self-Love", "", "Personal Development", (), ""),
    ("The Richest Man in Babylon", "George S. Clason", "Business", (), ""),
    ("Deep Work", "Cal Newport", "Personal Development", (), ""),
    ("Zero to One", "Peter Thiel, Blake Masters", "Business", (), ""),
    ("Sapiens", "Yuval Noah Harari", "History", (), ""),
    ("The Anxious Generation", "Jonathan Haidt", "Psychology", (), ""),
    ("Thinking, Fast and Slow", "Daniel Kahneman", "Psychology", (), ""),
    ("Mastery", "Robert Greene", "Personal Development", (), ""),
    ("The 7 Habits of Highly Effective People", "Stephen R. Covey", "Personal Development", ("7 habits",), ""),
    ("The Laws of Human Nature", "Robert Greene", "Psychology", (), ""),
    ("The Art of Letting Go", "", "Personal Development", (), ""),
    ("Die with Zero", "Bill Perkins", "Business", (), ""),
    ("The Courage to Be Disliked", "Ichiro Kishimi, Fumitake Koga", "Philosophy", (), ""),
    ("Can't Hurt Me", "David Goggins", "Biography", (), ""),
    ("The Mountain Is You", "Brianna Wiest", "Personal Development", (), ""),
    ("Gunahon Ka Devta", "Dharamvir Bharati", "Fiction", (), "Hindi"),
    ("Indistractable", "Nir Eyal", "Personal Development", (), ""),
    ("Man's Search for Meaning", "Viktor E. Frankl", "Philosophy", (), ""),
    ("Dopamine Nation", "Anna Lembke", "Psychology", (), ""),
    ("Ego Is the Enemy", "Ryan Holiday", "Personal Development", (), ""),
    ("Chanakya Neeti", "Chanakya", "Philosophy", (), "Hindi"),
    ("How to Win Friends and Influence People", "Dale Carnegie", "Personal Development", ("how to win friends",), ""),
    ("The Subtle Art of Not Giving a F*ck", "Mark Manson", "Personal Development", ("subtle art",), ""),
    ("The Secret", "Rhonda Byrne", "Personal Development", (), ""),
    ("Atomic Habits", "James Clear", "Personal Development", (), ""),
    ("The Power of Your Subconscious Mind", "Joseph Murphy", "Personal Development", ("power of subconscious mind",), ""),
    ("Same as Ever", "Morgan Housel", "Business", (), ""),
    ("The Psychology of Money", "Morgan Housel", "Business", (), ""),
    ("Predictably Irrational", "Dan Ariely", "Psychology", (), ""),
    ("The Millionaire Fastlane", "MJ DeMarco", "Business", (), ""),
    ("Smartphone Addiction", "", "Psychology", (), ""),
    ("Influence", "Robert B. Cialdini", "Psychology", (), ""),
    ("Surrounded by Idiots", "Thomas Erikson", "Psychology", (), ""),
    ("The 48 Laws of Power", "Robert Greene", "Personal Development", (), ""),
    ("Slow Productivity", "Cal Newport", "Personal Development", (), ""),
    ("The Let Them Theory", "Mel Robbins", "Personal Development", ("let them",), ""),
]
_KNOWN_STOP = {"the", "a", "an", "of", "for", "and", "in", "on", "to", "your", "is", "with"}
_KNOWN_NOISE = {"voxelyraa", "summary", "hindi", "urdu", "pashto", "dari", "meaning",
                "translation", "audiobook", "ebook", "book", "full", "complete"}
def _known_tokens(s):
    t = clean_meta_text(s).lower().replace("’", "").replace("'", "").replace("&", " and ")
    out = []
    for tok in re.sub(r"[^a-z0-9 ]", " ", t).split():
        if tok in _KNOWN_STOP or tok in _KNOWN_NOISE: continue
        if tok.isdigit() and tok not in ("7", "48"): continue  # track numbers / years
        out.append(tok)
    return out
def _contains_tokens(hay, needle):
    if not needle or len(needle) > len(hay): return False
    return any(hay[i:i+len(needle)] == needle for i in range(len(hay) - len(needle) + 1))
def match_known_audio(*texts):
    """Recognise a known (Voxelyraa-style) audiobook summary from its title /
    filename / ID3 tags, even with a Hindi title or track number in front.
    Longest alias wins, so 'How to Win Friends and Influence People' is not
    mistaken for 'Influence'."""
    hay = _known_tokens(" ".join(str(t or "") for t in texts))
    if not hay: return None
    joined = " ".join(str(t or "") for t in texts).lower()
    marked = any(w in joined for w in ("voxelyraa", "summary", "hindi", "urdu", "pashto"))
    best, best_len = None, 0
    for title, author, genre, aliases, language in KNOWN_AUDIO_BOOKS:
        for alias in (title,) + tuple(aliases):
            toks = _known_tokens(alias)
            if not toks or len(toks) <= best_len: continue
            if len(toks) == 1 and len(hay) > 8 and not marked: continue
            if _contains_tokens(hay, toks):
                best = {"title": title, "author": author, "genre": genre, "language": language}
                best_len = len(toks)
    return best

_PASHTO_CHARS = set("ټډړږښڼېۍګڅځ")
_URDU_CHARS = set("ٹڈڑےھہ")
_EN_STOP = {"the", "and", "of", "to", "in", "is", "for", "with", "how", "your", "you",
            "that", "this", "from", "are", "was", "will", "can", "not", "but", "have"}
_NL_STOP = {"het", "een", "van", "de", "ik", "te", "dat", "die", "op", "aan", "met",
            "voor", "zijn", "niet", "bij", "ook", "als", "maar", "om", "door"}
def _normalize_language(v):
    t = clean_meta_text(v).lower().strip(" .")
    if not t: return ""
    if t in _LANG_NAMES: return _LANG_NAMES[t]
    names = {"english": "English", "dutch": "Dutch", "nederlands": "Dutch",
             "pashto": "Pashto", "pushto": "Pashto", "urdu": "Urdu", "hindi": "Hindi",
             "dari": "Dari", "persian": "Persian", "farsi": "Persian", "arabic": "Arabic",
             "german": "German", "french": "French", "spanish": "Spanish"}
    return names.get(t, t.title() if len(t) <= 30 and t.isalpha() else "")
def detect_language(*texts):
    """Language from explicit markers, then script, then Latin words.
    Devanagari=Hindi, Pashto-specific letters=Pashto, Urdu-specific
    letters=Urdu, Latin=English (Dutch stopwords=Dutch). Generic Arabic
    script with no Pashto/Urdu-specific letter returns '' — no guessing."""
    joined = " ".join(str(t or "") for t in texts)
    low = joined.lower()
    for pat, lang in [(r"\bpashto\s+(meaning|translation|summary|audiobook)\b|\bin\s+pashto\b", "Pashto"),
                      (r"\burdu\s+(meaning|translation|summary|audiobook)\b|\bin\s+urdu\b", "Urdu"),
                      (r"\bdari\s+(meaning|translation|summary|audiobook)\b|\bin\s+dari\b", "Dari"),
                      (r"\bhindi\s+(meaning|translation|summary|audiobook)\b|\bin\s+hindi\b", "Hindi"),
                      (r"\bvoxelyraa\b", "Hindi")]:
        if re.search(pat, low): return lang
    deva = sum(1 for ch in joined if "\u0900" <= ch <= "\u097f")
    arabic = sum(1 for ch in joined if "\u0600" <= ch <= "\u06ff" or "\u0750" <= ch <= "\u077f")
    latin = sum(1 for ch in joined if ("a" <= ch.lower() <= "z") or "\u00c0" <= ch <= "\u024f")
    total = deva + arabic + latin
    if not total: return ""
    if deva >= 2 and deva >= 0.2 * total: return "Hindi"
    if arabic >= 3 and arabic >= 0.2 * total:
        pashto = sum(1 for ch in joined if ch in _PASHTO_CHARS)
        urdu = sum(1 for ch in joined if ch in _URDU_CHARS)
        if pashto and pashto >= urdu: return "Pashto"
        if urdu: return "Urdu"
        if arabic >= 0.5 * total: return ""  # Arabic script, language unsure
    if latin >= 3 and latin >= 0.4 * total:
        toks = re.findall(r"[a-z]+", low)
        en = sum(1 for t in toks if t in _EN_STOP)
        nl = sum(1 for t in toks if t in _NL_STOP)
        if nl and nl > en and (nl >= 2 or len(toks) <= 6): return "Dutch"
        return "English"
    return ""
def _english_evidence(*texts):
    toks = re.findall(r"[a-z]+", " ".join(str(t or "") for t in texts).lower())
    return sum(1 for t in toks if t in _EN_STOP) >= 1

def _smart_title_case(t):
    small = {"a", "an", "the", "and", "of", "for", "in", "on", "to", "with", "is"}
    words = t.split()
    return " ".join(w if (i and w.lower() in small) else w[:1].upper() + w[1:].lower()
                    for i, w in enumerate(words))
def _clean_book_title(s):
    t = clean_meta_text(s).replace("_", " ")
    t = re.sub(r"(?i)\.(pdf|epub|mp3|m4a|m4b|ogg|wav|aac|flac|docx|txt|mobi|azw3)$", "", t).strip()
    toks = t.split()
    if len(toks) >= 5 and sum(1 for w in toks if len(w) == 1) >= 0.6 * len(toks):
        t = "".join(toks)  # "T h e" spaced-letter garble
    t = re.sub(r"^\s*0\d{2}\s+", "", t)                    # 013 track number
    t = re.sub(r"^\s*\d{1,3}\s*[-._)]\s+", "", t)          # 01 - / 1. track number
    t = re.sub(r"(?i)\bvoxelyraa\b", " ", t)
    t = re.sub(r"(?i)[\[(][^\])]*(pdf|epub|summary|audiobook|hindi|urdu|pashto|ebook)[^\])]*[\])]", " ", t)
    for _ in range(3):
        t2 = re.sub(r"(?i)[\s\-–—:|]+(hindi|urdu|pashto|dari|english)?\s*"
                    r"(summary|meaning|translation|audiobook|ebook|free download|download)\s*$", "", t)
        if t2 == t: break
        t = t2
    t = re.sub(r"\s+", " ", t).strip(" -–—:|.,")
    if t and re.search(r"[A-Za-z]", t) and not re.search(r"[\u0900-\u097f\u0600-\u06ff]", t) \
            and (t.isupper() or t.islower()):
        t = _smart_title_case(t)
    return t
def _clean_author(s):
    t = clean_meta_text(s)
    t = re.sub(r"(?i)^by\s+", "", t)
    t = re.sub(r"(?i)\bvoxelyraa\b.*$", "", t).strip(" -–—:|.,")
    if t.lower() in ("unknown", "unknown author", "author", "narrator", "audiobook", ""):
        return ""
    if t.count(",") == 1:
        last, first = [p.strip() for p in t.split(",")]
        if len(last.split()) == 1 and 1 <= len(first.split()) <= 2 and last.isalpha():
            t = f"{first} {last}"  # "Kahneman, Daniel" -> "Daniel Kahneman"
    if t and re.search(r"[A-Za-z]", t) and (t.isupper() or t.islower()):
        t = _smart_title_case(t)
    return t
def _filename_title_author(fn):
    base = os.path.splitext(os.path.basename(fn or ""))[0].replace("_", " ")
    m = re.match(r"^(.+?)\s+by\s+([A-Za-z][\w.'’ -]{2,60})$", clean_meta_text(base))
    if m and not re.search(r"(?i)summary|audiobook|voxelyraa", m.group(2)):
        return _clean_book_title(m.group(1)), _clean_author(m.group(2))
    return _clean_book_title(base), ""
def _is_garbled(s):
    t = str(s or "")
    if "\ufffd" in t or re.search(r"Ã[\x80-\xbf]|â€|Ð.|Ñ.", t): return True
    letters = sum(1 for ch in t if ch.isalpha())
    if t.strip() and not letters: return True
    symbols = sum(1 for ch in t if not ch.isalnum() and not ch.isspace()
                  and unicodedata.category(ch)[0] != "M")
    if letters and symbols > max(4, letters * 0.6): return True
    toks = t.split()
    if len(toks) >= 5 and sum(1 for w in toks if len(w) == 1) >= 0.6 * len(toks): return True
    return False
_UNKNOWN_VALUES = {"unknown", "unknown author", "unknown title", "untitled", "untitled book",
                   "no title", "book", "ebook", "audiobook", "document", "scan", "other",
                   "general", "misc", "miscellaneous", "n/a", "na", "none", "null"}
def _is_weak_value(field, value):
    v = clean_meta_text(value)
    if not v: return True
    low = v.lower().strip(" ._-")
    if low in _UNKNOWN_VALUES or _is_garbled(v): return True
    if "voxelyraa" in low: return True
    if field == "title":
        if re.search(r"(?i)\.(pdf|epub|mp3|m4a|docx|txt)$", v): return True
        if "_" in v and " " not in v: return True
        if re.match(r"^\s*(0\d{2}\s+|\d{1,3}\s*[-._)]\s+)", v): return True
        if re.search(r"(?i)\b(hindi|urdu|pashto|dari)\s+(summary|meaning|translation)\b", v): return True
    if field == "author" and low in ("narrator", "various", "various authors"): return True
    if field == "year":
        return not (re.fullmatch(r"\d{4}", v) and 1000 <= int(v) <= 2100)
    if field == "isbn":
        d = re.sub(r"[^0-9Xx]", "", v)
        return len(d) not in (10, 13)
    return False
def _normalize_genre(s):
    t = clean_meta_text(s)
    if not t or _is_weak_value("genre", t): return ""
    shelf = suggest_shelf(t)
    if shelf: return shelf
    if re.search(r"(?i)self[ -]?help", t): return "Personal Development"
    if len(t) <= 40 and not re.search(r"\d{4}", t):
        return t.title() if t.islower() or t.isupper() else t
    return ""

def _organize_context(c, r):
    """Read-only facts about one book: file metadata, embedded cover,
    recognised known audiobook, detected language. Used by preview (to
    propose) and apply (to revalidate) so both judge by the same rules."""
    fmt = (r["format"] or "").lower()
    path = book_file_path(r)
    exists = bool(r["stored_name"]) and os.path.isfile(path)
    size = os.path.getsize(path) if exists else 0
    raw, meta, embedded, embedded_source = b"", {}, None, ""
    content_sample = (r["content_text"] or "")[:20000]
    notes = []
    if exists:
        try:
            cap = 20 * 1024 * 1024 if fmt in AUDIO_EXTS else \
                  3 * 1024 * 1024 if (fmt == "pdf" and size > 60 * 1024 * 1024) else \
                  0 if (fmt == "epub" and size > 80 * 1024 * 1024) else size
            if cap:
                with open(path, "rb") as fh: raw = fh.read(cap)
            if fmt == "epub" and raw:
                meta, chapters, embedded = epub_parse(raw)
                embedded_source = "epub" if embedded else ""
                if not content_sample:
                    content_sample = " ".join(strip_tags(ch["html"]) for ch in chapters)[:20000]
            elif fmt == "pdf" and raw:
                meta, text = pdf_info_text(raw)
                if not content_sample: content_sample = text[:20000]
                if size <= 60 * 1024 * 1024:
                    embedded = pdf_embedded_cover(raw)
                    embedded_source = "pdf-image" if embedded else ""
            elif fmt == "docx" and raw:
                meta, paras = docx_parse(raw)
                if not content_sample: content_sample = "\n".join(paras)[:20000]
            elif fmt == "txt" and raw:
                if not content_sample: content_sample = raw.decode("utf-8", "ignore")[:20000]
            elif fmt in AUDIO_EXTS and raw:
                meta = id3_meta(raw)
                embedded = id3_apic_cover(raw)
                embedded_source = "id3" if embedded else ""
            elif fmt in ("mobi", "azw3") and raw:
                t = mobi_title(raw)
                if t: meta = {"title": t}
        except Exception:
            meta, embedded = {}, None
            notes.append("The book file could not be read for details; only library information was used.")
    elif r["stored_name"]:
        notes.append("The book file is missing from the library folder; only library information was used.")
    meta = {k: clean_meta_text(v) for k, v in (meta or {}).items() if clean_meta_text(v)}
    filename_title, filename_author = _filename_title_author(r["file_name"] or "")
    is_audio = fmt in AUDIO_EXTS
    known = match_known_audio(r["title"], r["file_name"], meta.get("title"),
                              meta.get("description")) if is_audio else None
    thinking = _contains_tokens(
        _known_tokens(" ".join([r["title"] or "", r["file_name"] or "", meta.get("title") or ""])),
        _known_tokens("Thinking with Type"))
    strong_language = detect_language(r["title"], r["file_name"], meta.get("title"),
                                      meta.get("description") if is_audio else "")
    content_language = detect_language(content_sample) if content_sample else ""
    detected = strong_language or content_language
    if known and known.get("language") and detected in ("", "English"):
        detected = known["language"]
    if not detected:
        detected = _normalize_language(meta.get("language"))
    return {"format": fmt, "is_audio": is_audio, "file_exists": exists, "meta": meta,
            "meta_title": _clean_book_title(meta.get("title")),
            "meta_author": _clean_author(meta.get("author")),
            "filename_title": filename_title, "filename_author": filename_author,
            "embedded_cover": embedded, "embedded_source": embedded_source,
            "known": known, "thinking_with_type": thinking,
            "strong_language": strong_language, "detected_language": detected,
            "english_evidence": bool(known or thinking or strong_language == "English"
                                     or _english_evidence(r["title"], meta.get("title"),
                                                          content_sample[:4000])),
            "notes": notes}
def _organize_change_allowed(field, current, proposed, ctx):
    if not proposed or clean_meta_text(proposed) == clean_meta_text(current):
        return False
    if _is_weak_value(field, current):
        return True
    known = ctx.get("known")
    if field == "title" and known and \
            _known_tokens(proposed) == _known_tokens(known["title"]):
        return True  # known-audio canonical title exception
    if field == "genre" and ctx.get("thinking_with_type") and proposed == "Design" and \
            clean_meta_text(current).lower() in ("art", "typography", "graphic design", "graphic arts"):
        return True
    if field == "language":
        cur, prop = _normalize_language(current), _normalize_language(proposed)
        if cur == "Dutch" and prop == "English" and ctx.get("english_evidence"):
            return True  # Dutch was wrong: English title/content
        if known and known.get("language") == prop and cur in ("English", "Dutch"):
            return True
        script_langs = ("Hindi", "Pashto", "Urdu", "Dari")
        if prop in script_langs and cur in ("English", "Dutch"):
            return prop in (ctx.get("detected_language"), ctx.get("strong_language"))
        if prop in script_langs and cur in script_langs:
            return prop == ctx.get("strong_language")
    return False
def _cover_url_allowed(url):
    host = (urlparse(url or "").hostname or "").lower()
    return (url or "").startswith("https://") and (
        host == "covers.openlibrary.org" or host == "books.google.com" or
        host == "books.googleapis.com" or host.endswith(".googleusercontent.com"))

def organize_preview(c, book_id):
    """Plan for one book. Reads only — no DB writes, no files, no backup."""
    r = c.execute("SELECT * FROM books WHERE id=?", (book_id,)).fetchone()
    if not r: raise ApiError(404, "Book not found.")
    ctx = _organize_context(c, r)
    meta, known, notes = ctx["meta"], ctx["known"], list(ctx["notes"])
    cur = {f: clean_meta_text(r[f]) for f in
           ("title", "author", "publisher", "year", "isbn", "language", "genre", "description")}
    if known:
        notes.append(f"Known audiobook recognised: {known['title']}.")
    # --- metadata candidate: top match only, and only when the score is strong
    search_title = (known["title"] if known else
                    cur["title"] if not _is_weak_value("title", cur["title"]) else
                    ctx["meta_title"] if not _is_weak_value("title", ctx["meta_title"]) else
                    ctx["filename_title"])
    search_author = (known["author"] if known and known["author"] else
                     cur["author"] if not _is_weak_value("author", cur["author"]) else
                     ctx["meta_author"] or ctx["filename_author"])
    search_isbn = cur["isbn"] if not _is_weak_value("isbn", cur["isbn"]) else meta.get("isbn", "")
    candidate = None
    # Already-complete books need no online search (bulk organize stays fast
    # offline): every field decent, cover present, no known-title rename, no
    # wrong-language fix and no Thinking-with-Type section change pending.
    _complete = ((not known or cur["title"] == known["title"])
                 and (not ctx["thinking_with_type"] or cur["genre"] == "Design")
                 and all(not _is_weak_value(f, cur[f]) for f in cur)
                 and bool(r["cover_name"])
                 and os.path.isfile(os.path.join(FILES_DIR, r["cover_name"]))
                 and not (_normalize_language(cur["language"]) == "Dutch"
                          and ctx["detected_language"] == "English")
                 and ctx["detected_language"] in ("", _normalize_language(cur["language"])))
    if _complete:
        pass
    elif search_title and not _is_weak_value("title", search_title):
        try:
            result = metadata_search(c, search_title, search_author, search_isbn)
            top = (result.get("candidates") or [None])[0]
            if top:
                score = _meta_score(normalize_search_title(search_title), search_author, top)
                if search_isbn and top.get("isbn") and \
                        re.sub(r"[^0-9Xx]", "", top["isbn"]) == re.sub(r"[^0-9Xx]", "", search_isbn):
                    score = max(score, 120)
                if re.search(r"(?i)summary|workbook|study guide|analysis of", top.get("title") or "") \
                        and not re.search(r"(?i)summary|workbook", search_title):
                    score = 0  # a summary edition is not the book itself
                if score >= 60:
                    candidate = top
                    notes.append(f"Metadata match: {clean_meta_text(top.get('title'))}"
                                 f" ({top.get('source') or 'metadata'}).")
            if not candidate:
                notes.append("No strong metadata match found; only file information was used.")
        except Exception:
            notes.append("Metadata search was not available; only file information was used.")
    cand = candidate or {}
    proposed = {}
    # title / author: known canonical, then strong candidate, then file
    # metadata, then the cleaned filename
    proposed["title"] = (known["title"] if known else
                         _clean_book_title(cand.get("title")) or ctx["meta_title"]
                         or ctx["filename_title"])
    proposed["author"] = ((known["author"] if known and known["author"] else "") or
                          ("Ellen Lupton" if ctx["thinking_with_type"] else "") or
                          _clean_author(cand.get("author")) or ctx["meta_author"]
                          or ctx["filename_author"])
    proposed["publisher"] = clean_meta_text(cand.get("publisher")) or clean_meta_text(meta.get("publisher"))
    year = clean_meta_text(cand.get("year")) or clean_meta_text(meta.get("year"))
    proposed["year"] = year[:4] if re.match(r"\d{4}", year or "") else ""
    isbn = re.sub(r"[^0-9Xx]", "", clean_meta_text(cand.get("isbn")) or clean_meta_text(meta.get("isbn")))
    proposed["isbn"] = isbn if len(isbn) in (10, 13) else ""
    # description: original Hindi title wins over a candidate description
    hindi_original = bool(known and re.search(r"[\u0900-\u097f]", cur["title"] or "")
                          and clean_meta_text(cur["title"]) != known["title"])
    if hindi_original and _is_weak_value("description", cur["description"]):
        proposed["description"] = f"Original title: {cur['title']}"
        notes.append("Original Hindi title will be kept in the description.")
    elif hindi_original and not _is_weak_value("description", cur["description"]):
        proposed["description"] = ""
        notes.append("Description already written, so the original Hindi title stays only in the filename.")
    else:
        desc = clean_meta_text(cand.get("description"))
        if not desc and not ctx["is_audio"]:
            desc = clean_meta_text(meta.get("description"))
        proposed["description"] = desc[:1500] if not _is_weak_value("description", desc) else ""
    # genre / section
    genre = (known["genre"] if known else
             "Design" if ctx["thinking_with_type"] else
             _normalize_genre(cand.get("genre")) or _normalize_genre(meta.get("genre")))
    if not genre:
        genre = suggest_shelf(cur["genre"], proposed["title"] or cur["title"],
                              proposed["author"] or cur["author"],
                              " ".join(cand.get("subjects") or []), r["file_name"]) or ""
    proposed["genre"] = genre
    # language: script/marker detection first; candidate language only as a
    # fallback, and never Dutch over an English book
    language = ctx["detected_language"]
    if not language:
        language = _normalize_language(cand.get("language"))
    if language == "Dutch" and ctx["english_evidence"]:
        language = "English"
    proposed["language"] = language
    if _normalize_language(cur["language"]) == "Dutch" and language == "English":
        notes.append("Language was Dutch, but the title/content is English — fixing to English.")
    changes = {}
    for field in ("title", "author", "publisher", "year", "isbn", "language", "genre", "description"):
        val = clean_meta_text(proposed.get(field))
        if val and _organize_change_allowed(field, cur[field], val, ctx):
            changes[field] = val
    # --- shelves (add-only)
    book_shelves = [x["name"] for x in c.execute(
        "SELECT s.name FROM shelves s JOIN book_shelves bs ON bs.shelf_id=s.id WHERE bs.book_id=?",
        (book_id,))]
    shelf_names = {x["name"] for x in c.execute("SELECT name FROM shelves")}
    topic = suggest_shelf(changes.get("genre") or cur["genre"],
                          changes.get("title") or cur["title"],
                          changes.get("author") or cur["author"],
                          " ".join(cand.get("subjects") or []), r["file_name"])
    shelves_add = []
    for name in [topic, changes.get("genre"), *(cand.get("shelves") or []),
                 "Audiobooks" if ctx["is_audio"] else None]:
        name = clean_meta_text(name)
        if not name or name in book_shelves or name in shelves_add: continue
        if name in shelf_names or name in {n for n, _ in SHELF_RULES} or name == "Audiobooks" \
                or name == changes.get("genre"):
            shelves_add.append(name)
    # --- cover: existing kept, then embedded, library copy, online, pdf page
    cover = {"kind": "none", "url": "", "book_id": None}
    existing_cover = bool(r["cover_name"]) and os.path.isfile(os.path.join(FILES_DIR, r["cover_name"]))
    if existing_cover:
        notes.append("Existing cover kept.")
    elif ctx["embedded_cover"]:
        cover["kind"] = "embedded"
        notes.append("Cover found inside the book file.")
    elif cand.get("cover_book_id") and int(cand["cover_book_id"]) != int(book_id) and \
            (lambda src: bool(src and src["cover_name"] and
                              os.path.isfile(os.path.join(FILES_DIR, src["cover_name"]))))(
                c.execute("SELECT cover_name FROM books WHERE id=?",
                          (int(cand["cover_book_id"]),)).fetchone()):
        cover = {"kind": "library", "url": "", "book_id": int(cand["cover_book_id"])}
        notes.append("Cover will be copied from another copy in your library.")
    elif cand.get("cover_url") and _cover_url_allowed(cand["cover_url"]):
        cover = {"kind": "url", "url": cand["cover_url"], "book_id": None}
        notes.append("Real book cover found online.")
    elif ctx["format"] == "pdf":
        cover["kind"] = "pdf-page"
        notes.append("Cover will be made from the first PDF page by the app.")
    else:
        notes.append("No cover found for this book.")
    skip_reason = ""
    if not changes and not shelves_add and cover["kind"] == "none":
        skip_reason = "Already organized — nothing to change."
    return {"id": int(book_id), "current_title": cur["title"], "changes": changes,
            "cover": cover, "shelves_add": shelves_add, "notes": notes,
            "skip_reason": skip_reason}

def organize_apply(c, book_id, plan):
    """Apply an approved preview plan, revalidating every item against the
    book as it is now. Add-only shelves, existing cover kept, never deletes."""
    r = c.execute("SELECT * FROM books WHERE id=?", (book_id,)).fetchone()
    if not r: raise ApiError(404, "Book not found.")
    if not isinstance(plan, dict):
        raise ApiError(400, "Preview plan is missing. Run Auto-Organize preview first.")
    if plan.get("id") is not None and int(plan["id"]) != int(book_id):
        raise ApiError(400, "Preview plan does not match this book.")
    ctx = _organize_context(c, r)
    cur = {f: clean_meta_text(r[f]) for f in
           ("title", "author", "publisher", "year", "isbn", "language", "genre", "description")}
    original_title = cur["title"]
    changed, skipped = [], []
    plan_changes = plan.get("changes") if isinstance(plan.get("changes"), dict) else {}
    title_became_canonical = False
    for field in ("title", "author", "publisher", "year", "isbn", "language", "genre", "description"):
        if field not in plan_changes: continue
        raw_val = plan_changes.get(field)
        if field == "title": val = _clean_book_title(raw_val)
        elif field == "author": val = _clean_author(raw_val)
        elif field == "language": val = _normalize_language(raw_val)
        elif field == "genre": val = _normalize_genre(raw_val)
        elif field == "year":
            val = clean_meta_text(raw_val)[:4]
            if not re.fullmatch(r"\d{4}", val or ""): val = ""
        elif field == "isbn":
            val = re.sub(r"[^0-9Xx]", "", clean_meta_text(raw_val))
            if len(val) not in (10, 13): val = ""
        elif field == "description": val = clean_meta_text(raw_val)[:2000]
        else: val = clean_meta_text(raw_val)[:200]
        if not val or _is_weak_value(field, val):
            skipped.append(f"{field}: proposed value was not usable"); continue
        if clean_meta_text(val) == cur[field]:
            skipped.append(f"{field}: already set"); continue
        if not _organize_change_allowed(field, cur[field], val, ctx):
            skipped.append(f"{field}: kept existing value"); continue
        c.execute(f"UPDATE books SET {field}=? WHERE id=?", (val, book_id))
        cur[field] = val; changed.append(field)
        if field == "title" and ctx["known"] and \
                _known_tokens(val) == _known_tokens(ctx["known"]["title"]):
            title_became_canonical = True
    # Original Hindi title must survive a canonical rename even if the plan
    # (or an older preview) forgot the description change.
    if title_became_canonical and re.search(r"[\u0900-\u097f]", original_title or "") \
            and _is_weak_value("description", cur["description"]):
        val = f"Original title: {original_title}"
        c.execute("UPDATE books SET description=? WHERE id=?", (val, book_id))
        cur["description"] = val
        if "description" not in changed: changed.append("description")
    # shelves: add-only, known shelf names / this book's genre only
    shelf_names = {x["name"] for x in c.execute("SELECT name FROM shelves")}
    allowed_shelves = shelf_names | {n for n, _ in SHELF_RULES} | {"Audiobooks", cur["genre"]}
    book_shelves = {x["name"] for x in c.execute(
        "SELECT s.name FROM shelves s JOIN book_shelves bs ON bs.shelf_id=s.id WHERE bs.book_id=?",
        (book_id,))}
    for name in plan.get("shelves_add") or []:
        name = clean_meta_text(name)[:60]
        if not name or name not in allowed_shelves:
            skipped.append(f"shelf {name or '?'}: not a known shelf"); continue
        if name in book_shelves:
            skipped.append(f"shelf:{name}: already there"); continue
        color = "#e879f9" if name == "Design" else "#14b8a6" if name == "Audiobooks" else "#7c5cff"
        c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)",
                  (name, color, now_iso()))
        s = c.execute("SELECT id FROM shelves WHERE name=?", (name,)).fetchone()
        if s:
            c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)", (book_id, s["id"]))
            book_shelves.add(name); changed.append(f"shelf:{name}")
    # cover: never overwrite an existing cover file, never delete one
    cover = plan.get("cover") if isinstance(plan.get("cover"), dict) else {}
    kind = cover.get("kind") or "none"
    fresh = c.execute("SELECT cover_name FROM books WHERE id=?", (book_id,)).fetchone()
    has_cover = bool(fresh["cover_name"]) and os.path.isfile(os.path.join(FILES_DIR, fresh["cover_name"]))
    if kind != "none" and has_cover:
        skipped.append("cover: existing cover kept")
    elif kind == "embedded":
        emb = ctx["embedded_cover"]
        if emb:
            cn = f"cover_{secrets.token_hex(6)}{emb[1]}"
            with open(os.path.join(FILES_DIR, cn), "wb") as fh: fh.write(emb[0])
            c.execute("UPDATE books SET cover_name=?, cover_source=? WHERE id=?",
                      (cn, ctx["embedded_source"] or "embedded", book_id))
            changed.append("cover")
        else:
            skipped.append("cover: no embedded cover found in the file")
    elif kind == "library":
        src = None
        try:
            src_id = int(cover.get("book_id") or 0)
            if src_id and src_id != int(book_id):
                src = c.execute("SELECT cover_name FROM books WHERE id=?", (src_id,)).fetchone()
        except Exception:
            src = None
        if src and src["cover_name"] and os.path.isfile(os.path.join(FILES_DIR, src["cover_name"])):
            sp = os.path.join(FILES_DIR, src["cover_name"])
            cn = f"cover_{secrets.token_hex(6)}{os.path.splitext(sp)[1] or '.jpg'}"
            with open(sp, "rb") as fh: raw = fh.read()
            with open(os.path.join(FILES_DIR, cn), "wb") as fh: fh.write(raw)
            c.execute("UPDATE books SET cover_name=?, cover_source='library' WHERE id=?", (cn, book_id))
            changed.append("cover")
        else:
            skipped.append("cover: library cover copy not available")
    elif kind == "url":
        try:
            raw = download_cover_url(cover.get("url") or "")
            ext = ".png" if raw[:4] == b"\x89PNG" else ".webp" if raw[:4] == b"RIFF" else ".jpg"
            cn = f"cover_{secrets.token_hex(6)}{ext}"
            with open(os.path.join(FILES_DIR, cn), "wb") as fh: fh.write(raw)
            c.execute("UPDATE books SET cover_name=?, cover_source='online' WHERE id=?", (cn, book_id))
            changed.append("cover")
        except Exception as e:
            skipped.append(f"cover: online cover could not be downloaded ({getattr(e, 'msg', e)})")
    elif kind == "pdf-page":
        # Explicit organize = retry a previously failed page render: clear
        # the 'failed' marker so the client's pdf.js backfill tries again.
        src_row = c.execute("SELECT cover_source FROM books WHERE id=?", (book_id,)).fetchone()
        if src_row and src_row["cover_source"] == "failed":
            c.execute("UPDATE books SET cover_source='' WHERE id=?", (book_id,))
            changed.append("cover")
        skipped.append("cover: first PDF page will be rendered by the app")
    elif kind != "none":
        skipped.append(f"cover: unknown cover kind {kind}")
    if changed:
        log_activity(c, f"Auto-organized “{cur['title']}”")
    c.commit()
    r2 = c.execute("SELECT * FROM books WHERE id=?", (book_id,)).fetchone()
    return {"book": book_dict(c, r2), "changed": changed, "skipped": skipped}

# ---------- resumable Auto-Organize job (1,000+ books) ----------
# State lives in SQLite, so closing the app / restarting the computer does
# not lose progress: books already marked done are skipped on the next run
# unless the user explicitly starts again with restart=True. The client
# drives the job in small steps (limit <= 20) so it can show progress and
# pause/cancel between chunks; each book uses the same preview -> apply
# path as single-book Auto-Organize, and is marked done even when nothing
# needed changing.
def _ensure_job_tables(c):
    c.executescript("""
        CREATE TABLE IF NOT EXISTS organize_state(book_id INTEGER PRIMARY KEY,
          status TEXT DEFAULT 'pending', updated_at TEXT DEFAULT '', changes TEXT DEFAULT '[]');
        CREATE TABLE IF NOT EXISTS organize_job(id INTEGER PRIMARY KEY CHECK(id=1),
          status TEXT DEFAULT 'idle', total INTEGER DEFAULT 0, done INTEGER DEFAULT 0,
          failed INTEGER DEFAULT 0, started TEXT DEFAULT '', updated TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS summary_jobs(book_id INTEGER PRIMARY KEY,
          mode TEXT DEFAULT 'extractive', status TEXT DEFAULT 'idle',
          total_chunks INTEGER DEFAULT 0, done_chunks INTEGER DEFAULT 0,
          chunk_summaries TEXT DEFAULT '[]', final_text TEXT DEFAULT '',
          error TEXT DEFAULT '', updated TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS saved_summaries(id INTEGER PRIMARY KEY,
          book_id INTEGER, mode TEXT DEFAULT 'extractive', text TEXT DEFAULT '',
          created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '',
          UNIQUE(book_id, mode));
        """)
def _organize_counts(c):
    total = c.execute("SELECT COUNT(*) n FROM books").fetchone()["n"]
    row = c.execute("""SELECT
        SUM(CASE WHEN s.status='done' THEN 1 ELSE 0 END) done,
        SUM(CASE WHEN s.status='failed' THEN 1 ELSE 0 END) failed
        FROM books b LEFT JOIN organize_state s ON s.book_id=b.id""").fetchone()
    return int(total or 0), int(row["done"] or 0), int(row["failed"] or 0)
def _organize_job_row(c):
    _ensure_job_tables(c)
    r = c.execute("SELECT * FROM organize_job WHERE id=1").fetchone()
    if not r:
        c.execute("INSERT INTO organize_job(id,status,updated) VALUES(1,'idle',?)", (now_iso(),))
        c.commit()
        r = c.execute("SELECT * FROM organize_job WHERE id=1").fetchone()
    return r
def organize_job_dict(c):
    r = _organize_job_row(c)
    total, done, failed = _organize_counts(c)
    remaining = max(0, total - done)
    status = r["status"] or "idle"
    if status in ("running", "paused") and total and remaining == 0:
        status = "done"
    return {"status": status, "total": total, "done": done, "failed": failed,
            "remaining": remaining,
            "percent": round(done * 100.0 / total, 1) if total else 100.0,
            "started": r["started"] or "", "updated": r["updated"] or ""}
def _organize_job_save(c, status=None, started=None):
    r = _organize_job_row(c)
    total, done, failed = _organize_counts(c)
    c.execute("""UPDATE organize_job SET status=?, total=?, done=?, failed=?,
                 started=?, updated=? WHERE id=1""",
              (status or r["status"] or "idle", total, done, failed,
               r["started"] or "" if started is None else started, now_iso()))
    c.commit()
    return organize_job_dict(c)
def organize_job_start(c, restart=False):
    _organize_job_row(c)
    if restart:
        c.execute("DELETE FROM organize_state"); c.commit()
    job = organize_job_dict(c)
    started = now_iso() if restart or job["status"] in ("idle", "done", "cancelled") \
        else (job["started"] or now_iso())
    status = "done" if job["total"] and job["remaining"] == 0 else "running"
    if not job["total"]:
        status = "done"
    job = _organize_job_save(c, status=status, started=started)
    return {"job": job, "remaining": job["remaining"], "percent": job["percent"]}
def organize_job_control(c, action):
    job = organize_job_dict(c)
    if action == "pause":
        status = "paused" if job["status"] == "running" else job["status"]
    elif action == "cancel":
        status = job["status"] if job["status"] == "done" else "cancelled"
    elif action == "resume":
        status = "done" if job["remaining"] == 0 and job["total"] else "running"
    else:
        raise ApiError(400, "Unknown organize job action.")
    job = _organize_job_save(c, status=status,
                             started=job["started"] or now_iso())
    return {"job": job, "remaining": job["remaining"], "percent": job["percent"]}
def organize_job_step(c, limit=5):
    try: limit = int(limit)
    except Exception: limit = 5
    limit = max(1, min(20, limit))
    job = organize_job_dict(c)
    results = []
    if job["status"] == "running":
        rows = c.execute("""SELECT b.id FROM books b
            LEFT JOIN organize_state s ON s.book_id=b.id
            WHERE s.book_id IS NULL OR s.status IN ('pending','failed')
            ORDER BY CASE WHEN s.status='failed' THEN 1 ELSE 0 END, b.id
            LIMIT ?""", (limit,)).fetchall()
        for row in rows:
            bid = int(row["id"])
            try:
                plan = organize_preview(c, bid)
                applied = organize_apply(c, bid, plan)
                changes = list(applied.get("changed") or [])
                status = "done"  # done even when nothing needed changing
            except Exception as e:
                changes = [f"error: {getattr(e, 'msg', e)}"]
                status = "failed"
            c.execute("""INSERT INTO organize_state(book_id,status,updated_at,changes)
                         VALUES(?,?,?,?)
                         ON CONFLICT(book_id) DO UPDATE SET status=excluded.status,
                           updated_at=excluded.updated_at, changes=excluded.changes""",
                      (bid, status, now_iso(), json.dumps(changes)))
            c.commit()  # every book is saved before the next: crash-safe
            results.append({"id": bid, "status": status, "changes": changes})
        job = organize_job_dict(c)
        status = "done" if job["remaining"] == 0 else "running"
        job = _organize_job_save(c, status=status)
    return {"job": job, "remaining": job["remaining"], "percent": job["percent"],
            "processed": [r["id"] for r in results], "results": results}

# ---------- AI summary settings (key stays on this computer only) ----------
# The API key lives in data/ai_settings.json (chmod 600), never in the
# database, settings table, backup zip, transfer file or any API response
# (only a masked form is returned). Backups zip only lumen.db + data/files,
# and make_backup also explicitly skips a stray ai_settings.json.
AI_PROVIDERS = ("gemini", "openai", "local")
_AI_DEFAULTS = {
    "gemini": {"model": "gemini-2.0-flash",
               "base_url": "https://generativelanguage.googleapis.com"},
    "openai": {"model": "gpt-4o-mini", "base_url": "https://api.openai.com/v1"},
    "local": {"model": "", "base_url": "http://127.0.0.1:11434/v1"},
}
def _ai_settings_path():
    return os.environ.get("LUMEN_AI_SETTINGS_PATH") or \
        os.path.join(DATA_DIR, "ai_settings.json")
def ai_settings_load():
    s = {"provider": "local", "model": "", "base_url": "", "api_key": ""}
    try:
        with open(_ai_settings_path(), encoding="utf-8") as fh:
            raw = json.load(fh)
        if isinstance(raw, dict):
            for k in s:
                if isinstance(raw.get(k), str): s[k] = raw[k].strip()
        if s.get("api_key"):
            try: os.chmod(_ai_settings_path(), 0o600)
            except OSError: pass
    except Exception:
        pass
    if s["provider"] not in AI_PROVIDERS: s["provider"] = "local"
    if s["provider"] == "local": s["api_key"] = ""
    return s
def ai_settings_public(s=None):
    s = s or ai_settings_load()
    key = s.get("api_key") or ""
    return {"provider": s["provider"], "model": s.get("model") or "",
            "base_url": s.get("base_url") or "",
            "api_key": "", "has_api_key": bool(key),
            "api_key_masked": ("••••" + key[-4:]) if len(key) >= 4 else
                              ("••••" if key else "")}
def ai_settings_save(data):
    data = data if isinstance(data, dict) else {}
    s = ai_settings_load()
    provider = str(data.get("provider") or s["provider"]).strip().lower()
    if provider not in AI_PROVIDERS:
        raise ApiError(400, "Choose Gemini, OpenAI, or a local AI (Ollama / LM Studio).")
    s["provider"] = provider
    if "model" in data:
        s["model"] = str(data.get("model") or "").strip()[:200]
    if "base_url" in data:
        base = str(data.get("base_url") or "").strip().rstrip("/")[:500]
        if base:
            p = urlparse(base)
            if p.scheme not in ("http", "https") or not p.netloc:
                raise ApiError(400, "The AI address must start with http:// or https://.")
        s["base_url"] = base
    if data.get("clear_api_key"):
        s["api_key"] = ""
    elif "api_key" in data:
        key = str(data.get("api_key") or "").strip()
        # Blank or the masked placeholder means "keep the saved key".
        if key and "•" not in key and set(key) != {"*"}:
            s["api_key"] = key[:500]
    if provider == "local":
        s["api_key"] = ""  # local AI on this computer needs no key
    path = _ai_settings_path()
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(s, fh)
    except Exception:
        try: os.remove(tmp)
        except OSError: pass
        raise
    os.replace(tmp, path)
    try: os.chmod(path, 0o600)
    except OSError: pass
    return ai_settings_public(s)
def _ai_effective(data=None, force_local=False):
    """Saved settings merged with an optional unsaved override (test-before-
    save), with provider defaults filled in. Env base-URL overrides exist
    for tests / self-hosted gateways: LUMEN_AI_BASE_URL (OpenAI/local),
    LUMEN_GEMINI_BASE_URL (Gemini)."""
    s = ai_settings_load()
    if isinstance(data, dict):
        for k in ("provider", "model", "base_url"):
            if data.get(k):
                s[k] = str(data[k]).strip()
        key = str(data.get("api_key") or "").strip()
        if key and "•" not in key and set(key) != {"*"}:
            s["api_key"] = key
    if force_local:
        keep_base = s["base_url"] if s["provider"] == "local" else ""
        keep_model = s["model"] if s["provider"] == "local" else ""
        s = {"provider": "local", "model": keep_model,
             "base_url": keep_base, "api_key": ""}
    if s["provider"] not in AI_PROVIDERS: s["provider"] = "local"
    d = _AI_DEFAULTS[s["provider"]]
    s["model"] = s.get("model") or d["model"]
    s["base_url"] = (s.get("base_url") or d["base_url"]).rstrip("/")
    env_base = os.environ.get("LUMEN_GEMINI_BASE_URL") if s["provider"] == "gemini" \
        else os.environ.get("LUMEN_AI_BASE_URL")
    if env_base: s["base_url"] = env_base.rstrip("/")
    if s["provider"] == "local": s["api_key"] = ""
    return s
def _ai_http_json(url, payload, headers, timeout, key=""):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", "replace") or "{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:400]
        if key: detail = detail.replace(key, "***")
        raise ApiError(400, f"The AI service refused the request (HTTP {e.code}). "
                            f"Check the model name and API key. {detail}".strip())
    except Exception as e:
        raise ApiError(400, "Could not reach the AI service. Check your internet, "
                            "or that Ollama / LM Studio is running on this computer, "
                            f"then try again. ({e})")
def ai_call(prompt, settings=None, timeout=90):
    """One prompt -> text. Gemini generateContent, or OpenAI-compatible
    /chat/completions (OpenAI, Ollama, LM Studio and friends)."""
    s = settings or _ai_effective()
    provider, model, base, key = s["provider"], s["model"], s["base_url"], s.get("api_key") or ""
    if not model:
        raise ApiError(400, "Write the AI model name first (for example the model "
                            "you downloaded in Ollama or LM Studio).")
    host = (urlparse(base).hostname or "").lower()
    if provider in ("gemini", "openai") and not key and host not in ("127.0.0.1", "localhost"):
        raise ApiError(400, "Online AI needs your API key (Settings → "
                            "Online AI). The key is optional: Offline AI "
                            "and Offline extractive work without any key.")
    if provider == "gemini":
        url = f"{base}/v1beta/models/{urlquote(model, safe='-._')}:generateContent"
        payload = {"contents": [{"parts": [{"text": prompt}]}],
                   "generationConfig": {"temperature": 0.3, "maxOutputTokens": 8192}}
        headers = {"x-goog-api-key": key} if key else {}
        data = _ai_http_json(url, payload, headers, timeout, key)
        parts = (((data.get("candidates") or [{}])[0].get("content") or {})
                 .get("parts") or [])
        text = "".join(p.get("text") or "" for p in parts if isinstance(p, dict)).strip()
    else:
        url = base if base.endswith("/chat/completions") else base + "/chat/completions"
        payload = {"model": model, "temperature": 0.3,
                   "messages": [{"role": "user", "content": prompt}]}
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        data = _ai_http_json(url, payload, headers, timeout, key)
        msg = ((data.get("choices") or [{}])[0].get("message") or {})
        content = msg.get("content")
        if isinstance(content, list):
            text = "".join(p.get("text") or "" for p in content
                           if isinstance(p, dict)).strip()
        else:
            text = str(content or "").strip()
    if not text:
        raise ApiError(400, "The AI service answered with an empty summary. "
                            "Try again, or check the model name.")
    return text
def ai_test(data=None):
    s = _ai_effective(data if isinstance(data, dict) else None)
    reply = ai_call("Reply with exactly this one word: OK", settings=s, timeout=60)
    return {"ok": True, "provider": s["provider"], "model": s["model"],
            "reply": reply[:200]}


# ---------- offline AI (Qwen3-0.6B via llama.cpp, downloaded on demand) ----------
# The model weights are NOT in the installer/zip. They are downloaded only
# when the user taps Download in Settings, into DATA_DIR/models/, with
# resume (HTTP Range), pause, and SHA-256 verification before use. The
# llama.cpp runtime (llama-server) is bundled by the desktop package in
# extraResources llama/ (scripts/fetch-llama.js); it is found via
# LUMEN_LLAMA_SERVER / LUMEN_LLAMA_DIR, beside the app payload (../llama),
# or PATH. Inference is a llama-server subprocess on 127.0.0.1 only, with
# a 4096-token context, stopped after an idle period and at exit.
# Qwen/Qwen3-0.6B is Apache-2.0; this GGUF quant is by bartowski.
OFFLINE_AI_MODEL = {
    "name": "Qwen3-0.6B (Q4_K_M)",
    "file": "Qwen_Qwen3-0.6B-Q4_K_M.gguf",
    "size": 484220320,
    "sha256": "9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14",
    "ram_mb": 1536,
    "license": "Apache-2.0",
    "source": "https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF",
    "url": ("https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/resolve/"
            "60b85c0e3d8fe0f6474f406922a26d12aca4550d/"
            "Qwen_Qwen3-0.6B-Q4_K_M.gguf"),
}
def _offline_ai_spec():
    """Model spec; env overrides exist for tests / mirrors only."""
    s = dict(OFFLINE_AI_MODEL)
    if os.environ.get("LUMEN_OFFLINE_AI_URL"):
        s["url"] = os.environ["LUMEN_OFFLINE_AI_URL"]
    if os.environ.get("LUMEN_OFFLINE_AI_FILE"):
        s["file"] = os.path.basename(os.environ["LUMEN_OFFLINE_AI_FILE"])
    for env, key in (("LUMEN_OFFLINE_AI_SIZE", "size"),):
        try:
            if os.environ.get(env): s[key] = int(os.environ[env])
        except ValueError: pass
    if os.environ.get("LUMEN_OFFLINE_AI_SHA256"):
        s["sha256"] = os.environ["LUMEN_OFFLINE_AI_SHA256"].strip().lower()
    return s
def _offline_ai_dir():
    return os.environ.get("LUMEN_MODELS_DIR") or os.path.join(DATA_DIR, "models")
def _offline_ai_paths():
    spec = _offline_ai_spec()
    d = _offline_ai_dir()
    return os.path.join(d, spec["file"]), os.path.join(d, spec["file"] + ".part")
_OFFLINE_AI_LOCK = threading.RLock()
_OFFLINE_AI = {"state": "", "error": "", "thread": None,
               "pause": False, "cancel": False}
def _file_size(path):
    try: return os.path.getsize(path)
    except OSError: return 0
def offline_ai_status():
    spec = _offline_ai_spec()
    final, part = _offline_ai_paths()
    total = int(spec["size"])
    with _OFFLINE_AI_LOCK:
        state, error = _OFFLINE_AI["state"], _OFFLINE_AI["error"]
        thread = _OFFLINE_AI["thread"]
    alive = bool(thread and thread.is_alive())
    final_size, part_size = _file_size(final), _file_size(part)
    if alive and state in ("downloading", "paused", "verifying"):
        downloaded = total if state == "verifying" else min(part_size, total)
    elif final_size == total and total:
        state, downloaded, error = "ready", total, ""
    elif final_size:
        state, downloaded = "error", final_size
        error = error or ("The downloaded model file is incomplete or "
                          "damaged. Delete it and download again.")
    elif part_size:
        # A leftover .part (e.g. app was closed) can always be resumed.
        state, downloaded = ("paused" if state != "error" else "error"), \
            min(part_size, total)
    elif state == "error" and error:
        state, downloaded = "error", 0
    else:
        state, downloaded, error = "not_downloaded", 0, ""
    return {"state": state, "downloaded": int(downloaded), "total": total,
            "percent": round(100.0 * downloaded / total, 1) if total else 0.0,
            "error": error or "",
            "model": {"name": spec["name"], "file": spec["file"],
                      "size": total, "ram_mb": spec["ram_mb"],
                      "license": spec["license"], "source": spec["source"]}}
def _offline_ai_set(state=None, error=None):
    with _OFFLINE_AI_LOCK:
        if state is not None: _OFFLINE_AI["state"] = state
        if error is not None: _OFFLINE_AI["error"] = error
def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()
def _offline_ai_verify_and_finish(part, final, spec):
    _offline_ai_set("verifying", "")
    if _file_size(part) != int(spec["size"]):
        raise ApiError(400, "The download is incomplete. Press Resume to "
                            "continue it.")
    digest = _sha256_file(part)
    if spec.get("sha256") and digest.lower() != spec["sha256"].lower():
        try: os.remove(part)  # corrupt: a resume could never fix it
        except OSError: pass
        raise ApiError(400, "The downloaded file did not pass its safety "
                            "check (SHA-256), so it was removed. "
                            "Please download it again.")
    os.replace(part, final)  # atomic: ready only ever means verified
    _offline_ai_set("ready", "")
def _offline_ai_download_worker():
    spec = _offline_ai_spec()
    final, part = _offline_ai_paths()
    total = int(spec["size"])
    try:
        os.makedirs(os.path.dirname(part), exist_ok=True)
        while True:
            with _OFFLINE_AI_LOCK:
                if _OFFLINE_AI["cancel"]: return
                paused = _OFFLINE_AI["pause"]
            if paused:
                _offline_ai_set("paused", "")
                time.sleep(0.25)
                continue
            have = _file_size(part)
            if have > total:
                os.remove(part); have = 0
            if have == total and total:
                _offline_ai_verify_and_finish(part, final, spec)
                return
            _offline_ai_set("downloading", "")
            headers = {"User-Agent": f"AfghanReader/{VERSION}"}
            if have:
                headers["Range"] = f"bytes={have}-"
            req = urllib.request.Request(spec["url"], headers=headers)
            try:
                resp = urllib.request.urlopen(req, timeout=60)
            except urllib.error.HTTPError as e:
                if e.code == 416 and have == total:
                    _offline_ai_verify_and_finish(part, final, spec)
                    return
                raise
            with resp:
                # 200 to a Range request = server ignored it: start over
                # instead of appending a second copy of the beginning.
                append = have > 0 and getattr(resp, "status", 200) == 206
                if have and not append:
                    have = 0
                with open(part, "ab" if append else "wb") as fh:
                    while True:
                        with _OFFLINE_AI_LOCK:
                            if _OFFLINE_AI["cancel"]: return
                            if _OFFLINE_AI["pause"]: break
                        block = resp.read(131072)
                        if not block: break
                        fh.write(block); fh.flush()
                        have += len(block)
                        if have > total:
                            raise ApiError(400, "The download was larger "
                                                "than expected and was stopped.")
            with _OFFLINE_AI_LOCK:
                if _OFFLINE_AI["cancel"]: return
                if _OFFLINE_AI["pause"]:
                    _offline_ai_set("paused", "")
                    continue
            if _file_size(part) >= total:
                _offline_ai_verify_and_finish(part, final, spec)
                return
            # Short read / connection dropped: keep the .part and let the
            # user resume exactly where it stopped.
            raise ApiError(400, "The connection stopped before the download "
                                "finished. Press Resume to continue from "
                                "where it stopped.")
    except ApiError as e:
        _offline_ai_set("error", e.msg)
    except Exception as e:
        _offline_ai_set("error", "Download failed. Check your internet "
                                 f"and press Resume to continue. ({e})")
def offline_ai_download_start():
    status = offline_ai_status()
    if status["state"] == "ready":
        return status
    with _OFFLINE_AI_LOCK:
        thread = _OFFLINE_AI["thread"]
        if thread and thread.is_alive():
            _OFFLINE_AI["pause"] = False
            _OFFLINE_AI["cancel"] = False
            if _OFFLINE_AI["state"] == "paused":
                _OFFLINE_AI["state"] = "downloading"
            return offline_ai_status()
        _OFFLINE_AI.update({"state": "downloading", "error": "",
                            "pause": False, "cancel": False})
        thread = threading.Thread(target=_offline_ai_download_worker,
                                  name="offline-ai-download", daemon=True)
        _OFFLINE_AI["thread"] = thread
        thread.start()
    return offline_ai_status()
def offline_ai_pause():
    with _OFFLINE_AI_LOCK:
        thread = _OFFLINE_AI["thread"]
        if thread and thread.is_alive() and \
                _OFFLINE_AI["state"] in ("downloading", "paused"):
            _OFFLINE_AI["pause"] = True
            _OFFLINE_AI["state"] = "paused"
    return offline_ai_status()
def offline_ai_delete():
    with _OFFLINE_AI_LOCK:
        thread = _OFFLINE_AI["thread"]
        _OFFLINE_AI["cancel"] = True
        _OFFLINE_AI["pause"] = False
    if thread and thread.is_alive():
        thread.join(timeout=10)
    _llama_stop()
    final, part = _offline_ai_paths()
    for path in (final, part):
        try: os.remove(path)
        except OSError: pass
    with _OFFLINE_AI_LOCK:
        _OFFLINE_AI.update({"state": "", "error": "", "thread": None,
                            "pause": False, "cancel": False})
    return offline_ai_status()
def _offline_ai_require_ready():
    status = offline_ai_status()
    if status["state"] != "ready":
        raise ApiError(400, "Offline AI is not downloaded yet. Go to "
                            "Settings → Offline AI and tap Download "
                            "(484 MB, one time). After that it works "
                            "without internet and without any API key.")
    return _offline_ai_paths()[0]

# --- llama.cpp runtime (llama-server subprocess, localhost only) ---
_LLAMA_LOCK = threading.RLock()
_LLAMA = {"proc": None, "port": 0, "last_used": 0.0, "log": None}
_LLAMA_START_LOCK = threading.Lock()
def _find_llama_server():
    names = ("llama-server.exe", "llama-server")
    env = os.environ.get("LUMEN_LLAMA_SERVER") or ""
    if env:
        if os.path.isfile(env): return env
        for name in names:
            cand = os.path.join(env, name)
            if os.path.isfile(cand): return cand
    dirs = [os.environ.get("LUMEN_LLAMA_DIR") or "",
            os.path.join(os.path.dirname(ROOT), "llama"),  # beside payload
            os.path.join(ROOT, "llama"),
            os.path.join(DATA_DIR, "llama")]
    for d in dirs:
        if not d: continue
        for name in names:
            cand = os.path.join(d, name)
            if os.path.isfile(cand): return cand
    for name in names:
        found = shutil.which(name)
        if found: return found
    return ""
def _llama_stop():
    with _LLAMA_LOCK:
        proc, log = _LLAMA["proc"], _LLAMA["log"]
        _LLAMA.update({"proc": None, "port": 0, "log": None})
    if proc and proc.poll() is None:
        try: proc.terminate()
        except Exception: pass
        try: proc.wait(timeout=5)
        except Exception:
            try: proc.kill()
            except Exception: pass
    if log:
        try: log.close()
        except Exception: pass
atexit.register(_llama_stop)
def _llama_idle_watch():
    while True:
        time.sleep(20)
        try: idle = float(os.environ.get("LUMEN_LLAMA_IDLE_SECONDS") or 600)
        except ValueError: idle = 600
        with _LLAMA_LOCK:
            proc, last = _LLAMA["proc"], _LLAMA["last_used"]
        if proc and proc.poll() is None and last and \
                time.time() - last > max(30, idle):
            _llama_stop()  # free the ~1.5 GB RAM when not in use
threading.Thread(target=_llama_idle_watch, name="llama-idle",
                 daemon=True).start()
def _llama_health(port, timeout=2):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health",
                                    timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False
def _llama_ensure():
    """Start llama-server if needed; return its base URL. Serialized so
    two questions at once cannot kill each other's starting server."""
    with _LLAMA_START_LOCK:
        return _llama_ensure_locked()
def _llama_ensure_locked():
    model_path = _offline_ai_require_ready()
    with _LLAMA_LOCK:
        proc, port = _LLAMA["proc"], _LLAMA["port"]
        if proc and proc.poll() is None and port and _llama_health(port):
            _LLAMA["last_used"] = time.time()
            return f"http://127.0.0.1:{port}"
        _llama_stop()
        exe = _find_llama_server()
        if not exe:
            raise ApiError(400, "The Offline AI engine (llama.cpp) was not "
                                "found in this installation. Please update "
                                "or reinstall Afghan Reader; your books and "
                                "the downloaded model are kept.")
        sock = socket.socket(); sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]; sock.close()
        try: threads = int(os.environ.get("LUMEN_LLAMA_THREADS") or 0)
        except ValueError: threads = 0
        if threads <= 0:
            threads = max(1, min(8, (os.cpu_count() or 4) - 1))
        os.makedirs(_offline_ai_dir(), exist_ok=True)
        log = open(os.path.join(_offline_ai_dir(), "llama-server.log"),
                   "ab", buffering=0)
        args = [exe, "-m", model_path, "--host", "127.0.0.1",
                "--port", str(port), "-c", "4096", "-t", str(threads),
                "--parallel", "1"]
        try:
            proc = subprocess.Popen(
                args, stdout=log, stderr=log, stdin=subprocess.DEVNULL,
                cwd=os.path.dirname(exe) or None,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except Exception as e:
            log.close()
            raise ApiError(400, f"Offline AI could not start. ({e})")
        _LLAMA.update({"proc": proc, "port": port, "log": log,
                       "last_used": time.time()})
    deadline = time.time() + 180
    while time.time() < deadline:
        if proc.poll() is not None:
            _llama_stop()
            raise ApiError(400, "Offline AI stopped while starting. It "
                                "needs about 1.5 GB of free RAM; close "
                                "other heavy apps and try again.")
        if _llama_health(port):
            with _LLAMA_LOCK: _LLAMA["last_used"] = time.time()
            return f"http://127.0.0.1:{port}"
        time.sleep(0.4)
    _llama_stop()
    raise ApiError(400, "Offline AI took too long to start. Try again.")
def _clean_model_text(text):
    text = re.sub(r"(?is)<think>.*?</think>", "", str(text or ""))
    text = re.sub(r"(?is)^\s*<think>.*", "", text)  # unclosed think block
    return text.strip()
def offline_ai_call(prompt, max_tokens=700, timeout=600):
    """One prompt -> text from the on-device Qwen3-0.6B model."""
    base = _llama_ensure()
    payload = {"model": "qwen3-0.6b", "temperature": 0.3,
               "repeat_penalty": 1.1,
               "max_tokens": int(max_tokens),
               "messages": [
                   {"role": "system", "content":
                    "You are a helpful reading assistant inside Afghan "
                    "Reader. Answer in clear, simple English unless asked "
                    "for another language. Be accurate and brief. "
                    "/no_think"},
                   {"role": "user", "content": prompt}]}
    req = urllib.request.Request(
        base + "/v1/chat/completions",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace") or "{}")
    except Exception as e:
        raise ApiError(400, f"Offline AI could not answer. Try again. ({e})")
    finally:
        with _LLAMA_LOCK: _LLAMA["last_used"] = time.time()
    msg = ((data.get("choices") or [{}])[0].get("message") or {})
    content = msg.get("content")
    if isinstance(content, list):
        content = "".join(p.get("text") or "" for p in content
                          if isinstance(p, dict))
    text = _clean_model_text(content)
    if not text:
        raise ApiError(400, "Offline AI answered with empty text. Try again.")
    return text
def _ai_mode_call(prompt, mode, max_tokens=700):
    """mode 'offline' = on-device Qwen3; 'online' = the optional saved
    Gemini/OpenAI settings. A key is never mandatory for the app."""
    if mode == "offline":
        return offline_ai_call(prompt, max_tokens=max_tokens)
    s = _ai_effective()
    if s["provider"] == "local":
        raise ApiError(400, "Online AI is not set up. Choose Offline AI "
                            "(no key needed), or add an optional Gemini / "
                            "OpenAI key in Settings → Online AI.")
    return ai_call(prompt, settings=s)

# --- retrieval over one book (BM25-ish ranking, citations) ---
def _rag_chunks(r, text, chunk_chars=1600):
    title = clean_meta_text(r["title"] or "")
    return _summary_chunks(text, title, chunk_chars=chunk_chars)
def _rag_rank(chunks, query, top=5):
    qwords = list(dict.fromkeys(_summary_content_words(query)))
    if not chunks or not qwords: return []
    docs = [Counter(_summary_content_words(c["text"])) for c in chunks]
    df = Counter()
    for doc in docs:
        for w in doc: df[w] += 1
    n, avg_len = len(chunks), max(1.0, sum(sum(d.values()) for d in docs) / len(chunks))
    scored = []
    for i, (chunk, doc) in enumerate(zip(chunks, docs)):
        length = max(1, sum(doc.values()))
        score = 0.0
        for w in qwords:
            tf = doc.get(w, 0)
            if not tf: continue
            idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
            score += idf * (tf * 2.5) / (tf + 1.5 * (0.25 + 0.75 * length / avg_len))
        title_words = set(_summary_content_words(chunk.get("title") or ""))
        score += 0.5 * len(title_words & set(qwords))
        if score > 0:
            scored.append((score, i, chunk))
    scored.sort(key=lambda x: (-x[0], x[1]))
    return [c for _s, _i, c in scored[:top]]
def _citation_excerpt(chunk, query="", limit=520):
    text = re.sub(r"\s+", " ", chunk["text"]).strip()
    if len(text) <= limit: return text
    start = 0
    lower = text.lower()
    hits = [lower.find(w) for w in _summary_content_words(query)
            if lower.find(w) >= 0]
    if hits:
        start = max(0, min(hits) - 160)
    piece = text[start:start + limit]
    return ("…" if start else "") + piece.strip() + \
        ("…" if start + limit < len(text) else "")
def _citations(r, chunks, query=""):
    fmt, pages = (r["format"] or "").lower(), r["pages"] or 0
    book_title = clean_meta_text(r["title"] or "") or "Untitled Book"
    return [{"title": chunk.get("title") or book_title,
             "location": _summary_location(fmt, pages, chunk.get("frac", 0)),
             "excerpt": _citation_excerpt(chunk, query)}
            for chunk in chunks]
def _excerpts_block(chunks, per_chunk=1400):
    return "\n\n".join(
        f"[{i + 1}] ({c.get('title') or 'Book'})\n"
        + re.sub(r"\s+", " ", c["text"]).strip()[:per_chunk]
        for i, c in enumerate(chunks))
def _book_text_or_400(r):
    if (r["format"] or "").lower() in AUDIO_EXTS:
        raise ApiError(400, "This is an audiobook, so there is no book "
                            "text for AI to read. Import the same book as "
                            "EPUB, PDF, TXT or DOCX.")
    text = _summary_book_text(r, limit=None).strip()
    if not text:
        raise ApiError(400, "No readable text was found in this book, so "
                            "AI cannot answer from it. It may be a scanned "
                            "book (pictures of pages).")
    return text
def _norm_ai_mode(mode):
    mode = str(mode or "offline").strip().lower().replace("_", "-")
    if mode in ("offline", "offline-ai", "local-ai"): return "offline"
    if mode in ("online", "ai", "gemini", "openai"): return "online"
    raise ApiError(400, "Choose Offline AI or Online AI.")
def book_ask(r, question, mode="offline"):
    """Answer a question from this book only, with citations."""
    question = str(question or "").strip()[:2000]
    if not question:
        raise ApiError(400, "Write your question first.")
    mode = _norm_ai_mode(mode)
    if mode == "offline":
        _offline_ai_require_ready()
    text = _book_text_or_400(r)
    chunks = _rag_rank(_rag_chunks(r, text), question, top=5)
    if not chunks:
        return {"answer": "I could not find anything about that in this "
                          "book. Try different words from the book.",
                "citations": [], "mode": mode}
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    prompt = (f"Answer the question about the book \"{title}\""
              + (f" by {author}" if author else "")
              + " using ONLY the excerpts below. Do not use outside "
              "knowledge, and do not repeat the excerpt headings. "
              "Write in clear, simple English, in a short paragraph. "
              "Put a citation like [1] after each fact, using the excerpt "
              "numbers. Only if no excerpt answers the question, reply "
              "that you could not find it in this book."
              "\n\nQUESTION: " + question
              + "\n\nEXCERPTS:\n" + _excerpts_block(chunks) + "\n/no_think")
    answer = _ai_mode_call(prompt, mode, max_tokens=400)
    return {"answer": answer, "citations": _citations(r, chunks, question),
            "mode": mode}
_AI_ACTIONS = ("explain", "translate", "chapter-summary", "flashcards",
               "quiz", "reading-plan")
def _sample_chunks(r, text, count=5):
    chunks = _rag_chunks(r, text, chunk_chars=1800)
    if len(chunks) <= count: return chunks
    picks = []
    for i in range(count):
        idx = round(i * (len(chunks) - 1) / (count - 1))
        if chunks[idx] not in picks: picks.append(chunks[idx])
    return picks
def book_ai_action(r, data):
    """Small offline-first helpers: explain / translate a paragraph,
    chapter summary, flashcards, quiz, reading plan. The 0.6B model is
    small: Pashto/Urdu output may be imperfect — the offline dictionary
    stays the exact word source."""
    data = data if isinstance(data, dict) else {}
    action = str(data.get("action") or "").strip().lower().replace("_", "-")
    if action not in _AI_ACTIONS:
        raise ApiError(400, "Choose Explain, Translate, Chapter summary, "
                            "Flashcards, Quiz, or Reading plan.")
    mode = _norm_ai_mode(data.get("mode") or "offline")
    if mode == "offline":
        _offline_ai_require_ready()
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    text_in = str(data.get("text") or "").strip()[:3000]
    citations = []
    if action == "explain":
        if not text_in:
            raise ApiError(400, "Select a paragraph in the book first, "
                                "then press Explain.")
        prompt = ("Explain this paragraph from the book \"" + title +
                  "\" in very simple English, for a learner. Say what it "
                  "means, then give one easy example. Keep it short. "
                  "Use only the paragraph; do not add new facts.\n\n"
                  "PARAGRAPH:\n" + text_in + "\n/no_think")
        result = _ai_mode_call(prompt, mode, max_tokens=350)
    elif action == "translate":
        if not text_in:
            raise ApiError(400, "Select a paragraph in the book first, "
                                "then press Translate.")
        lang = str(data.get("target_lang") or "Pashto").strip()
        lang = {"ps": "Pashto", "pashto": "Pashto", "ur": "Urdu",
                "urdu": "Urdu", "en": "English", "english": "English",
                "fa": "Dari", "dari": "Dari"}.get(lang.lower())
        if not lang:
            raise ApiError(400, "Choose Pashto, Urdu, Dari, or English.")
        script = {"Pashto": " (پښتو, in Pashto script)",
                  "Urdu": " (اردو, in Urdu script)",
                  "Dari": " (دری, in Dari script)"}.get(lang, "")
        prompt = (f"Translate this paragraph into {lang}{script}. "
                  "Write only the "
                  "translation, nothing else. Keep the meaning exact and "
                  "the sentences simple.\n\nPARAGRAPH:\n" + text_in +
                  "\n/no_think")
        result = _ai_mode_call(prompt, mode, max_tokens=400)
        if mode == "offline" and lang in ("Pashto", "Urdu", "Dari"):
            result += ("\n\n(Note: the small offline model can make "
                       "mistakes in " + lang + ". For single words, the "
                       "dictionary in this app is exact.)")
    elif action == "chapter-summary":
        text = _book_text_or_400(r)
        chunks = _summary_chunks(text, title, chunk_chars=6000)
        chapter = data.get("chapter")
        chosen = None
        if isinstance(chapter, int) or str(chapter or "").isdigit():
            idx = int(chapter)
            if 0 <= idx < len(chunks): chosen = [chunks[idx]]
        elif chapter:
            want = str(chapter).strip().lower()
            chosen = [c for c in chunks
                      if want in (c.get("title") or "").lower()][:1]
        if text_in:
            chosen = [{"title": title, "text": text_in, "frac": 0}]
        if not chosen:
            chosen = chunks[:1]
        prompt = ("Summarize this part of the book \"" + title +
                  "\" (\"" + (chosen[0].get("title") or "Chapter") +
                  "\") in clear, simple English. Use only the text. "
                  "Write: a short summary paragraph, then Key ideas as a "
                  "bullet list, then one lesson.\n\nTEXT:\n" +
                  chosen[0]["text"][:6000] + "\n/no_think")
        result = _ai_mode_call(prompt, mode, max_tokens=500)
        citations = _citations(r, chosen)
    elif action in ("flashcards", "quiz"):
        text = _book_text_or_400(r)
        if text_in:
            chunks = [{"title": title, "text": text_in, "frac": 0}]
        else:
            chunks = _sample_chunks(r, text, count=5)
        if action == "flashcards":
            ask = ("Make 8 study flashcards from these excerpts of the "
                   "book \"" + title + "\". Use only the excerpts. "
                   "Format each card exactly like:\n"
                   "Q: question\nA: short answer\n")
        else:
            ask = ("Make a 5-question quiz from these excerpts of the "
                   "book \"" + title + "\". Use only the excerpts. "
                   "Each question has options A, B, C and one correct "
                   "answer. Put all correct answers at the end under "
                   "the heading Answers.\n")
        prompt = (ask + "Write in clear, simple English.\n\nEXCERPTS:\n" +
                  _excerpts_block(chunks, per_chunk=1200) + "\n/no_think")
        result = _ai_mode_call(prompt, mode, max_tokens=600)
        citations = _citations(r, chunks)
    else:  # reading-plan
        text = _book_text_or_400(r)
        chunks = _summary_chunks(text, title, chunk_chars=6000)
        words = len(text.split())
        toc = [c.get("title") or "" for c in chunks]
        seen, toc_lines = set(), []
        for name in toc:
            base = re.sub(r"\s*\(part \d+\)$", "", name)
            if base and base not in seen:
                seen.add(base); toc_lines.append(base)
        progress = r["progress"] or 0
        prompt = ("Make a simple reading plan for the book \"" + title + "\""
                  + (f" by {author}" if author else "")
                  + f". The book has about {words} words"
                  + (f" and {r['pages']} pages" if r["pages"] else "")
                  + f". The reader has read about {int(progress)}% so far. "
                  "Parts of the book, in order:\n"
                  + "\n".join("- " + t for t in toc_lines[:40])
                  + "\n\nGive two plans: a 7-day plan and a 30-day plan. "
                  "For each day write what to read and about how many "
                  "minutes (a learner reads about 120 words per minute). "
                  "End with 3 short tips. Write in clear, simple English."
                  "\n/no_think")
        result = _ai_mode_call(prompt, mode, max_tokens=600)
    return {"result": result, "mode": mode, "action": action,
            "citations": citations}

# ---------- long book summary job (AI / local AI / offline extractive) ----------
# The whole book text is split by chapters, then into ~12,000-character
# chunks. Each step summarizes ONE chunk (AI prompt, or the improved
# extractive picker), saving progress in SQLite after every chunk, so a
# long book can be paused, cancelled, closed and resumed. One final step
# combines the chunk summaries into a structured long summary, which is
# also stored in saved_summaries for the PDF download.
SUMMARY_MODES = ("offline-ai", "ai", "local", "extractive")
_SUMMARY_SECTIONS = ("Introduction", "Overview", "Chapter-by-Chapter Summary",
    "Key Concepts", "Examples", "Lessons", "Important Quotes",
    "Conclusion", "Critical Notes")
def _extractive_pick(text, max_sentences=12, title=""):
    """Best diverse sentences from text, in original order (scoring + MMR,
    same idea as book_summary but reusable per chunk / whole book)."""
    sentences = _summary_sentences(text)
    if not sentences: return []
    freq = Counter(w for s in sentences for w in _summary_content_words(s["text"]))
    title_words = set(_summary_content_words(title))
    for s in sentences:
        words, uniq = s["text"].split(), set(_summary_content_words(s["text"]))
        s["words"] = uniq
        position = 0.7 if s["frac"] < 0.08 or s["frac"] > 0.92 else \
            0.35 if s["frac"] < 0.2 or s["frac"] > 0.8 else 0.0
        length = 0.5 if 10 <= len(words) <= 30 else 0.2 if 7 <= len(words) <= 40 else -0.3
        s["score"] = (sum(math.log1p(freq[w]) for w in uniq) / math.sqrt(max(1, len(words)))
                      + position + length + min(0.6, 0.2 * len(uniq & title_words)))
    pool_src = sentences
    if len(pool_src) > 4000:  # keep MMR fast on a whole large book
        pool_src = sorted(sentences, key=lambda s: -s["score"])[:800]
    pool, rest = [], list(pool_src)
    while rest and len(pool) < min(max_sentences, len(pool_src)):
        def mmr(s):
            overlap = max((len(s["words"] & p["words"]) / max(1, len(s["words"] | p["words"]))
                           for p in pool), default=0.0)
            return s["score"] - 1.2 * overlap
        best = max(rest, key=mmr); pool.append(best); rest.remove(best)
    return [s["text"] for s in sorted(pool, key=lambda s: s["index"])]
def _summary_chunks(text, title="", chunk_chars=None):
    """[{title, text, frac, index}] by chapter headings, each piece
    ~12,000 chars max by default (bigger only if the book is so large
    that 200 chunks would not cover the whole book). chunk_chars asks
    for smaller pieces (offline AI summary ~6,000, Ask retrieval
    ~1,600); frac is the approximate position in the book, for
    chapter/page citations."""
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text: return []
    heading_re = re.compile(
        r"(?im)^[ \t]*(?:#{1,3}[ \t]+[^\n]{1,90}|"
        r"(?:chapter|part|book)\s+(?:\d+|[ivxlc]+)\b[^\n]{0,80})$")
    marks = [m for m in heading_re.finditer(text) if len(m.group(0).strip()) < 100]
    segments = []
    if marks:
        preamble = text[:marks[0].start()].strip()
        if len(preamble) > 500:
            segments.append(("Opening", preamble))
        for i, m in enumerate(marks):
            end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
            body = text[m.end():end].strip()
            head = re.sub(r"^#{1,3}\s+", "", m.group(0).strip())
            if body:
                segments.append((head[:90], body))
            elif segments:
                segments[-1] = (segments[-1][0], segments[-1][1])
        if preamble and len(preamble) <= 500 and segments:
            segments[0] = (segments[0][0], preamble + "\n" + segments[0][1])
    if not segments:
        segments = [(title or "Full Text", text)]
    if len(segments) > 120:
        # Very many tiny chapters: merge neighbours up to ~12k so the job
        # stays a sane number of AI calls, keeping every chapter title.
        merged, cur_title, cur_body = [], "", ""
        for head, body in segments:
            if cur_body and len(cur_body) + len(body) > (chunk_chars or 12000):
                merged.append((cur_title, cur_body)); cur_title, cur_body = "", ""
            cur_title = (cur_title + " + " + head) if cur_title else head
            cur_body = (cur_body + "\n" + body) if cur_body else body
        if cur_body: merged.append((cur_title, cur_body))
        segments = merged
    if chunk_chars:
        cap = 1000 if chunk_chars <= 2000 else 400
        chunk_chars = max(chunk_chars, math.ceil(len(text) / cap))
    else:
        chunk_chars = max(12000, math.ceil(len(text) / 200))
    chunks = []
    for head, body in segments:
        pieces, cur = [], ""
        for para in re.split(r"\n\s*\n|\n", body):
            para = para.strip()
            if not para: continue
            while len(para) > chunk_chars:  # one huge paragraph: hard split
                cut = para.rfind(". ", 0, chunk_chars)
                cut = cut + 1 if cut > chunk_chars // 2 else chunk_chars
                if cur:
                    pieces.append(cur); cur = ""
                pieces.append(para[:cut].strip()); para = para[cut:].strip()
            if cur and len(cur) + len(para) + 1 > chunk_chars:
                pieces.append(cur); cur = para
            else:
                cur = (cur + "\n" + para) if cur else para
        if cur: pieces.append(cur)
        for i, piece in enumerate(pieces):
            name = head if len(pieces) == 1 else f"{head} (part {i + 1})"
            if len(piece) < 20 and chunks:
                chunks[-1]["text"] += "\n" + piece
            else:
                chunks.append({"title": name, "text": piece})
    pos, total_len = 0, max(1, len(text))
    for i, chunk in enumerate(chunks):
        chunk["index"] = i
        chunk["frac"] = min(1.0, pos / total_len)
        pos += len(chunk["text"]) + 1
    return chunks
def _extractive_chunk_summary(chunk, book_title=""):
    n = min(14, max(5, len(chunk["text"]) // 1500))
    picked = _extractive_pick(chunk["text"], n, book_title)
    if picked:
        return " ".join(picked)
    flat = re.sub(r"\s+", " ", chunk["text"]).strip()
    return flat[:900] + ("…" if len(flat) > 900 else "")
def _extractive_final(r, chunks, chunk_summaries, full_text):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    pool = _extractive_pick(full_text, 30, title)
    sentences = [s["text"] for s in _summary_sentences(full_text)]
    def matching(pattern, limit, fallback):
        out = []
        for sent in sentences:
            if re.search(pattern, sent, re.I) and sent not in out:
                out.append(sent)
            if len(out) >= limit: break
        for sent in fallback:
            if len(out) >= limit: break
            if sent not in out: out.append(sent)
        return out[:limit]
    freq = Counter(w for s in sentences for w in _summary_content_words(s)
                   if len(w) >= 5 and w.isascii())
    title_words = set(_summary_content_words(title + " " + author))
    concepts = []
    for word, _n in freq.most_common(60):
        if word in title_words or word in _SUMMARY_STOP: continue
        example = next((s for s in sentences
                        if word in _summary_content_words(s)), "")
        concepts.append(f"- **{word}** — {_summary_shorten(example, 22)}"
                        if example else f"- **{word}**")
        if len(concepts) >= 10: break
    examples = matching(r"\b(example|for instance|such as|story|suppose|imagine)\b",
                        5, pool[8:14])
    lessons = matching(r"\b(should|must|learn|remember|important|lesson|never|always)\b",
                       6, pool[4:12])
    by = f" by {author}" if author else ""
    lines = [f"# {title} — Summary", "",
             "## Introduction",
             f"This is a long summary of {title}{by}, made offline from the "
             f"book's own sentences, chapter by chapter. It covers "
             f"{len(chunks)} part(s) of the book in order.", "",
             "## Overview",
             " ".join(pool[:8]) or (chunk_summaries[0]["text"] if chunk_summaries else ""), "",
             "## Chapter-by-Chapter Summary"]
    for cs in chunk_summaries:
        lines += ["", f"### {cs['title']}", cs["text"]]
    lines += ["", "## Key Concepts"] + (concepts or ["- (No repeated key words were found.)"])
    lines += ["", "## Examples"] + [f"- {s}" for s in examples]
    lines += ["", "## Lessons"] + [f"- {_summary_shorten(s, 26)}" for s in lessons]
    lines += ["", "## Important Quotes"] + [f"> {s}" for s in pool[:6]]
    lines += ["", "## Conclusion",
              " ".join(pool[-6:]) if pool else
              (chunk_summaries[-1]["text"] if chunk_summaries else ""), "",
              "## Critical Notes",
              "This summary was made offline from the book's own sentences, "
              "so it uses the author's words and may miss ideas that are "
              "spread across many pages. Read the full book for the complete "
              "argument. Questions to think about:"]
    lines += [f"- {q}" for q in _summary_questions(
        title, [_summary_shorten(s) for s in pool[:5]], freq)]
    return "\n".join(lines).strip() + "\n"
def _summary_book_or_404(c, book_id):
    r = c.execute("SELECT * FROM books WHERE id=?", (book_id,)).fetchone()
    if not r: raise ApiError(404, "Book not found.")
    return r
def _summary_job_row(c, book_id):
    _ensure_job_tables(c)
    return c.execute("SELECT * FROM summary_jobs WHERE book_id=?",
                     (book_id,)).fetchone()
def summary_job_dict(c, book_id):
    r = _summary_job_row(c, book_id)
    if not r:
        return {"book_id": int(book_id), "mode": "extractive", "status": "idle",
                "total_chunks": 0, "done_chunks": 0, "chunk_summaries": [],
                "final_text": "", "error": "", "updated": "",
                "percent": 0.0, "remaining_chunks": 0, "phase": "idle"}
    try: chunk_summaries = json.loads(r["chunk_summaries"] or "[]")
    except Exception: chunk_summaries = []
    total, done = int(r["total_chunks"] or 0), int(r["done_chunks"] or 0)
    finished = r["status"] == "done" and bool(r["final_text"])
    phase = "done" if finished else "combine" if total and done >= total else \
        "chunks" if total else "idle"
    return {"book_id": int(book_id), "mode": r["mode"], "status": r["status"],
            "total_chunks": total, "done_chunks": done,
            "chunk_summaries": chunk_summaries,
            "final_text": r["final_text"] or "", "error": r["error"] or "",
            "updated": r["updated"] or "",
            "percent": round((done + (1 if finished else 0)) * 100.0 / (total + 1), 1)
                       if total else (100.0 if finished else 0.0),
            "remaining_chunks": max(0, total - done), "phase": phase}
def _summary_job_update(c, book_id, **fields):
    fields["updated"] = now_iso()
    sets = ", ".join(f"{k}=?" for k in fields)
    c.execute(f"UPDATE summary_jobs SET {sets} WHERE book_id=?",
              (*fields.values(), book_id))
    c.commit()
    return summary_job_dict(c, book_id)
def _summary_job_chunks(r, text, mode):
    # The small 0.6B offline model gets ~6,000-char pieces so each prompt
    # fits its 4096-token context with room to answer.
    if mode == "offline-ai":
        return _summary_chunks(text, clean_meta_text(r["title"] or ""),
                               chunk_chars=6000)
    return _summary_chunks(text, clean_meta_text(r["title"] or ""))
def summary_job_start(c, book_id, mode="extractive", restart=False):
    r = _summary_book_or_404(c, book_id)
    mode = str(mode or "extractive").strip().lower().replace("_", "-")
    if mode == "offline": mode = "extractive"
    if mode not in SUMMARY_MODES:
        raise ApiError(400, "Choose Offline AI, Online AI, Local AI, or "
                            "Offline extractive summary.")
    if mode == "offline-ai":
        _existing = _summary_job_row(c, book_id)
        if not (_existing and not restart
                and _existing["mode"] == mode
                and _existing["status"] == "done"):
            _offline_ai_require_ready()
    existing = _summary_job_row(c, book_id)
    if existing and not restart and existing["mode"] == mode \
            and existing["status"] in ("running", "paused", "cancelled",
                                       "failed", "done"):
        # Resume where it stopped; done stays done until an explicit restart.
        if existing["status"] != "done":
            return {"job": _summary_job_update(c, book_id, status="running",
                                               error="")}
        return {"job": summary_job_dict(c, book_id)}
    text = _summary_book_text(r, limit=None).strip()
    if (r["format"] or "").lower() in AUDIO_EXTS or not text:
        raise ApiError(400, "No readable text was found in this book, so no "
                            "summary can be made. Import the same book as "
                            "EPUB, PDF, TXT or DOCX.")
    chunks = _summary_job_chunks(r, text, mode)
    if not chunks:
        raise ApiError(400, "No readable text was found in this book.")
    c.execute("""INSERT INTO summary_jobs(book_id,mode,status,total_chunks,
                   done_chunks,chunk_summaries,final_text,error,updated)
                 VALUES(?,?, 'running', ?,0,'[]','','',?)
                 ON CONFLICT(book_id) DO UPDATE SET mode=excluded.mode,
                   status='running', total_chunks=excluded.total_chunks,
                   done_chunks=0, chunk_summaries='[]', final_text='',
                   error='', updated=excluded.updated""",
              (book_id, mode, len(chunks), now_iso()))
    c.commit()
    return {"job": summary_job_dict(c, book_id)}
def summary_job_control(c, book_id, action):
    _summary_book_or_404(c, book_id)
    job = summary_job_dict(c, book_id)
    if job["status"] == "idle":
        raise ApiError(404, "No summary job for this book yet. Start one first.")
    if action == "pause":
        status = "paused" if job["status"] == "running" else job["status"]
    elif action == "cancel":
        status = job["status"] if job["status"] == "done" else "cancelled"
    elif action == "resume":
        status = job["status"] if job["status"] == "done" else "running"
    else:
        raise ApiError(400, "Unknown summary job action.")
    return {"job": _summary_job_update(c, book_id, status=status, error="")}
def _ai_chunk_prompt(r, chunk, index, total):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    return (f"You are making a long, faithful summary of the book \"{title}\""
            + (f" by {author}" if author else "") + ".\n"
            f"Summarize ONLY this part ({index + 1} of {total}): "
            f"\"{chunk['title']}\". Do not invent anything that is not in "
            "the text. Write in clear, simple English with these headings:\n"
            "Summary (several detailed paragraphs)\nKey ideas (bullet list)\n"
            "Examples and evidence (bullet list)\n"
            "Important quotes (short exact quotes from the text)\n"
            "Concepts to remember (bullet list)\n\nTEXT:\n" + chunk["text"])
def _ai_final_prompt(r, chunk_summaries):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    author = clean_meta_text(r["author"] or "")
    joined = "\n\n".join(f"### {cs['title']}\n{cs['text']}"
                          for cs in chunk_summaries)
    if len(joined) > 80000:  # keep every part, shortened evenly
        per = max(600, 80000 // max(1, len(chunk_summaries)))
        joined = "\n\n".join(f"### {cs['title']}\n{cs['text'][:per]}"
                              for cs in chunk_summaries)
    sections = "\n".join(f"## {s}" for s in _SUMMARY_SECTIONS)
    return (f"Combine these part-by-part summaries into one long, structured "
            f"summary of the book \"{title}\""
            + (f" by {author}" if author else "") + ".\n"
            "Use ONLY the material below; do not invent facts. Keep important "
            "examples, lessons and short exact quotes. Write in clear, simple "
            "English. Start with a level-1 heading with the book title, then "
            "use exactly these level-2 section headings, in this order:\n"
            + sections + "\nUnder Chapter-by-Chapter Summary keep a level-3 "
            "heading for every part.\n\nPART SUMMARIES:\n" + joined)
def _offline_ai_chunk_prompt(r, chunk, index, total):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    return (f"Summarize this part ({index + 1} of {total}) of the book "
            f"\"{title}\" (\"{chunk['title']}\") in clear, simple English. "
            "Use only the text. Do not invent anything. Write a short "
            "summary paragraph, then Key ideas as a bullet list, then "
            "one lesson.\n\nTEXT:\n" + chunk["text"][:6000] + "\n/no_think")
def _offline_ai_final_prompt(r, chunk_summaries):
    title = clean_meta_text(r["title"] or "") or "Untitled Book"
    joined = "\n\n".join(f"### {cs['title']}\n{cs['text']}"
                          for cs in chunk_summaries)
    if len(joined) > 9000:  # small model: keep every part, shortened evenly
        per = max(300, 9000 // max(1, len(chunk_summaries)))
        joined = "\n\n".join(f"### {cs['title']}\n{cs['text'][:per]}"
                              for cs in chunk_summaries)
    sections = "\n".join(f"## {s}" for s in _SUMMARY_SECTIONS)
    return (f"Combine these part summaries into one summary of the book "
            f"\"{title}\". Use only the material below. Write in clear, "
            "simple English. Start with a level-1 heading with the book "
            "title, then use exactly these level-2 headings, in order:\n"
            + sections + "\nKeep it short and clear.\n\nPART SUMMARIES:\n"
            + joined + "\n/no_think")
def summary_job_step(c, book_id):
    """Process ONE chunk, or the final combine step. Progress is saved
    after every step; an AI failure marks the job failed (resumable)
    instead of losing the chunks already done."""
    r = _summary_book_or_404(c, book_id)
    job = summary_job_dict(c, book_id)
    if job["status"] == "idle":
        raise ApiError(404, "No summary job for this book yet. Start one first.")
    if job["status"] != "running":
        return {"job": job}
    text = _summary_book_text(r, limit=None).strip()
    chunks = _summary_job_chunks(r, text, job["mode"])
    if not chunks:
        return {"job": _summary_job_update(
            c, book_id, status="failed",
            error="No readable text was found in this book.")}
    chunk_summaries = list(job["chunk_summaries"])
    done = min(job["done_chunks"], len(chunk_summaries), len(chunks))
    try:
        if done < len(chunks):
            chunk = chunks[done]
            if job["mode"] == "extractive":
                summary = _extractive_chunk_summary(
                    chunk, clean_meta_text(r["title"] or ""))
            elif job["mode"] == "offline-ai":
                summary = offline_ai_call(
                    _offline_ai_chunk_prompt(r, chunk, done, len(chunks)),
                    max_tokens=500)
            else:
                settings = _ai_effective(force_local=(job["mode"] == "local"))
                summary = ai_call(_ai_chunk_prompt(r, chunk, done, len(chunks)),
                                  settings=settings)
            chunk_summaries = chunk_summaries[:done] + \
                [{"title": chunk["title"], "text": summary}]
            return {"job": _summary_job_update(
                c, book_id, status="running", total_chunks=len(chunks),
                done_chunks=done + 1,
                chunk_summaries=json.dumps(chunk_summaries), error="")}
        # Final combine step.
        if job["mode"] == "extractive":
            final = _extractive_final(r, chunks, chunk_summaries, text)
        elif job["mode"] == "offline-ai":
            final = offline_ai_call(
                _offline_ai_final_prompt(r, chunk_summaries), max_tokens=900)
            if not final.lstrip().startswith("#"):
                title = clean_meta_text(r["title"] or "") or "Untitled Book"
                final = f"# {title} — Summary\n\n" + final.strip() + "\n"
        else:
            settings = _ai_effective(force_local=(job["mode"] == "local"))
            final = ai_call(_ai_final_prompt(r, chunk_summaries),
                            settings=settings)
            if not final.lstrip().startswith("#"):
                title = clean_meta_text(r["title"] or "") or "Untitled Book"
                final = f"# {title} — Summary\n\n" + final.strip() + "\n"
    except ApiError as e:
        return {"job": _summary_job_update(c, book_id, status="failed",
                                           error=e.msg)}
    except Exception as e:
        return {"job": _summary_job_update(
            c, book_id, status="failed", error=f"Summary failed: {e}")}
    _save_summary(c, book_id, job["mode"], final)
    return {"job": _summary_job_update(
        c, book_id, status="done", total_chunks=len(chunks),
        done_chunks=len(chunks),
        chunk_summaries=json.dumps(chunk_summaries),
        final_text=final, error="")}
def _save_summary(c, book_id, mode, text):
    _ensure_job_tables(c)
    c.execute("""INSERT INTO saved_summaries(book_id,mode,text,created_at,updated_at)
                 VALUES(?,?,?,?,?)
                 ON CONFLICT(book_id,mode) DO UPDATE SET text=excluded.text,
                   updated_at=excluded.updated_at""",
              (book_id, mode, text, now_iso(), now_iso()))
    c.commit()
def saved_summaries(c, book_id, mode=None):
    _ensure_job_tables(c)
    rows = c.execute("""SELECT * FROM saved_summaries WHERE book_id=?
                        ORDER BY updated_at DESC, id DESC""",
                     (book_id,)).fetchall()
    out = [{"id": r["id"], "book_id": r["book_id"], "mode": r["mode"],
            "text": r["text"], "created_at": r["created_at"],
            "updated_at": r["updated_at"]} for r in rows]
    saved = next((s for s in out if not mode or s["mode"] == mode), None)
    return {"saved": saved, "summaries": out}

# ---------- summary PDF (stdlib only, cover + TOC + page numbers) ----------
def _pdf_wrap(text, width):
    lines, cur = [], ""
    for word in str(text or "").split():
        while len(word) > width:  # one very long word: hard split
            if cur: lines.append(cur); cur = ""
            lines.append(word[:width]); word = word[width:]
        if cur and len(cur) + len(word) + 1 > width:
            lines.append(cur); cur = word
        else:
            cur = (cur + " " + word).strip()
    if cur: lines.append(cur)
    return lines or [""]
def _summary_pdf_blocks(text):
    blocks = []
    para = []
    def flush():
        if para:
            blocks.append(("p", " ".join(para))); para.clear()
    for raw in str(text or "").splitlines():
        line = raw.strip()
        line = re.sub(r"\*\*([^*]+)\*\*", r"\1", line)
        line = re.sub(r"(?<!\w)\*([^*\n]+)\*(?!\w)", r"\1", line)
        if not line:
            flush(); continue
        m = re.match(r"^(#{1,3})\s+(.*)$", line)
        if m:
            flush(); blocks.append((f"h{len(m.group(1))}", m.group(2).strip()))
        elif re.match(r"^[-*•]\s+", line):
            flush(); blocks.append(("bullet", re.sub(r"^[-*•]\s+", "", line)))
        elif line.startswith(">"):
            flush(); blocks.append(("quote", line.lstrip("> ").strip()))
        else:
            para.append(line)
    flush()
    return blocks
def summary_pdf(title, author, text, style="professional", mode="extractive"):
    """Real multi-page A4 PDF: cover, table of contents with page numbers,
    wrapped body, headings, header and 'Page X of Y' footer. Handwritten
    style = warm paper, ruled lines and italic serif (stdlib fonts only,
    so non-Latin script cannot be drawn and becomes '?')."""
    if style not in ("professional", "handwritten"):
        raise ApiError(400, "Choose the professional or handwritten style.")
    hand = style == "handwritten"
    # fonts: F1 Helvetica, F2 Helvetica-Bold, F3 Helvetica-Oblique,
    #        F4 Times-Roman, F5 Times-Italic, F6 Times-Bold
    body_font = "F5" if hand else "F1"
    head_font = "F6" if hand else "F2"
    body_size, leading, width = (12.5, 21, 76) if hand else (11, 15.5, 92)
    margin, top, bottom = 56, 770, 64
    accent = "0.45 0.25 0.08" if hand else "0.10 0.18 0.45"
    ink = "0.16 0.12 0.08" if hand else "0.08 0.08 0.10"
    def esc(s):
        return _pdf_escape(str(s).encode("latin-1", "replace").decode("latin-1"))
    def text_op(s, font, size, x, y, color=ink):
        return (f"BT /{font} {size} Tf {color} rg {x:.1f} {y:.1f} Td "
                f"({esc(s)}) Tj ET")
    def bg_ops(ruled=False):
        ops = []
        if hand:
            ops.append("0.99 0.96 0.88 rg 0 0 595 842 re f")
            if ruled:
                ops.append("0.85 0.78 0.62 RG 0.6 w")
                y = top + 4
                while y > bottom - 10:
                    ops.append(f"{margin - 14} {y:.1f} m {595 - margin + 14} {y:.1f} l S")
                    y -= leading
                ops.append("0.85 0.55 0.45 RG 0.8 w "
                           f"{margin - 22} 40 m {margin - 22} 802 l S")
        return ops
    blocks = _summary_pdf_blocks(text)
    if not blocks:
        blocks = [("p", "No summary text yet.")]
    # --- body pages first, so TOC page numbers are exact ---
    pages, ops, y = [], bg_ops(ruled=True), top
    headings = []  # (level, title, body_page_index)
    def new_page():
        nonlocal ops, y
        pages.append(ops); ops, y = bg_ops(ruled=True), top
    for kind, content in blocks:
        if kind in ("h1", "h2", "h3"):
            size = {"h1": 20, "h2": 15, "h3": 12.5}[kind]
            if hand: size += 1.5
            gap = 18 if kind != "h3" else 12
            wrapped = _pdf_wrap(content, max(30, int(width * body_size / size)))
            need = gap + len(wrapped) * (size + 5) + leading
            if y - need < bottom and ops != bg_ops(ruled=True):
                new_page()
            y -= gap
            headings.append((int(kind[1]), content, len(pages)))
            for line in wrapped:
                ops.append(text_op(line, head_font, size, margin, y, accent))
                y -= size + 5
            if kind == "h2":
                ops.append(f"{accent} RG 1.1 w {margin} {y + 4:.1f} m "
                           f"{595 - margin} {y + 4:.1f} l S")
            y -= 4
            continue
        indent = 16 if kind in ("bullet", "quote") else 0
        font = "F5" if kind == "quote" else body_font
        if kind == "quote" and not hand: font = "F3"
        wrapped = _pdf_wrap(content, width - (4 if indent else 0))
        for i, line in enumerate(wrapped):
            if y < bottom:
                new_page()
            prefix = "•  " if kind == "bullet" and i == 0 else \
                     "   " if kind == "bullet" else ""
            ops.append(text_op(prefix + line, font, body_size,
                               margin + indent, y))
            y -= leading
        y -= 5
    pages.append(ops)
    body_pages = pages
    if not headings:
        headings = [(2, "Summary", 0)]
    toc_per_page = 36
    toc_pages = max(1, math.ceil(len(headings) / toc_per_page))
    # --- cover ---
    cover = bg_ops()
    if hand:
        cover.append(f"{accent} rg 0 742 595 100 re f")
        cover.append("1 0.98 0.92 rg 0 736 595 4 re f")
    else:
        cover.append(f"{accent} rg 0 612 595 230 re f")
        cover.append("0.85 0.65 0.20 rg 0 604 595 8 re f")
    cy = 700 if hand else 760
    cover.append(text_op("AFGHAN READER", "F2", 13, margin, cy,
                         "1 1 1" if not hand else "1 0.98 0.92"))
    cy -= 34
    cover.append(text_op("Book Summary", head_font, 30, margin, cy,
                         "1 1 1" if not hand else "1 0.98 0.92"))
    cy = 540
    for line in _pdf_wrap(title or "Untitled Book", 34):
        cover.append(text_op(line, head_font, 26, margin, cy, accent)); cy -= 34
    if author:
        cy -= 8
        cover.append(text_op(f"by {author}", "F5" if hand else "F3", 15,
                             margin, cy, ink)); cy -= 30
    mode_label = {"offline-ai": "Offline AI summary (Qwen3, on this computer)",
                  "ai": "Online AI summary", "local": "Local AI summary",
                  "extractive": "Offline extractive summary"}.get(mode, "Summary")
    style_label = "Handwritten style" if hand else "Professional style"
    for line in (mode_label, style_label, date.today().isoformat(),
                 f"Developer: {DEVELOPER}"):
        cover.append(text_op(line, body_font, 12, margin, cy, ink)); cy -= 20
    # --- table of contents ---
    toc = []
    for p in range(toc_pages):
        ops = bg_ops(ruled=True)
        ops.append(text_op("Contents", head_font, 20, margin, top, accent))
        ops.append(f"{accent} RG 1.1 w {margin} {top - 10} m "
                   f"{595 - margin} {top - 10} l S")
        ty = top - 42
        for level, head, body_idx in headings[p * toc_per_page:(p + 1) * toc_per_page]:
            physical = 1 + toc_pages + body_idx + 1  # cover + TOC + body
            label = head[:72]
            dots = "." * max(3, 84 - len(label) - len(str(physical))
                             - (level - 1) * 3)
            ops.append(text_op(f"{label} {dots} {physical}", body_font,
                               11.5, margin + (level - 1) * 16, ty))
            ty -= 19
        toc.append(ops)
    all_pages = [cover] + toc + body_pages
    total_pages = len(all_pages)
    short_title = (title or "Book Summary")[:70]
    for i, ops in enumerate(all_pages):
        if i > 0:
            ops.append(text_op(short_title, "F3" if not hand else "F5", 9,
                               margin, 806, accent))
            ops.append(f"{accent} RG 0.7 w {margin} 798 m {595 - margin} 798 l S")
        footer = f"Page {i + 1} of {total_pages}"
        ops.append(text_op(footer, body_font, 9.5,
                           595 - margin - len(footer) * 5.2, 38, accent))
        ops.append(text_op("Afghan Reader", body_font, 9.5, margin, 38, accent))
    # --- assemble PDF objects ---
    font_defs = [b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
                 b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
                 b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>",
                 b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>",
                 b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>",
                 b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>"]
    objects = [b"", b""] + font_defs
    font_refs = " ".join(f"/F{i + 1} {i + 3} 0 R" for i in range(len(font_defs)))
    page_ids = []
    for ops in all_pages:
        content = "\n".join(ops).encode("latin-1", "replace")
        objects.append(b"<< /Length %d >>\nstream\n" % len(content) +
                       content + b"\nendstream")
        content_id = len(objects)
        objects.append((f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
                        f"/Resources << /Font << {font_refs} >> >> "
                        f"/Contents {content_id} 0 R >>").encode())
        page_ids.append(len(objects))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = (f"<< /Type /Pages /Kids [{' '.join(f'{i} 0 R' for i in page_ids)}] "
                  f"/Count {len(page_ids)} >>").encode()
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref}\n%%EOF\n").encode()
    return bytes(out)
def summary_pdf_for_book(c, r, style="professional"):
    """(pdf_bytes, filename). Uses the saved summary; if none exists yet,
    makes and saves the offline extractive summary first."""
    if style not in ("professional", "handwritten"):
        raise ApiError(400, "Choose the professional or handwritten style.")
    saved = saved_summaries(c, r["id"])["saved"]
    if not saved:
        job = summary_job_dict(c, r["id"])
        if job["status"] == "done" and job["final_text"]:
            _save_summary(c, r["id"], job["mode"], job["final_text"])
            saved = saved_summaries(c, r["id"])["saved"]
    if not saved:
        text = _summary_book_text(r, limit=None).strip()
        if (r["format"] or "").lower() in AUDIO_EXTS or not text:
            raise ApiError(400, "No readable text was found in this book, so "
                                "no summary PDF can be made.")
        chunks = _summary_chunks(text, clean_meta_text(r["title"] or ""))
        summaries = [{"title": ch["title"],
                      "text": _extractive_chunk_summary(
                          ch, clean_meta_text(r["title"] or ""))}
                     for ch in chunks]
        final = _extractive_final(r, chunks, summaries, text)
        _save_summary(c, r["id"], "extractive", final)
        saved = saved_summaries(c, r["id"], "extractive")["saved"]
    raw = summary_pdf(clean_meta_text(r["title"] or "") or "Untitled Book",
                      clean_meta_text(r["author"] or ""),
                      saved["text"], style, saved["mode"])
    name = safe_name(r["title"] or "book") + f"-summary-{style}.pdf"
    return raw, name

def load_free_books(c):
    """Add the 8 bundled free public-domain books (dedupe by title). Not demo."""
    c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)", ("Free Books","#f2b04e",now_iso()))
    shelf=c.execute("SELECT id FROM shelves WHERE name='Free Books'").fetchone()
    added=[]; present=0
    man=json.load(open(os.path.join(ROOT,"starter-books","manifest.json"),encoding="utf-8"))
    for bk in man.get("books",[]):
        ex=c.execute("SELECT id FROM books WHERE title=? AND author=?", (bk["title"],bk["author"])).fetchone()
        if ex:
            present+=1
            if shelf: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)",(ex["id"],shelf["id"]))
            continue
        raw=open(os.path.join(ROOT,"starter-books",bk["file"]),"rb").read(); text=raw.decode("utf-8","replace")
        stored=f"starter_{secrets.token_hex(6)}.txt"
        open(os.path.join(FILES_DIR,stored),"wb").write(raw)
        cur=c.execute("""INSERT INTO books(title,author,genre,description,format,file_name,stored_name,
          file_size,pages,content_text,demo,added_at,file_hash) VALUES(?,?,?,?,?,?,?,?,?,?,0,?,?)""",
          (bk["title"],bk["author"],"English Learning",
           f"Free book inside Afghan Reader · Level {bk.get('level','')} · Public domain · Source: {bk.get('source_url','')}",
           "txt",bk["file"],stored,len(raw),max(1,len(text)//3000),text,now_iso(),hashlib.sha256(raw).hexdigest()))
        if shelf: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)",(cur.lastrowid,shelf["id"]))
        added.append(cur.lastrowid); present+=1
    if added: log_activity(c, f"Added {len(added)} free books")
    return {"added":added,"present":present,"total":len(man.get("books",[]))}
def load_demo(c, user):
    if c.execute("SELECT COUNT(*) n FROM books WHERE demo=1").fetchone()["n"]:
        raise ApiError(400, "Demonstration books are already loaded.")
    ids = []
    for title, author, genre, color, text in DEMO_BOOKS:
        stored = f"demo_{secrets.token_hex(6)}.txt"
        raw = text.encode()
        with open(os.path.join(FILES_DIR, stored), "wb") as f: f.write(raw)
        cur = c.execute("""INSERT INTO books(title,author,genre,description,format,file_name,stored_name,
          file_size,pages,content_text,demo,added_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)""",
          (title, author, genre, "Demonstration book — delete it any time. Clean demo before real library counts matter.",
           "txt", title + ".txt", stored, len(raw), 3, text, now_iso()))
        ids.append(cur.lastrowid)
        shelf = c.execute("SELECT id FROM shelves WHERE name=?", (genre,)).fetchone()
        if shelf: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)", (cur.lastrowid, shelf["id"]))
    ids += load_free_books(c)["added"]
    c.execute("UPDATE books SET status='reading', progress=35 WHERE id=?", (ids[0],))
    c.execute("UPDATE books SET favorite=1 WHERE id=?", (ids[1],))
    log_activity(c, "Loaded demonstration books")
    return ids
def clear_demo(c, user):
    rows = c.execute("SELECT * FROM books WHERE demo=1").fetchall()
    for r in rows:
        for fn in (r["stored_name"], r["cover_name"]):
            if fn:
                p = os.path.join(FILES_DIR, fn)
                if os.path.exists(p): os.remove(p)
        c.execute("DELETE FROM book_shelves WHERE book_id=?", (r["id"],))
        c.execute("DELETE FROM notes WHERE book_id=?", (r["id"],))
    c.execute("DELETE FROM books WHERE demo=1")
    log_activity(c, "Removed demonstration books")
    return len(rows)
# ---------- update checker (GitHub Releases, no key, offline-safe) ----------
def parse_version(v):
    parts = []
    for piece in str(v or "").strip().lstrip("vV").split("."):
        num = ""
        for ch in piece:
            if ch.isdigit(): num += ch
            else: break
        parts.append(int(num) if num else 0)
    return tuple((parts + [0, 0, 0])[:3])
def version_newer(latest, current=VERSION):
    return parse_version(latest) > parse_version(current)
_update_attempt = {"at": 0.0, "result": None}
def _release_info(payload):
    tag = str(payload.get("tag_name") or "").strip()
    latest = tag.lstrip("vV")
    download = ""
    for asset in payload.get("assets") or []:
        url = asset.get("browser_download_url") or ""
        if url.lower().endswith(".exe"):
            download = url; break
    notes = re.sub(r"\s+", " ", str(payload.get("body") or "")).strip()
    return {"latest_version": latest, "release_name": payload.get("name") or tag,
            "notes": notes[:600], "download_url": download or payload.get("html_url") or "",
            "release_url": payload.get("html_url") or "",
            "published_at": payload.get("published_at") or ""}
def check_for_update(c, force=False):
    """Never raises: offline just means no reminder. Cached 6h; a failed
    automatic check is retried at most hourly. Manual (force) always asks."""
    s = get_settings(c)
    base = {"current_version": VERSION, "latest_version": "", "update_available": False,
            "should_show": False, "notes": "", "download_url": "", "release_url": "",
            "release_name": "", "published_at": "",
            "auto_check": s.get("update_auto_check", "1") == "1",
            "last_checked": s.get("update_last_checked", ""), "offline": False, "cached": False}
    if not force and not base["auto_check"]:
        return base
    now = datetime.now()
    if not force and s.get("update_cached") and s.get("update_last_checked"):
        try:
            age = now - datetime.strptime(s["update_last_checked"], "%Y-%m-%d %H:%M:%S")
            if age < timedelta(hours=6):
                cached = json.loads(s["update_cached"]); cached["cached"] = True
                cached["auto_check"] = base["auto_check"]
                cached["last_checked"] = s["update_last_checked"]
                return _update_visibility(c, cached)
        except Exception:
            pass
    import time as _time
    if not force and _update_attempt["result"] is not None and _time.time() - _update_attempt["at"] < 3600:
        return _update_visibility(c, dict(_update_attempt["result"]))
    try:
        req = urllib.request.Request(UPDATE_API_URL, headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"AfghanReader/{VERSION}"})
        with urllib.request.urlopen(req, timeout=6) as resp:
            payload = json.loads(resp.read().decode("utf-8", "replace"))
        info = _release_info(payload)
        if not info["latest_version"]:
            raise ValueError("no release tag")
        result = dict(base); result.update(info)
        result["update_available"] = version_newer(info["latest_version"])
        result["last_checked"] = now_iso()
        set_setting(c, "update_last_checked", result["last_checked"])
        set_setting(c, "update_cached", json.dumps(result)); c.commit()
    except Exception:
        result = dict(base); result["offline"] = True
    _update_attempt["at"] = _time.time(); _update_attempt["result"] = dict(result)
    return _update_visibility(c, result)
def _update_visibility(c, result):
    s = get_settings(c)
    show = bool(result.get("update_available"))
    if show and s.get("update_skip_version") == result.get("latest_version"):
        show = False
    if show and s.get("update_snooze_until"):
        try:
            if datetime.now() < datetime.strptime(s["update_snooze_until"], "%Y-%m-%d %H:%M:%S"):
                show = False
        except Exception:
            pass
    result["should_show"] = show
    return result
def update_action(c, action, version):
    if action == "snooze":
        until = (datetime.now() + timedelta(days=3)).strftime("%Y-%m-%d %H:%M:%S")
        set_setting(c, "update_snooze_until", until); c.commit()
        return {"ok": True, "snooze_until": until}
    if action == "skip":
        set_setting(c, "update_skip_version", str(version or "")); c.commit()
        return {"ok": True, "skip_version": str(version or "")}
    raise ApiError(400, "Unknown update action.")
# ---------- backup ----------
BACKUP_LABELS = ("manual", "auto", "before-organize", "before-restore")
# Labels that must not pile up duplicates: one per day is enough. Manual and
# before-restore backups are always made fresh (the user / a restore asked).
BACKUP_DEDUPE_LABELS = ("auto", "before-organize")
_BACKUP_RE = re.compile(r"^afghan-reader-backup-(manual|auto|before-organize|before-restore)-(\d{8})-(\d{6})(?:-\d+)?\.zip$")
def _backup_label_date(name):
    m = _BACKUP_RE.match(name or "")
    return (m.group(1), m.group(2)) if m else ("", "")
def _valid_backup_file(path):
    try:
        if os.path.getsize(path) <= 0: return False
        with zipfile.ZipFile(path) as z:
            return "lumen.db" in z.namelist()
    except Exception:
        return False
def _same_day_backup(label):
    """Newest valid backup with this label from today, or None. Today is
    checked in both server-local and Kabul dates (filenames use local time,
    the auto-backup day uses Kabul time)."""
    days = {datetime.now().strftime("%Y%m%d"), kabul_today().replace("-", "")}
    best = None
    try:
        names = os.listdir(BACKUP_DIR)
    except OSError:
        return None
    for fn in names:
        lab, day = _backup_label_date(fn)
        if lab != label or day not in days: continue
        p = os.path.join(BACKUP_DIR, fn)
        if os.path.isfile(p) and _valid_backup_file(p):
            key = (os.path.getmtime(p), fn)
            if best is None or key > best[0]: best = (key, fn)
    return best[1] if best else None
def make_backup_result(c, user, label="manual"):
    """(name, reused). auto / before-organize reuse today's existing backup
    instead of writing another multi-GB duplicate."""
    label = str(label or "manual").strip().lower()
    if label not in BACKUP_LABELS:
        raise ApiError(400, "Unknown backup type.")
    os.makedirs(BACKUP_DIR, exist_ok=True); os.makedirs(FILES_DIR, exist_ok=True)
    if label in BACKUP_DEDUPE_LABELS:
        existing = _same_day_backup(label)
        if existing: return existing, True
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    name = f"afghan-reader-backup-{label}-{stamp}.zip"
    n = 2
    while os.path.exists(os.path.join(BACKUP_DIR, name)):
        name = f"afghan-reader-backup-{label}-{stamp}-{n}.zip"; n += 1
    path = os.path.join(BACKUP_DIR, name)
    c.commit()
    tmp = path + ".tmp"
    try:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            # Only the database + book files. data/ai_settings.json (the AI
            # API key) is outside FILES_DIR and is never backed up, zipped
            # or transferred; skip it explicitly if it ever lands there.
            z.write(DB_PATH, "lumen.db")
            for fn in sorted(os.listdir(FILES_DIR)):
                if fn == "ai_settings.json": continue
                fp = os.path.join(FILES_DIR, fn)
                if os.path.isfile(fp):
                    z.write(fp, "files/" + fn)
        os.replace(tmp, path)  # a half-written backup never looks valid
    except Exception:
        try: os.remove(tmp)
        except OSError: pass
        raise
    log_activity(c, f"Created backup {name}")
    return name, False
def make_backup(c, user, label="manual"):
    return make_backup_result(c, user, label)[0]
def list_backups():
    out = []
    try:
        names = os.listdir(BACKUP_DIR)
    except OSError:
        names = []
    for fn in sorted(names, reverse=True):
        if fn.endswith(".zip"):
            p = os.path.join(BACKUP_DIR, fn)
            if not os.path.isfile(p): continue
            label, day = _backup_label_date(fn)
            out.append({"name": fn, "size": os.path.getsize(p), "label": label,
                        "date": f"{day[:4]}-{day[4:6]}-{day[6:]}" if day else "",
                        "modified": datetime.fromtimestamp(os.path.getmtime(p)).strftime("%Y-%m-%d %H:%M")})
    return out
def backup_summary(backups=None):
    """Total size + a plain warning when backups pass 2 GB or same-day
    auto/before-organize duplicates are wasting space."""
    backups = list_backups() if backups is None else backups
    total = sum(int(b.get("size") or 0) for b in backups)
    groups = {}
    for b in backups:
        label, day = _backup_label_date(b.get("name") or "")
        if label in BACKUP_DEDUPE_LABELS and day:
            groups[(label, day)] = groups.get((label, day), 0) + 1
    duplicates = sum(n - 1 for n in groups.values() if n > 1)
    warnings = []
    if total > 2 * 1024 ** 3:
        warnings.append(f"Backups are using {total / 1024 ** 3:.1f} GB. "
                        "Delete old backups you do not need.")
    if duplicates:
        warnings.append(f"{duplicates} duplicate same-day backup(s) found. "
                        "One backup per day is enough; old duplicates can be deleted.")
    return {"total_size": total, "warning": " ".join(warnings),
            "duplicate_count": duplicates}
def _prune_auto_backups(keep=7):
    """Auto backups only: keep the newest per day, then the newest 7 total.
    Manual / before-organize / before-restore backups are never pruned."""
    autos = []
    try:
        names = os.listdir(BACKUP_DIR)
    except OSError:
        return []
    for fn in names:
        label, day = _backup_label_date(fn)
        if label != "auto": continue
        p = os.path.join(BACKUP_DIR, fn)
        if os.path.isfile(p):
            autos.append((day, os.path.getmtime(p), fn))
    autos.sort(reverse=True)  # newest day first, then newest file that day
    seen_days, keep_names = set(), []
    for day, _mtime, fn in autos:
        if day in seen_days: continue
        seen_days.add(day); keep_names.append(fn)
    keep_names = set(keep_names[:keep])
    removed = []
    for _day, _mtime, fn in autos:
        if fn not in keep_names:
            try:
                os.remove(os.path.join(BACKUP_DIR, fn)); removed.append(fn)
            except OSError:
                pass
    return removed
def maybe_auto_backup(c, user=None):
    s = get_settings(c)
    if s.get("auto_backup_enabled") != "1": return None
    today = kabul_today()
    try:
        _prune_auto_backups()  # clean same-day duplicates even if today's exists
        if s.get("auto_backup_last_date") == today: return None
        name = make_backup(c, user, "auto")
        set_setting(c, "auto_backup_last_date", today); set_setting(c, "auto_backup_last_file", name)
        _prune_auto_backups()
        c.commit(); return name
    except Exception:
        return None
def restore_backup(c, user, filename):
    filename = os.path.basename(filename or "")
    path = os.path.join(BACKUP_DIR, filename)
    if not os.path.exists(path): raise ApiError(404, "Backup file not found.")
    with zipfile.ZipFile(path) as z:
        if "lumen.db" not in z.namelist(): raise ApiError(400, "This is not an Afghan Reader backup.")
        safety = make_backup(c, user, "before-restore")
        c.close()
        with open(DB_PATH, "wb") as f: f.write(z.read("lumen.db"))
        for n in z.namelist():
            if n.startswith("files/") and not n.endswith("/"):
                with open(os.path.join(FILES_DIR, os.path.basename(n)), "wb") as f: f.write(z.read(n))
    init_db()
    return safety

# ---------- phone <-> computer transfer file (one JSON, both directions) ----------
def transfer_export(c):
    books = []
    for r in c.execute("SELECT * FROM books ORDER BY id").fetchall():
        d = book_dict(c, r)
        raw = b""
        try: raw = open(book_file_path(r), "rb").read()
        except Exception: pass
        cover = b""
        if r["cover_name"]:
            try: cover = open(os.path.join(FILES_DIR, r["cover_name"]), "rb").read()
            except Exception: pass
        books.append({"title": d["title"], "author": d["author"], "publisher": d["publisher"],
            "year": d["year"], "isbn": d["isbn"], "language": d["language"], "genre": d["genre"],
            "description": d["description"], "format": d["format"], "file_name": d["file_name"],
            "pages": d["pages"], "progress": d["progress"], "position": d["position"],
            "status": d["status"], "favorite": d["favorite"], "rating": d["rating"],
            "shelves": d["shelves"], "file_hash": r["file_hash"] if "file_hash" in r.keys() else "",
            "data": base64.b64encode(raw).decode(),
            "cover_data": base64.b64encode(cover).decode() if cover else ""})
    notes = []
    titles = {r["id"]: r["title"] for r in c.execute("SELECT id,title FROM books")}
    for n in c.execute("SELECT * FROM notes ORDER BY id"):
        notes.append({"book_title": titles.get(n["book_id"], ""), "kind": n["kind"],
            "page": n["page"], "chapter": n["chapter"], "quote": n["quote"],
            "text": n["text"], "color": n["color"], "created_at": n["created_at"]})
    return {"app": "afghan-reader-transfer", "version": 1, "created_at": now_iso(),
            "books": books, "notes": notes,
            "shelves": [dict(r) for r in c.execute("SELECT name,color FROM shelves")]}
def transfer_import(c, data):
    if not isinstance(data, dict) or data.get("app") != "afghan-reader-transfer":
        raise ApiError(400, "This is not an Afghan Reader transfer file.")
    for sh in data.get("shelves") or []:
        if sh.get("name"):
            c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)",
                      (sh["name"], sh.get("color") or "#7c5cff", now_iso()))
    added = skipped = 0; title_to_id = {}
    for bk in data.get("books") or []:
        title = (bk.get("title") or "Untitled").strip()
        ex = None
        if bk.get("file_hash"):
            ex = c.execute("SELECT id FROM books WHERE file_hash=?", (bk["file_hash"],)).fetchone()
        if not ex:
            ex = c.execute("SELECT id FROM books WHERE title=? AND author=?",
                           (title, bk.get("author") or "")).fetchone()
        if ex:
            title_to_id[title] = ex["id"]; skipped += 1; continue
        try: raw = base64.b64decode(bk.get("data") or "")
        except Exception: raw = b""
        ext = (bk.get("format") or "txt").lower().lstrip(".")
        if ext not in FORMATS: ext = "txt"
        stored = f"transfer_{secrets.token_hex(6)}.{ext}"
        open(os.path.join(FILES_DIR, stored), "wb").write(raw)
        cover_name = ""
        if bk.get("cover_data"):
            try:
                craw = base64.b64decode(bk["cover_data"])
                if detect_mime(craw) in ("image/png", "image/jpeg", "image/webp"):
                    cext = ".png" if craw[:4] == b"\x89PNG" else ".webp" if craw[:4] == b"RIFF" else ".jpg"
                    cover_name = f"cover_{secrets.token_hex(6)}{cext}"
                    open(os.path.join(FILES_DIR, cover_name), "wb").write(craw)
            except Exception: cover_name = ""
        content = ""
        if ext == "txt":
            content = raw.decode("utf-8", "replace")[:2000000]
        cur = c.execute("""INSERT INTO books(title,author,publisher,year,isbn,language,genre,description,
          format,file_name,stored_name,cover_name,cover_source,file_size,pages,progress,position,status,
          favorite,rating,content_text,added_at,file_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
          (title, bk.get("author") or "", bk.get("publisher") or "", bk.get("year") or "",
           bk.get("isbn") or "", bk.get("language") or "", bk.get("genre") or "",
           bk.get("description") or "", ext, bk.get("file_name") or (title + "." + ext), stored,
           cover_name, "upload" if cover_name else "", len(raw), int(bk.get("pages") or 0),
           float(bk.get("progress") or 0), json.dumps(bk.get("position") or {}),
           bk.get("status") or "want", int(bk.get("favorite") or 0), int(bk.get("rating") or 0),
           content, now_iso(), bk.get("file_hash") or hashlib.sha256(raw).hexdigest()))
        title_to_id[title] = cur.lastrowid; added += 1
        for name in bk.get("shelves") or []:
            sh = c.execute("SELECT id FROM shelves WHERE name=?", (name,)).fetchone()
            if sh: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)", (cur.lastrowid, sh["id"]))
    notes_added = 0
    for n in data.get("notes") or []:
        bid = title_to_id.get(n.get("book_title") or "")
        dup = c.execute("SELECT id FROM notes WHERE kind=? AND quote=? AND text=?",
                        (n.get("kind") or "note", n.get("quote") or "", n.get("text") or "")).fetchone()
        if dup: continue
        c.execute("INSERT INTO notes(book_id,kind,page,chapter,quote,text,color,created_at) VALUES(?,?,?,?,?,?,?,?)",
                  (bid, n.get("kind") or "note", int(n.get("page") or 0), int(n.get("chapter") or 0),
                   n.get("quote") or "", n.get("text") or "", n.get("color") or "yellow",
                   n.get("created_at") or now_iso()))
        notes_added += 1
    log_activity(c, f"Imported transfer file: {added} book(s), {notes_added} note(s)")
    return {"added": added, "skipped": skipped, "notes_added": notes_added}
def parse_pages(spec, total):
    pages = []
    for part in str(spec or "").split(","):
        part = part.strip()
        if not part: continue
        if "-" in part:
            a, b = part.split("-", 1); a, b = int(a), int(b)
            pages += list(range(a-1, b))
        else: pages.append(int(part)-1)
    pages = [p for p in pages if 0 <= p < total]
    if not pages: raise ApiError(400, "Choose valid pages, for example 1-3,5.")
    return pages


def content_disposition(disp, filename):
    """ASCII fallback + RFC 5987 UTF-8 name: raw Hindi/Pashto in a header
    breaks the response (headers are latin-1)."""
    name = safe_name(filename or "file")
    ascii_name = name.encode("ascii", "ignore").decode().strip(" .") or "file"
    return f"{disp}; filename=\"{ascii_name}\"; filename*=UTF-8''{urlquote(name)}"

# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_json(self, obj, code=200):
        raw = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
    def send_bytes(self, raw, mime, filename=None, inline=True):
        self.send_response(200); self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(raw)))
        if filename:
            disp = "inline" if inline else "attachment"
            self.send_header("Content-Disposition", content_disposition(disp, filename))
        self.end_headers(); self.wfile.write(raw)
    def send_file(self, fp, mime, filename=None, inline=True):
        """Stream a library file with HTTP Range support so audiobooks (and
        large PDFs) start playing immediately and can seek, instead of the
        player waiting for the whole file to download first."""
        size = os.path.getsize(fp)
        start, end, code = 0, size - 1, 200
        rng = (self.headers.get("Range") or "").strip()
        m = re.match(r"bytes=(\d*)-(\d*)$", rng)
        if m and size:
            a, b = m.group(1), m.group(2)
            if a == "" and b != "":  # suffix range: last N bytes
                start = max(0, size - int(b))
            elif a != "":
                start = int(a); end = min(size - 1, int(b)) if b != "" else size - 1
            if start > end or start >= size:
                self.send_response(416); self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0"); self.end_headers(); return
            code = 206
        length = max(0, end - start + 1) if size else 0
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if code == 206: self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if filename:
            disp = "inline" if inline else "attachment"
            self.send_header("Content-Disposition", content_disposition(disp, filename))
        self.end_headers()
        if getattr(self, "command", "") == "HEAD" or not length: return
        with open(fp, "rb") as fh:
            fh.seek(start); left = length
            while left > 0:
                chunk = fh.read(min(262144, left))
                if not chunk: break
                self.wfile.write(chunk); left -= len(chunk)
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 260 * 1024 * 1024: raise ApiError(413, "File too large.")
        raw = self.rfile.read(n) if n else b"{}"
        try: return json.loads(raw or b"{}")
        except Exception: raise ApiError(400, "Bad request data.")
    def user(self, c):
        token = (self.headers.get("Authorization") or "").replace("Bearer ", "").strip()
        if not token:
            q = parse_qs(urlparse(self.path).query); token = (q.get("token") or [""])[0]
        if not token: return None
        th = token_hash(token)
        r = c.execute("SELECT u.*, s.expires_at AS _exp, s.persistent AS _pers FROM sessions s "
                      "JOIN users u ON u.id=s.user_id WHERE s.token=?", (th,)).fetchone()
        if not r: return None
        exp = r["_exp"] or ""
        if exp and exp < now_iso():
            c.execute("DELETE FROM sessions WHERE token=?", (th,)); return None
        if r["_pers"]:
            # Sliding renewal: keep an actively used sign-in alive (90 days).
            try:
                left = datetime.strptime(exp, "%Y-%m-%d %H:%M:%S") - datetime.now()
                if left < timedelta(days=30):
                    new_exp = (datetime.now() + timedelta(days=SESSION_DAYS_PERSISTENT)).strftime("%Y-%m-%d %H:%M:%S")
                    c.execute("UPDATE sessions SET expires_at=? WHERE token=?", (new_exp, th))
            except Exception: pass
        d = dict(r); d.pop("_exp", None); d.pop("_pers", None); return d
    def require(self, c):
        u = self.user(c)
        if not u: raise ApiError(401, "Please sign in.")
        return u
    def do_GET(self): self.handle_req("GET")
    def do_HEAD(self): self.handle_req("GET")
    def do_POST(self): self.handle_req("POST")
    def handle_req(self, method):
        parsed = urlparse(self.path); path = parsed.path; q = parse_qs(parsed.query)
        try:
            with DB_LOCK:
                if not path.startswith("/api/"): return self.serve_static(path)
                c = db()
                try: self.api(c, method, path, q)
                finally:
                    try: c.commit()
                    except Exception: pass
                    c.close()
            # Stream files OUTSIDE the DB lock: Chromium opens parallel
            # Range requests for audio; holding the lock while streaming
            # blocked them and every format failed with
            # "element has no supported sources" on the packaged app.
            stream = getattr(self, "_pending_stream", None)
            if stream:
                self._pending_stream = None
                fp, mime, fname, inline = stream[:4]
                sniff = stream[4] if len(stream) > 4 else None
                if sniff:
                    _sn, _force = sniff if isinstance(sniff, tuple) and len(sniff) == 2 and isinstance(sniff[1], bool) else (sniff, False)
                    fp, pmime = playable_audio_path(fp, _sn, force=_force)
                    if pmime: mime = pmime
                self.send_file(fp, mime, fname, inline)
        except ApiError as e: self.send_json({"error": e.msg}, e.code)
        except BrokenPipeError: pass
        except Exception as e: self.send_json({"error": f"Something went wrong: {e}"}, 500)
    def serve_static(self, path):
        if path in ("/", ""): path = "/index.html"
        fp = os.path.normpath(os.path.join(STATIC_DIR, path.lstrip("/")))
        if not fp.startswith(STATIC_DIR) or not os.path.isfile(fp):
            fp = os.path.join(STATIC_DIR, "index.html")
        raw = open(fp, "rb").read()
        mime = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",
                ".css":"text/css; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".png":"image/png",".svg":"image/svg+xml"}.get(
                os.path.splitext(fp)[1].lower(), "application/octet-stream")
        self.send_bytes(raw, mime)
    def api(self, c, method, path, q):
        data = self.body() if method == "POST" else {}
        if path == "/api/status":
            s = get_settings(c)
            return self.send_json({"setup_done": s.get("setup_done") == "1", "app_name": s.get("app_name"),
                                   "app_version": VERSION, "app_display_name": APP_NAME, "developer": DEVELOPER,
                                   "user": (self.user(c) or {}).get("name")})
        if path == "/api/setup" and method == "POST":
            if get_settings(c).get("setup_done") == "1": raise ApiError(400, "Setup is already done. Sign in.")
            name = (data.get("name") or "Reader").strip(); username = (data.get("username") or "admin").strip()
            pw = data.get("password") or ""
            if len(pw) < 4: raise ApiError(400, "Password must be at least 4 characters.")
            h, salt = hash_password(pw)
            cur = c.execute("INSERT INTO users(username,name,password_hash,salt,created_at) VALUES(?,?,?,?,?)",
                            (username, name, h, salt, now_iso()))
            set_setting(c, "setup_done", "1")
            if data.get("app_name"): set_setting(c, "app_name", data["app_name"].strip())
            keep = data.get("keep_signed_in", True) is not False
            try: load_free_books(c)
            except Exception: pass
            token, exp = create_session(c, cur.lastrowid, keep)
            maybe_auto_backup(c)
            return self.send_json({"token": token, "name": name, "keep_signed_in": keep, "expires_at": exp.strftime("%Y-%m-%d %H:%M:%S")})
        if path == "/api/login" and method == "POST":
            r = c.execute("SELECT * FROM users WHERE username=?", ((data.get("username") or "").strip(),)).fetchone()
            if not r: raise ApiError(401, "Wrong username or password.")
            h, _ = hash_password(data.get("password") or "", r["salt"])
            if not secrets.compare_digest(h, r["password_hash"]): raise ApiError(401, "Wrong username or password.")
            keep = data.get("keep_signed_in", True) is not False
            token, exp = create_session(c, r["id"], keep)
            maybe_auto_backup(c, dict(r))
            return self.send_json({"token": token, "name": r["name"], "keep_signed_in": keep, "expires_at": exp.strftime("%Y-%m-%d %H:%M:%S")})
        user = self.require(c)
        if path == "/api/logout":
            token = (self.headers.get("Authorization") or "").replace("Bearer ", "").strip()
            c.execute("DELETE FROM sessions WHERE token=?", (token_hash(token),))
            return self.send_json({"ok": True})
        if path == "/api/logout-all" and method == "POST":
            c.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
            return self.send_json({"ok": True})
        if path == "/api/dashboard":
            maybe_auto_backup(c, user)
            return self.send_json({"dashboard": dashboard(c), "settings": public_settings(c)})
        if path == "/api/books" and method == "GET":
            rows = c.execute("SELECT * FROM books ORDER BY added_at DESC, id DESC").fetchall()
            return self.send_json({"books": [book_dict(c, r) for r in rows],
              "shelves": [dict(r) for r in c.execute("SELECT * FROM shelves ORDER BY name")]})
        if path == "/api/books/import" and method == "POST":
            ids, dups, errors = [], [], []
            for item in data.get("files") or []:
                try:
                    bid, is_dup = import_book_result(c, user, item, fast=bool(data.get("fast")))
                    (dups if is_dup else ids).append(bid)
                except ApiError as e: errors.append(e.msg)
                except Exception as e:
                    errors.append(f"{(item or {}).get('name','book')}: could not be imported ({e})")
            return self.send_json({"imported": ids, "duplicates": dups, "errors": errors})
        if path == "/api/books/import-path" and method == "POST":
            # Desktop shell: user double-clicked a .epub/.pdf file in Windows.
            # Authenticated local request only; imports (or finds) and returns id.
            data = data or {}; fpath = str(data.get("path") or "")
            ext = os.path.splitext(fpath)[1].lower().lstrip(".")
            if ext not in FORMATS or not os.path.isfile(fpath):
                raise ApiError(400, "That book file could not be found. Use Import Books instead.")
            with open(fpath, "rb") as fh: raw = fh.read()
            bid = import_book(c, user, {"name": os.path.basename(fpath),
                                         "data": base64.b64encode(raw).decode()})
            c.commit(); return self.send_json({"id": bid})
        if path == "/api/search":
            needle = (q.get('q') or [''])[0].strip()
            term = f"%{needle}%"
            rows = c.execute("""SELECT DISTINCT b.* FROM books b LEFT JOIN notes n ON n.book_id=b.id
              WHERE b.title LIKE ? OR b.author LIKE ? OR b.file_name LIKE ? OR b.genre LIKE ?
              OR b.isbn LIKE ? OR b.publisher LIKE ?
              OR b.content_text LIKE ? OR n.text LIKE ? OR n.quote LIKE ? ORDER BY b.title""",
              (term,)*9).fetchall()
            out = []
            for r in rows:
                d = book_dict(c, r)
                text = r["content_text"] or ""
                idx = text.lower().find(needle.lower()) if needle else -1
                if idx >= 0:
                    start = max(0, idx - 90)
                    d["snippet"] = ("…" if start else "") + re.sub(r"\s+", " ",
                        text[start:idx + len(needle) + 110]).strip() + "…"
                    d["match_count"] = min(999, text.lower().count(needle.lower()))
                else:
                    d["snippet"] = ""; d["match_count"] = 0
                out.append(d)
            return self.send_json({"books": out})
        m = re.match(r"^/api/books/(\d+)/summary/job(?:/(start|step|pause|resume|cancel))?$", path)
        if m:
            bid, action = int(m.group(1)), m.group(2)
            _summary_book_or_404(c, bid)
            if action is None and method == "GET":
                return self.send_json({"job": summary_job_dict(c, bid)})
            if action == "start" and method == "POST":
                return self.send_json(summary_job_start(
                    c, bid, data.get("mode") or "extractive",
                    restart=bool(data.get("restart"))))
            if action == "step" and method == "POST":
                return self.send_json(summary_job_step(c, bid))
            if action in ("pause", "resume", "cancel") and method == "POST":
                return self.send_json(summary_job_control(c, bid, action))
            raise ApiError(404, "Not found.")
        m = re.match(r"^/api/books/(\d+)/summary/saved$", path)
        if m and method == "GET":
            bid = int(m.group(1)); _summary_book_or_404(c, bid)
            return self.send_json(saved_summaries(c, bid, (q.get("mode") or [None])[0]))
        m = re.match(r"^/api/books/(\d+)/summary\.pdf$", path)
        if m and method == "GET":
            bid = int(m.group(1)); r = _summary_book_or_404(c, bid)
            raw, name = summary_pdf_for_book(
                c, r, (q.get("style") or ["professional"])[0])
            return self.send_bytes(raw, "application/pdf", name, inline=False)
        m = re.match(r"^/api/books/(\d+)(?:/(\w+))?$", path)
        if m:
            bid, action = int(m.group(1)), m.group(2)
            r = c.execute("SELECT * FROM books WHERE id=?", (bid,)).fetchone()
            if not r: raise ApiError(404, "Book not found.")
            if action is None and method == "GET": return self.send_json({"book": book_dict(c, r)})
            if action in ("file", "download"):
                fp = book_file_path(r)
                if not os.path.exists(fp): raise ApiError(404, "Book file is missing from the library folder.")
                with open(fp, "rb") as fh: head = fh.read(262144)
                sniff = sniff_audio(head)
                if sniff and r["format"] in AUDIO_EXTS and sniff[0] != r["format"]:
                    c.execute("UPDATE books SET format=? WHERE id=?", (sniff[0], bid)); c.commit()
                # Transcode (if needed) happens after the DB lock is released.
                self._pending_stream = (fp, detect_mime(head, r["file_name"]), r["file_name"], action == "file",
                                        (sniff, (q.get('transcode') or [''])[0] == '1') if action == "file" else None)
                return
            if action == "cover":
                if not r["cover_name"]: raise ApiError(404, "No cover image.")
                fp = os.path.join(FILES_DIR, r["cover_name"])
                with open(fp, "rb") as fh: head = fh.read(16)
                self._pending_stream = (fp, detect_mime(head, r["cover_name"]), None, True)
                return
            if action == "content":
                c.execute("UPDATE books SET last_opened=?, status=CASE WHEN status='want' THEN 'reading' ELSE status END WHERE id=?", (now_iso(), bid))
                return self.send_json(read_book_content(c, r))
            if action == "summary" and method == "POST":
                return self.send_json({"summary": book_summary(r)})
            if action in ("ask", "ai") and method == "POST":
                # Inference can take a while; do not hold the DB lock (and
                # freeze the whole library) while the model answers.
                DB_LOCK.release()
                try:
                    if action == "ask":
                        result = book_ask(r, data.get("question"),
                                          data.get("mode") or "offline")
                    else:
                        result = book_ai_action(r, data)
                finally:
                    DB_LOCK.acquire()
                return self.send_json(result)
            if action == "update" and method == "POST":
                fields = ["title","author","publisher","year","isbn","language","genre","description","status","favorite","rating","progress"]
                sets, vals = [], []
                for f in fields:
                    if f in data: sets.append(f"{f}=?"); vals.append(data[f])
                if "position" in data:
                    sets.append("position=?"); vals.append(json.dumps(data["position"]))
                if sets:
                    vals.append(bid); c.execute(f"UPDATE books SET {','.join(sets)} WHERE id=?", vals)
                if "shelves" in data:
                    c.execute("DELETE FROM book_shelves WHERE book_id=?", (bid,))
                    for name in data["shelves"]:
                        s = c.execute("SELECT id FROM shelves WHERE name=?", (name,)).fetchone()
                        if s: c.execute("INSERT OR IGNORE INTO book_shelves VALUES(?,?)", (bid, s["id"]))
                if data.get("cover_from_book_id"):
                    src_book = c.execute("SELECT cover_name FROM books WHERE id=?",
                                         (int(data["cover_from_book_id"]),)).fetchone()
                    if src_book and src_book["cover_name"]:
                        sp = os.path.join(FILES_DIR, src_book["cover_name"])
                        if os.path.exists(sp):
                            cn = f"cover_{secrets.token_hex(6)}{os.path.splitext(sp)[1]}"
                            open(os.path.join(FILES_DIR, cn), "wb").write(open(sp, "rb").read())
                            c.execute("UPDATE books SET cover_name=?, cover_source='library' WHERE id=?", (cn, bid))
                elif data.get("cover_data") or data.get("cover_url"):
                    raw = (base64.b64decode(data["cover_data"].split(",")[-1])
                           if data.get("cover_data") else download_cover_url(data["cover_url"]))
                    if len(raw) > 6 * 1024 * 1024 or detect_mime(raw) not in ("image/png", "image/jpeg", "image/webp"):
                        raise ApiError(400, "Cover image is not a valid PNG/JPG/WebP image.")
                    ext = ".png" if raw[:4] == b"\x89PNG" else ".webp" if raw[:4] == b"RIFF" else ".jpg"
                    cn = f"cover_{secrets.token_hex(6)}{ext}"
                    open(os.path.join(FILES_DIR, cn), "wb").write(raw)
                    src = data.get("cover_source") if data.get("cover_source") in ("pdf-page", "upload", "online") else "upload"
                    old = r["cover_name"]
                    c.execute("UPDATE books SET cover_name=?, cover_source=? WHERE id=?", (cn, src, bid))
                    if old and old != cn and os.path.exists(os.path.join(FILES_DIR, old)):
                        os.remove(os.path.join(FILES_DIR, old))
                elif data.get("cover_source") in ("failed", "pdf-image-final"):
                    # Remember a failed render so we do not retry on every load.
                    if not r["cover_name"] or data["cover_source"] == "pdf-image-final":
                        c.execute("UPDATE books SET cover_source=? WHERE id=?", (data["cover_source"], bid))
                r2 = c.execute("SELECT * FROM books WHERE id=?", (bid,)).fetchone()
                return self.send_json({"book": book_dict(c, r2)})
            if action == "delete" and method == "POST":
                for fn in (r["stored_name"], r["cover_name"]):
                    if fn and os.path.exists(os.path.join(FILES_DIR, fn)): os.remove(os.path.join(FILES_DIR, fn))
                c.execute("DELETE FROM book_shelves WHERE book_id=?", (bid,))
                _ensure_job_tables(c)
                c.execute("DELETE FROM organize_state WHERE book_id=?", (bid,))
                c.execute("DELETE FROM summary_jobs WHERE book_id=?", (bid,))
                c.execute("DELETE FROM saved_summaries WHERE book_id=?", (bid,))
                if (data or {}).get("keep_notes"):
                    c.execute("UPDATE notes SET book_id=NULL WHERE book_id=?", (bid,))
                else:
                    c.execute("DELETE FROM notes WHERE book_id=?", (bid,))
                c.execute("DELETE FROM books WHERE id=?", (bid,))
                log_activity(c, f"Deleted “{r['title']}” from library")
                return self.send_json({"ok": True})
            if action == "notes" and method == "GET":
                return self.send_json({"notes": [dict(x) for x in c.execute(
                    "SELECT * FROM notes WHERE book_id=? ORDER BY page, chapter, id", (bid,))]})
            if action == "notes" and method == "POST":
                if data.get("kind") == "vocabulary" and (data.get("quote") or "").strip():
                    old = c.execute("SELECT id FROM notes WHERE kind='vocabulary' AND lower(quote)=lower(?)",
                                    (data["quote"].strip(),)).fetchone()
                    if old: return self.send_json({"id": old["id"], "already": True})
                cur = c.execute("INSERT INTO notes(book_id,kind,page,chapter,quote,text,color,created_at) VALUES(?,?,?,?,?,?,?,?)",
                    (bid, data.get("kind","note"), int(data.get("page") or 0), int(data.get("chapter") or 0),
                     data.get("quote",""), data.get("text",""), data.get("color","yellow"), now_iso()))
                return self.send_json({"id": cur.lastrowid})
            if action == "export_notes":
                notes = c.execute("SELECT * FROM notes WHERE book_id=? ORDER BY id", (bid,)).fetchall()
                lines = [f"# Notes — {r['title']}", f"Author: {r['author']}", ""]
                for n in notes:
                    loc = f"page {n['page']}" if n["page"] else (f"chapter {n['chapter']+1}" if n["chapter"] else "")
                    lines.append(f"## {n['kind'].title()} {loc}".strip())
                    if n["quote"]: lines.append(f"> {n['quote']}")
                    if n["text"]: lines.append(n["text"])
                    lines.append("")
                fmt = (q.get("format") or ["md"])[0]
                raw = "\n".join(lines).encode()
                return self.send_bytes(raw, "text/markdown; charset=utf-8" if fmt=="md" else "text/plain; charset=utf-8",
                                       safe_name(r["title"]) + f"-notes.{fmt}", inline=False)
        m = re.match(r"^/api/notes/(\d+)/delete$", path)
        if m and method == "POST":
            c.execute("DELETE FROM notes WHERE id=?", (int(m.group(1)),)); return self.send_json({"ok": True})
        if path == "/api/metadata/search":
            return self.send_json(metadata_search(c, (q.get("title") or [""])[0],
                (q.get("author") or [""])[0], (q.get("isbn") or [""])[0]))
        if path == "/api/organize/preview" and method == "POST":
            try: bid = int(data.get("id"))
            except Exception: raise ApiError(400, "Choose a book to organize.")
            return self.send_json({"plan": organize_preview(c, bid)})
        if path == "/api/organize/apply" and method == "POST":
            plan = data.get("plan") or {}
            try: bid = int(data.get("id") or plan.get("id"))
            except Exception: raise ApiError(400, "Choose a book to organize.")
            return self.send_json(organize_apply(c, bid, plan))
        if path == "/api/organize/job/start" and method == "POST":
            return self.send_json(organize_job_start(c, restart=bool(data.get("restart"))))
        if path == "/api/organize/job" and method == "GET":
            job = organize_job_dict(c)
            return self.send_json({"job": job, "remaining": job["remaining"],
                                   "percent": job["percent"]})
        m = re.match(r"^/api/organize/job/(pause|resume|cancel|step)$", path)
        if m and method == "POST":
            if m.group(1) == "step":
                return self.send_json(organize_job_step(c, data.get("limit", 5)))
            return self.send_json(organize_job_control(c, m.group(1)))
        if path == "/api/offline-ai/status" and method == "GET":
            return self.send_json(offline_ai_status())
        m = re.match(r"^/api/offline-ai/(download|pause|resume|delete)$", path)
        if m and method == "POST":
            action = m.group(1)
            if action in ("download", "resume"):
                return self.send_json(offline_ai_download_start())
            if action == "pause":
                return self.send_json(offline_ai_pause())
            return self.send_json(offline_ai_delete())
        if path == "/api/ai/settings" and method == "GET":
            return self.send_json({"settings": ai_settings_public()})
        if path == "/api/ai/settings" and method == "POST":
            return self.send_json({"settings": ai_settings_save(data)})
        if path == "/api/ai/test" and method == "POST":
            return self.send_json(ai_test(data))
        if path == "/api/dictionary":
            return self.send_json({"entry": dictionary_lookup(c, (q.get("word") or [""])[0])})
        if path == "/api/notes/vocabulary" and method == "POST":
            # Save a word even when no book is open (daily word / search).
            # book_id stays NULL; notes/all must LEFT JOIN so it still shows.
            quote = (data.get("quote") or "").strip()
            if not quote: raise ApiError(400, "No word to save.")
            old = c.execute("SELECT id FROM notes WHERE kind='vocabulary' AND lower(quote)=lower(?)", (quote,)).fetchone()
            if old: return self.send_json({"id": old["id"], "already": True})
            cur = c.execute("INSERT INTO notes(book_id,kind,page,chapter,quote,text,color,created_at) VALUES(NULL,'vocabulary',0,0,?,?,'yellow',?)",
                            (quote, data.get("text",""), now_iso()))
            return self.send_json({"id": cur.lastrowid})
        if path == "/api/notes/all":
            rows = c.execute("""SELECT n.*, COALESCE(b.title,'Saved words') AS book_title FROM notes n LEFT JOIN books b ON b.id=n.book_id
              ORDER BY n.id DESC""").fetchall()
            return self.send_json({"notes": [dict(r) for r in rows]})
        if path == "/api/shelves" and method == "POST":
            name = (data.get("name") or "").strip()
            if not name: raise ApiError(400, "Shelf name is empty.")
            c.execute("INSERT OR IGNORE INTO shelves(name,color,created_at) VALUES(?,?,?)",
                      (name, data.get("color") or "#7c5cff", now_iso()))
            return self.send_json({"shelves": [dict(r) for r in c.execute("SELECT * FROM shelves ORDER BY name")]})
        m = re.match(r"^/api/shelves/(\d+)/delete$", path)
        if m and method == "POST":
            c.execute("DELETE FROM book_shelves WHERE shelf_id=?", (int(m.group(1)),))
            c.execute("DELETE FROM shelves WHERE id=?", (int(m.group(1)),)); return self.send_json({"ok": True})
        if path == "/api/session" and method == "POST":
            c.execute("INSERT INTO reading_sessions(book_id,minutes,pages,day,created_at) VALUES(?,?,?,?,?)",
                      (data.get("book_id"), float(data.get("minutes") or 0), int(data.get("pages") or 0), kabul_today(), now_iso()))
            return self.send_json({"dashboard": dashboard(c)})
        if path == "/api/settings" and method == "POST":
            for k in ("app_name","auto_backup_enabled","daily_goal_minutes","daily_goal_pages","accent",
                      "update_auto_check"):
                if k in data: set_setting(c, k, data[k])
            return self.send_json({"settings": public_settings(c)})
        if path == "/api/free-books/load" and method == "POST":
            return self.send_json(load_free_books(c))
        if path == "/api/demo/load" and method == "POST":
            return self.send_json({"ids": load_demo(c, user)})
        if path == "/api/demo/clear" and method == "POST":
            return self.send_json({"removed": clear_demo(c, user)})
        if path == "/api/update/check":
            return self.send_json(check_for_update(c, force=(q.get("force") or [""])[0] == "1"))
        if path == "/api/update/action" and method == "POST":
            return self.send_json(update_action(c, data.get("action"), data.get("version")))
        if path == "/api/transfer/export":
            raw = json.dumps(transfer_export(c)).encode()
            return self.send_bytes(raw, "application/json",
                "afghan-reader-transfer-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".json", inline=False)
        if path == "/api/transfer/import" and method == "POST":
            payload = data.get("transfer") or data
            return self.send_json(transfer_import(c, payload))
        if path == "/api/backup/create" and method == "POST":
            label = str(data.get("label") or "manual").strip().lower()
            if label not in BACKUP_LABELS:
                raise ApiError(400, "Unknown backup type.")
            name, reused = make_backup_result(c, user, label)
            backups = list_backups()
            return self.send_json({"name": name, "reused": reused, "backups": backups,
                                   **backup_summary(backups)})
        if path == "/api/backup/list":
            s = get_settings(c)
            backups = list_backups()
            return self.send_json({"backups": backups, "auto_enabled": s.get("auto_backup_enabled")=="1",
                                   "auto_last": s.get("auto_backup_last_file",""),
                                   **backup_summary(backups)})
        if path == "/api/backup/restore" and method == "POST":
            safety = restore_backup(c, user, data.get("name"))
            return self.send_json({"ok": True, "safety": safety})
        m = re.match(r"^/api/backup/download/(.+)$", path)
        if m:
            fn = os.path.basename(unquote(m.group(1))); p = os.path.join(BACKUP_DIR, fn)
            if not os.path.exists(p): raise ApiError(404, "Backup not found.")
            return self.send_bytes(open(p,"rb").read(), "application/zip", fn, inline=False)
        if path == "/api/tools/pdf" and method == "POST":
            return self.pdf_tool(c, user, data)
        raise ApiError(404, "Not found.")
    def pdf_tool(self, c, user, data):
        op = data.get("op")
        def raw_of(bid):
            r = c.execute("SELECT * FROM books WHERE id=?", (bid,)).fetchone()
            if not r or r["format"] != "pdf": raise ApiError(400, "Choose a PDF book from your library.")
            return r, open(book_file_path(r), "rb").read()
        try:
            if op == "merge":
                ids = data.get("book_ids") or []
                if len(ids) < 2: raise ApiError(400, "Choose at least 2 PDF books to merge.")
                out = merge_split_pdf([(raw_of(i)[1], None) for i in ids])
                name = "merged-books.pdf"
            elif op in ("split","extract","delete","reorder","rotate","insert_blank","compress"):
                r, raw = raw_of(data.get("book_id")); total = pdf_page_count(raw)
                if not total: raise ApiError(400, "Could not read this PDF (it may be encrypted or compressed in a way this tool cannot open).")
                if op == "compress":
                    out = merge_split_pdf([(raw, None)]); name = safe_name(r["title"]) + "-compressed.pdf"
                elif op == "rotate":
                    pages = parse_pages(data.get("pages") or f"1-{total}", total)
                    deg = int(data.get("degrees") or 90)
                    out = merge_split_pdf([(raw, None)], rotations={p: deg for p in pages})
                    name = safe_name(r["title"]) + "-rotated.pdf"
                elif op == "insert_blank":
                    at = max(0, min(total, int(data.get("at") or total)))
                    blank = build_pdf([(595, 842, b"", [])])
                    out = merge_split_pdf([(raw, list(range(at))), (blank, [0]), (raw, list(range(at, total)))])
                    name = safe_name(r["title"]) + "-with-blank.pdf"
                elif op == "reorder":
                    order = parse_pages(data.get("pages"), total)
                    out = merge_split_pdf([(raw, order)]); name = safe_name(r["title"]) + "-reordered.pdf"
                elif op == "delete":
                    drop = set(parse_pages(data.get("pages"), total))
                    keep = [p for p in range(total) if p not in drop]
                    if not keep: raise ApiError(400, "You cannot delete every page.")
                    out = merge_split_pdf([(raw, keep)]); name = safe_name(r["title"]) + "-edited.pdf"
                else:
                    pages = parse_pages(data.get("pages"), total)
                    out = merge_split_pdf([(raw, pages)])
                    name = safe_name(r["title"]) + f"-pages-{data.get('pages')}.pdf"
            else: raise ApiError(400, "Unknown PDF tool.")
        except ApiError: raise
        except Exception as e:
            raise ApiError(400, f"This PDF could not be processed ({e}). Encrypted or compressed-object PDFs are refused instead of making a broken file. Your original is untouched.")
        if data.get("save_to_library"):
            item = {"name": name, "data": base64.b64encode(out).decode()}
            bid = import_book(c, user, item)
            return self.send_json({"ok": True, "book_id": bid, "name": name, "size": len(out)})
        return self.send_json({"ok": True, "name": name, "size": len(out),
                               "data": base64.b64encode(out).decode()})

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--port", type=int, default=8777)
    ap.add_argument("--no-browser", action="store_true"); args = ap.parse_args()
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{args.port}"
    print(f"Afghan Reader is running at {url} — keep this window open. Press Ctrl+C to stop.")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try: server.serve_forever()
    except KeyboardInterrupt: pass
if __name__ == "__main__":
    main()
