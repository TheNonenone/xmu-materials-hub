"""上传助手自建临时根目录：默认 D 盘、可覆盖、不可用时安全回退。"""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))

import app_temp  # noqa: E402


class AppTempRootTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="cd-app-temp-test-"))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_default_preferred_root_is_d_drive(self) -> None:
        self.assertEqual(app_temp.DEFAULT_APP_TEMP_ROOT, Path("D:/ChuandengUploader/temp"))
        self.assertEqual(app_temp.DEFAULT_APP_TEMP_ROOT.drive.upper(), "D:")

    def test_preferred_writable_root_is_created_and_used(self) -> None:
        preferred = self.tmp / "D盘临时" / "temp"
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("CHUANDENG_TEMP_DIR", None)
            root = app_temp.app_temp_root(preferred=preferred, fallback=self.tmp / "fallback")
        self.assertEqual(root, preferred.resolve())
        self.assertTrue(root.is_dir())
        # 只做一次可写性探测，不留下探测目录/文件。
        self.assertEqual(list(root.iterdir()), [])

    def test_env_override_wins_for_frozen_and_tests(self) -> None:
        override = self.tmp / "override"
        with mock.patch.dict(os.environ, {"CHUANDENG_TEMP_DIR": str(override)}):
            root = app_temp.app_temp_root(preferred=self.tmp / "preferred", fallback=self.tmp / "fallback")
        self.assertEqual(root, override.resolve())
        self.assertTrue(root.is_dir())

    def test_unusable_preferred_or_override_falls_back_without_crashing(self) -> None:
        blocked = self.tmp / "blocked"
        blocked.write_text("not a directory", encoding="utf-8")
        fallback = self.tmp / "fallback"
        with mock.patch.dict(os.environ, {"CHUANDENG_TEMP_DIR": str(blocked)}):
            root = app_temp.app_temp_root(preferred=blocked, fallback=fallback)
        self.assertEqual(root, fallback.resolve())
        self.assertTrue(root.is_dir())


if __name__ == "__main__":
    unittest.main()
