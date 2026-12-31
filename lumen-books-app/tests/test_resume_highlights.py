import pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
APP=(ROOT/"static/js/app.js").read_text(); PDF=(ROOT/"static/js/pdf-reader.js").read_text()
AND=pathlib.Path.home()/"workspace/afghan-reader-android/www/js/app.js"
ANDPDF=pathlib.Path.home()/"workspace/afghan-reader-android/www/js/pdf-reader.js"
def test_resume_race_fixed():
    for s in (PDF,ANDPDF.read_text()):
        assert "await buildPages()" in s and "restoring" in s
        assert "\n      buildPages();\n      goto" not in s
def test_position_migration_and_persist():
    for s in (APP,AND.read_text()):
        assert "storedPosition" in s and "prog/100*b.pages" in s
        assert "persistPositionLocal" in s and "visibilitychange" in s
def test_highlights_repaint_and_remove_undo():
    for s in (APP,AND.read_text()):
        assert "applyChapterHighlights" in s and "applyPdfHighlights" in s
        assert "removeHighlight" in s and "undoRemoveHighlight" in s and "data-note-id" in s
