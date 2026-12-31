import pathlib,re
ROOT=pathlib.Path(__file__).resolve().parents[1]
APP=(ROOT/"static/js/app.js").read_text(); SRV=(ROOT/"server/app.py").read_text()
AND=(pathlib.Path.home()/"workspace/afghan-reader-android/www/js/app.js").read_text()
ANDA=(pathlib.Path.home()/"workspace/afghan-reader-android/www/js/android-api.js").read_text()
def test_bookmark_never_rerenders_reader():
    for s in (APP,AND):
        m=re.search(r'async function refreshReaderNotes\(\)\{.*?\n\}',s,re.S);assert m
        assert "renderReader()" not in m.group(0).split("renderReader() here")[0]
        m=re.search(r'async function addBookmark\(\)\{.*?\n\}',s,re.S);assert m
        assert "renderReader()" not in m.group(0).split("renderReader() here")[0] and "captureReaderPlace" in m.group(0)
        assert "refreshReaderPanelsInPlace" in s and "updateBookmarkIndicator" in s
        assert "removeBookmark" in s and "gotoMark(${n.id})" in s
        assert "scroll:p.scroll" in s and "bookmarkLabel" in s
def test_scroll_stored_both():
    assert "ADD COLUMN scroll" in SRV and 'float(data.get("scroll")' in SRV
    assert "scroll:+body.scroll" in ANDA
