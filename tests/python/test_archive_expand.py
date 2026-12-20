from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))

import archive_expand as archive  # noqa: E402
import chuandeng_uploader as uploader  # noqa: E402


PDF_A = b"%PDF-1.4 fake notes A\n" + b"content " * 100
PDF_B = b"%PDF-1.4 fake exam B\n" + b"exam " * 100


class ArchiveExpandTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="cd-archive-test-"))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def make_zip(self, name: str, entries: list[tuple[str, bytes]]) -> Path:
        path = self.tmp / name
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for arcname, data in entries:
                zf.writestr(arcname, data)
        return path

    def test_zip_with_only_pdfs_is_split_and_junk_ignored(self) -> None:
        path = self.make_zip("pack.zip", [
            ("notes/高数笔记.pdf", PDF_A),
            ("papers/线代 试卷.PDF", PDF_B),
            ("__MACOSX/notes/._高数笔记.pdf", b"junk"),
            (".DS_Store", b"junk"),
            ("Thumbs.db", b"junk"),
        ])
        result = archive.expand_pdf_archive(path)
        try:
            self.assertFalse(result.keep_original)
            self.assertEqual([m.display_name for m in result.members], ["高数笔记.pdf", "线代 试卷.PDF"])
            self.assertEqual([m.original_name for m in result.members], ["notes/高数笔记.pdf", "papers/线代 试卷.PDF"])
            self.assertIsNotNone(result.temp_dir)
            self.assertTrue(result.temp_dir.is_dir())
            for member, expected in zip(result.members, (PDF_A, PDF_B)):
                self.assertEqual(member.path.read_bytes(), expected)
                self.assertEqual(member.size, len(expected))
                self.assertEqual(member.path.parent.resolve(), result.temp_dir.resolve())
                self.assertRegex(member.path.name, r"^[0-9]{3}-[0-9a-f]{10}\.pdf$")
            self.assertIn("2 个 PDF", result.note)
        finally:
            if result.temp_dir:
                shutil.rmtree(result.temp_dir, ignore_errors=True)

    def test_mixed_archive_keeps_original_and_disambiguates_duplicate_names(self) -> None:
        path = self.make_zip("mixed.zip", [
            ("a/笔记.pdf", PDF_A),
            ("b/笔记.pdf", PDF_B),
            ("readme.txt", b"other"),
        ])
        result = archive.expand_pdf_archive(path)
        try:
            self.assertTrue(result.keep_original)
            self.assertEqual([m.display_name for m in result.members], ["笔记.pdf", "笔记（2）.pdf"])
            self.assertIn("其它文件", result.note)
            self.assertIn("原压缩包也保留", result.note)
        finally:
            if result.temp_dir:
                shutil.rmtree(result.temp_dir, ignore_errors=True)

    def test_no_pdf_or_invalid_zip_falls_back_without_temp_dir(self) -> None:
        no_pdf = self.make_zip("text.zip", [("a.txt", b"hello"), ("b.csv", b"1,2")])
        r1 = archive.expand_pdf_archive(no_pdf)
        self.assertEqual(r1.members, [])
        self.assertIsNone(r1.temp_dir)
        self.assertTrue(r1.keep_original)
        self.assertIn("没有 PDF", r1.note)

        broken = self.tmp / "broken.zip"
        broken.write_bytes(b"not a zip file")
        r2 = archive.expand_pdf_archive(broken)
        self.assertEqual(r2.members, [])
        self.assertTrue(r2.keep_original)
        self.assertIsNone(r2.temp_dir)
        self.assertIn("无法打开", r2.note)

    def test_path_traversal_names_are_never_used_as_target_paths(self) -> None:
        path = self.make_zip("evil.zip", [("../../逃逸.pdf", PDF_A), ("..\\..\\win.pdf", PDF_B)])
        result = archive.expand_pdf_archive(path)
        try:
            self.assertEqual(len(result.members), 2)
            self.assertEqual([m.display_name for m in result.members], ["逃逸.pdf", "win.pdf"])
            root = result.temp_dir.resolve()
            for member in result.members:
                self.assertEqual(member.path.resolve().parent, root)
                self.assertNotIn("..", member.path.name)
            # 目标目录之外没有留下“逃逸.pdf”/“win.pdf”。
            self.assertFalse((self.tmp.parent / "逃逸.pdf").exists())
            self.assertFalse((self.tmp.parent / "win.pdf").exists())
        finally:
            if result.temp_dir:
                shutil.rmtree(result.temp_dir, ignore_errors=True)

    def test_limits_and_encrypted_entries_fall_back_atomically(self) -> None:
        two = self.make_zip("two.zip", [("a.pdf", PDF_A), ("b.pdf", PDF_B)])
        too_many = archive.expand_pdf_archive(two, max_pdfs=1)
        self.assertEqual(too_many.members, [])
        self.assertTrue(too_many.keep_original)
        self.assertIsNone(too_many.temp_dir)
        self.assertIn("超过", too_many.note)

        total = archive.expand_pdf_archive(two, max_total_bytes=len(PDF_A) + 5)
        self.assertEqual(total.members, [])
        self.assertIsNone(total.temp_dir)
        self.assertIn("过大", total.note)

        entry = archive.expand_pdf_archive(two, max_entry_bytes=5)
        self.assertEqual(entry.members, [])
        self.assertIsNone(entry.temp_dir)
        self.assertIn("过大", entry.note)

    def test_other_archive_suffix_is_never_touched(self) -> None:
        path = self.tmp / "x.rar"
        path.write_bytes(b"rar")
        result = archive.expand_pdf_archive(path)
        self.assertEqual(result.members, [])
        self.assertIsNone(result.temp_dir)
        self.assertTrue(result.keep_original)

    def test_choose_files_default_keeps_zip_whole_by_default(self) -> None:
        path = self.make_zip("mixed-pack.zip", [("笔记.pdf", PDF_A), ("图.png", b"PNGDATA"), ("说明.md", b"# hello")])
        app = uploader.ChuandengUploaderApp.__new__(uploader.ChuandengUploaderApp)
        app._upload_running = False
        app._prepare_running = False
        app.root = None
        app.selected_files = []
        app._archive_temp_dirs = []
        app.split_archive_var = SimpleNamespace(get=lambda: False)
        app.tag_var = SimpleNamespace(get=lambda: "v1.0", set=lambda v: None)
        app.title_var = SimpleNamespace(get=lambda: "测试", set=lambda v: None)
        app._reset_result_area = lambda: None
        app._set_progress = lambda *a, **k: None
        app._set_status = lambda *a, **k: None
        app._refresh_file_list = lambda: None
        app._start_prepare = lambda: None
        with mock.patch.object(uploader.filedialog, "askopenfilenames", return_value=[str(path)]), \
                mock.patch.object(uploader.messagebox, "showinfo") as info, \
                mock.patch.object(uploader.messagebox, "showwarning"):
            app._choose_files()
        self.assertEqual(len(app.selected_files), 1)
        self.assertEqual(app.selected_files[0]["path"], path)
        self.assertEqual(uploader.upload_item_name(app.selected_files[0]), "mixed-pack.zip")
        self.assertEqual(app._archive_temp_dirs, [])
        self.assertFalse(info.called)

    def test_choose_files_expands_zip_only_when_split_option_checked_and_cleans_temp_dirs(self) -> None:
        path = self.make_zip("notes-pack.zip", [("第一章/高数笔记.pdf", PDF_A), ("第二章/线代笔记.pdf", PDF_B)])
        app = uploader.ChuandengUploaderApp.__new__(uploader.ChuandengUploaderApp)
        app._upload_running = False
        app._prepare_running = False
        app.root = None
        app.selected_files = []
        app._archive_temp_dirs = []
        app.split_archive_var = SimpleNamespace(get=lambda: True)
        app.tag_var = SimpleNamespace(get=lambda: "v1.0", set=lambda v: None)
        app.title_var = SimpleNamespace(get=lambda: "测试", set=lambda v: None)
        app._reset_result_area = lambda: None
        app._set_progress = lambda *a, **k: None
        app._set_status = lambda *a, **k: None
        app._refresh_file_list = lambda: None
        app._start_prepare = lambda: None
        isolated_temp = (self.tmp / "app-temp").resolve()
        with mock.patch.dict(os.environ, {"CHUANDENG_TEMP_DIR": str(isolated_temp)}), \
                mock.patch.object(uploader.filedialog, "askopenfilenames", return_value=[str(path)]), \
                mock.patch.object(uploader.messagebox, "showinfo") as info, \
                mock.patch.object(uploader.messagebox, "showwarning"):
            app._choose_files()
        try:
            self.assertEqual(len(app.selected_files), 2)
            self.assertEqual([uploader.upload_item_name(x) for x in app.selected_files], ["高数笔记.pdf", "线代笔记.pdf"])
            self.assertTrue(all(x["path"].suffix == ".pdf" and x["path"].is_file() for x in app.selected_files))
            self.assertTrue(all(x["archive_source"] == str(path) for x in app.selected_files))
            self.assertEqual(len(app._archive_temp_dirs), 1)
            self.assertTrue(app._archive_temp_dirs[0].is_dir())
            self.assertEqual(app._archive_temp_dirs[0].parent, isolated_temp)
            self.assertTrue(all(isolated_temp in member["path"].parents for member in app.selected_files))
            self.assertTrue(info.called)
            # 再次选同一个纯 PDF 压缩包不会重复加入。
            with mock.patch.object(uploader.filedialog, "askopenfilenames", return_value=[str(path)]):
                app._choose_files()
            self.assertEqual(len(app.selected_files), 2)
            temp_dir = app._archive_temp_dirs[0]
            app._cleanup_archive_temps()
            self.assertEqual(app._archive_temp_dirs, [])
            self.assertFalse(temp_dir.exists())
        finally:
            app._cleanup_archive_temps()


if __name__ == "__main__":
    unittest.main()
