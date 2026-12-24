# -*- coding: utf-8 -*-
"""task_12 上传助手界面回归：按钮位置、列表/进度条对齐、设置标题空间、logo 与文案精简。

使用临时 APPDATA 与假数据，不读取真实配置/凭据；没有可用图形桌面时跳过。
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))
sys.path.insert(0, str(ROOT / "tests" / "python"))

import ai_assist  # noqa: E402
import chuandeng_uploader as up  # noqa: E402
from test_ai_assist import good_fields  # noqa: E402


def _walk(widget):
    yield widget
    try:
        children = widget.winfo_children()
    except Exception:
        return
    for child in children:
        yield from _walk(child)


def _texts(win):
    out = []
    for widget in _walk(win):
        try:
            if isinstance(widget, (up.ttk.Button, up.ttk.Label, up.ttk.Checkbutton)):
                out.append(str(widget.cget("text")))
        except Exception:
            pass
    return out


class UploaderTask12LayoutTests(unittest.TestCase):
    def setUp(self):
        try:
            self.root = up.tk.Tk()
        except up.tk.TclError as exc:
            self.skipTest(f"no usable Tk display: {exc}")
        self.root.withdraw()
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self._saved = {}
        paths = {
            "APP_DIR": base,
            "CONFIG_PATH": base / "config.json",
            "HISTORY_PATH": base / "history.json",
            "LOG_PATH": base / "uploader.log",
            "AI_KEY_PATH": base / "ai_key.bin",
            "AI_CACHE_PATH": base / "ai_cache.json",
        }
        for name, value in paths.items():
            self._saved[name] = getattr(up, name)
            setattr(up, name, value)
        self.app = None

    def tearDown(self):
        try:
            if self.app is not None:
                self.app._closing = True
                if getattr(self.app, "_poll_id", None) is not None:
                    try:
                        self.root.after_cancel(self.app._poll_id)
                    except Exception:
                        pass
                    self.app._poll_id = None
            try:
                self.root.destroy()
            except Exception:
                pass
        finally:
            for name, value in self._saved.items():
                setattr(up, name, value)
            self.tmp.cleanup()

    def make_app(self):
        self.app = up.ChuandengUploaderApp(self.root, 1.0)
        self.root.withdraw()
        self.root.update_idletasks()
        return self.app

    def test_upload_button_moved_to_upload_card_and_lists_have_right_side_actions(self):
        app = self.make_app()
        self.root.update_idletasks()

        # 本次上传内容在上、AI重填在下。
        upload_row = int(app.upload_card.grid_info()["row"])
        history_row = int(app.history_card.grid_info()["row"])
        refill_row = int(app.refill_card.grid_info()["row"])
        self.assertLess(upload_row, history_row)
        self.assertLess(history_row, refill_row)

        # 「上传到GitHub」在上传资料卡，与「上传资料」标题、选择/清空按钮同一行。
        self.assertIn(app.upload_button, list(_walk(app.upload_card)))
        self.assertNotIn(app.upload_button, list(_walk(app.history_card)))
        head = app.select_button.master
        for widget in (app.select_button, app.clear_button, app.upload_button, app.file_label):
            self.assertIs(widget.master, head)
            self.assertEqual(int(widget.grid_info()["row"]), 0)
        self.assertLess(int(app.select_button.grid_info()["column"]),
                        int(app.clear_button.grid_info()["column"]))
        self.assertLess(int(app.clear_button.grid_info()["column"]),
                        int(app.upload_button.grid_info()["column"]))

        # 两条进度条同起点、同长度，且不再显示「文件进度」文字。
        self.assertIs(app.progress_bar.master, app.batch_progress_bar.master)
        self.assertEqual(int(app.progress_bar.grid_info()["column"]), 0)
        self.assertEqual(int(app.batch_progress_bar.grid_info()["column"]), 0)
        self.assertEqual(int(app.progress_bar.cget("length")),
                         int(app.batch_progress_bar.cget("length")))
        self.assertLessEqual(int(app.progress_bar.cget("length")), 340)
        self.assertNotIn("文件进度", _texts(self.root))

        # 两个列表的操作按钮都在列表右侧的独立列，而不是列表下方的一整行。
        history_actions = app.ai_generate_button.master
        self.assertIs(app.submit_button.master, history_actions)
        self.assertIs(app.batch_history_button.master, history_actions)
        self.assertEqual(int(app.history_tree.master.grid_info()["column"]), 0)
        self.assertEqual(int(history_actions.grid_info()["column"]), 1)

        refill_actions = app.ai_refill_button.master
        self.assertEqual(int(app.refill_tree.master.grid_info()["column"]), 0)
        self.assertEqual(int(refill_actions.grid_info()["column"]), 1)

        # 文案精简：保留简短多选提示，不再有旧的长说明。
        texts = _texts(self.root)
        self.assertIn("Ctrl / Shift 多选；不选则重填全部", texts)
        self.assertNotIn(
            "格式不正确的资料暂存于此；可 Ctrl / Shift 多选，不选则重填全部可重填项。", texts)
        self.assertNotIn("文件进度", texts)

        # 选择文件后的状态文案不再指向旧位置。
        sample = Path(self.tmp.name) / "sample.txt"
        sample.write_text("x", encoding="utf-8")
        stat = sample.stat()
        app.selected_files = [{
            "path": sample, "size": stat.st_size, "mtime": stat.st_mtime_ns,
            "sha": "b" * 64, "ready": True,
        }]
        app._refresh_file_list()
        self.assertEqual(app.file_var.get(), "已选择 1 个文件")
        app.selected_files = []
        app._refresh_file_list()
        self.assertEqual(app.file_var.get(), "未选择文件")

    def test_settings_dialog_drops_large_top_title_and_keeps_tabs_near_top(self):
        app = self.make_app()
        app._open_settings("github")
        self.root.update()
        win = app._settings_window
        self.assertIsNotNone(win)
        self.assertIn("设置", win.title())
        # 内容区不再单独占一块写「设置」的大标题卡。
        self.assertNotIn("设置", _texts(win))
        self.assertLess(app._settings_notebook.winfo_y(), 30)
        self.assertNotIn("DialogTitle", [str(w.cget("style")) for w in _walk(win)
                                          if isinstance(w, up.ttk.Label)])

    def test_brand_icon_is_smooth_circle_flame_not_flat_square(self):
        app = self.make_app()
        icon = app.brand_icon
        self.assertEqual((icon.width(), icon.height()), (34, 34))
        colors = set()
        for x in range(34):
            for y in range(34):
                colors.add(tuple(icon.get(x, y)))
        # 渐变与 4×4 超采样会产生大量过渡色；旧版仅圆角方块+纯色火焰只有极少数颜色。
        self.assertGreater(len(colors), 40)
        self.assertGreater(len({c for c in colors if sum(c) > 500}), 4)
        bg = tuple(int(up.PALETTE["bg"][i:i + 2], 16) for i in (1, 3, 5))
        self.assertEqual(tuple(icon.get(0, 0)), bg)
        self.assertNotEqual(tuple(icon.get(17, 17)), bg)

    def test_ai_summary_copy_is_short(self):
        app = self.make_app()
        valid = {"file_name": "ok.txt", "url": "https://github.com/x/y", up.AI_FILL_STATUS_KEY: up.AI_FILL_VALID}
        valid["ai_assist"] = ai_assist.sanitize_assist_for_prefill(
            {"fields": good_fields(), "model": "fake-task12-model"})
        bad = {"file_name": "bad.txt", "url": "https://github.com/x/y", up.AI_FILL_STATUS_KEY: up.AI_FILL_INVALID_FORMAT}
        app.current_records = [valid]
        app.refill_records = [bad]
        app._update_ai_summary()
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 1 份 · 待重填 1 份")
        self.assertEqual(app.refill_summary_var.get(), "待重填 1 份")
        app.refill_records = []
        app._update_ai_summary()
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 1 份 · 待重填 0 份")
        self.assertEqual(app.refill_summary_var.get(), "")


if __name__ == "__main__":
    unittest.main()
