# -*- coding: utf-8 -*-
"""task_11：上传助手 AI重填板块 / 历史上传分组与 AI 填写 / 布局与进度等回归。

全部使用临时 APPDATA、假文件与假 transport/假分析结果；不联网、不读写真实凭据。
"""
from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))
sys.path.insert(0, str(ROOT / "tests" / "python"))

import ai_assist as ai  # noqa: E402
import chuandeng_uploader as up  # noqa: E402
from test_ai_assist import good_fields  # noqa: E402

FAKE_KEY = "sk-fake-task11-only-not-real"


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


def _button(win, text: str):
    for widget in _walk(win):
        try:
            if isinstance(widget, up.ttk.Button) and str(widget.cget("text")) == text:
                return widget
        except Exception:
            pass
    raise AssertionError(f"button not found: {text}")


def valid_result(name: str, **overrides) -> ai.AnalysisResult:
    fields = ai.parse_ai_fields(
        json.dumps({"fields": good_fields(**overrides)}, ensure_ascii=False),
        ai.rule_suggestions(name),
    )
    return ai.AnalysisResult(ok=True, fields=fields, model="fake-task11-model")


def invalid_result() -> ai.AnalysisResult:
    return ai.AnalysisResult(
        ok=False,
        error_code="AI_OUTPUT_INVALID",
        error_message="AI 返回的表单草稿不符合要求，请重试或手填",
    )


class HistoryGroupingTests(unittest.TestCase):
    URL = "https://github.com/demo/xmu-materials/releases/download/v1/"

    def rec(self, name: str, **extra) -> dict:
        record = {"file_name": name, "url": self.URL + name, "time": "2026-12-22T12:00:00+08:00"}
        record.update(extra)
        return record

    def test_same_upload_batch_id_groups_records_and_legacy_uses_release_and_second(self):
        records = [
            self.rec("a", upload_batch_id="batch-1"),
            self.rec("b", upload_batch_id="batch-1"),
            self.rec("c", upload_batch_id="batch-2"),
            self.rec("d", release_url="https://github.com/demo/r/releases/tag/v1", time="2026-12-21T10:00:00+08:00"),
            self.rec("e", release_url="https://github.com/demo/r/releases/tag/v1", time="2026-12-21T10:00:00+08:00"),
            self.rec("f", release_url="https://github.com/demo/r/releases/tag/v1", time="2026-12-21T10:05:00+08:00"),
            None,
        ]
        groups = up.group_history_records(records)
        self.assertEqual([g["indexes"] for g in groups], [[0, 1], [2], [3, 4], [5]])
        self.assertEqual([r["file_name"] for r in groups[0]["records"]], ["a", "b"])
        self.assertEqual([r["file_name"] for r in groups[2]["records"]], ["d", "e"])
        # 同一次上传里即使时间跨秒，也仍由显式批次号归为一组。
        later = [self.rec("x", upload_batch_id="batch-3"), self.rec("y", upload_batch_id="batch-3", time="2026-12-22T12:01:00+08:00")]
        self.assertEqual([g["indexes"] for g in up.group_history_records(later)], [[0, 1]])

    def test_local_record_file_requires_existing_regular_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.txt"
            path.write_text("x", encoding="utf-8")
            self.assertEqual(up.local_record_file({"file_path": str(path)}), path)
            self.assertIsNone(up.local_record_file({"file_path": str(Path(tmp) / "missing.txt")}))
            self.assertIsNone(up.local_record_file({"file_path": ""}))
            self.assertIsNone(up.local_record_file(None))


class UploaderTask11UiTests(unittest.TestCase):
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
                win = getattr(self.app, "_history_window", None)
                if win is not None:
                    try:
                        win.grab_release()
                    except Exception:
                        pass
                win = getattr(self.app, "_settings_window", None)
                if win is not None:
                    try:
                        win.grab_release()
                    except Exception:
                        pass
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
        self.app.ai_key = FAKE_KEY
        self.app.ai_settings = ai.AISettings()
        return self.app

    def pump(self, predicate, timeout=8.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.root.update()
            if predicate():
                return True
            time.sleep(0.02)
        return False

    def make_file(self, name: str) -> Path:
        path = Path(self.tmp.name) / name
        path.write_text(f"{name} 的本地内容", encoding="utf-8")
        return path

    def make_record(self, name: str, index: int = 0, **extra) -> dict:
        record = {
            "time": f"2026-12-22T12:00:0{index % 10}+08:00",
            "file_name": name,
            "file_path": str(self.make_file(name)),
            "url": f"https://github.com/demo/xmu-new-materials/releases/download/v1.0/{index}-{name}",
            "title": "传灯文件上传",
        }
        record.update(extra)
        return record

    def collect_messageboxes(self):
        infos, warns, errors = [], [], []

        def info(title, message, **kwargs):
            infos.append((title, message))

        def warning(title, message, **kwargs):
            warns.append((title, message))

        def error(title, message, **kwargs):
            errors.append((title, message))

        return infos, warns, errors, info, warning, error

    # ---- 布局 / 设置 / 默认启用 / Logo -------------------------------------

    def test_layout_header_settings_default_ai_and_split_option(self):
        # 旧版本保存的 enabled=false 也不能再关闭 AI 辅助；默认状态就是启用。
        up.CONFIG_PATH.write_text(json.dumps({"ai": {"enabled": False}}), encoding="utf-8")
        up.AI_KEY_PATH.parent.mkdir(parents=True, exist_ok=True)
        ai.WindowsDpapiKeyStore(up.AI_KEY_PATH).save(FAKE_KEY)
        app = self.make_app()
        self.assertTrue(app.ai_settings.enabled)
        self.assertEqual(app.ai_key, FAKE_KEY)

        # 左上角：图标不是文字；完整标题只显示在一行。
        self.assertEqual(str(app.brand_logo.cget("text")), "")
        self.assertTrue(str(app.brand_logo.cget("image")))
        self.assertEqual(str(app.brand_title_label.cget("text")), "传灯·GitHub&AI资料上传助手")
        self.assertEqual(int(app.brand_logo.grid_info()["row"]), 0)
        self.assertEqual(int(app.brand_title_label.grid_info()["row"]), 0)
        self.assertEqual(int(app.brand_title_label.grid_info()["rowspan"]), 1)
        self.assertEqual(str(app.root.title()), "传灯·GitHub&AI资料上传助手")

        main_buttons = [str(w.cget("text")) for w in _walk(self.root) if isinstance(w, up.ttk.Button)]
        for expected in (
            "使用说明", "⚙  设置", "清空列表", "上传到GitHub", "AI填写资料", "打开上传页并预填", "历史上传记录", "AI重填",
        ):
            self.assertIn(expected, main_buttons)
        for removed in (
            "上传到 GitHub", "AI 填写资料", "复制链接", "打开链接", "删除记录", "AI 智筛设置", "启用 AI 智筛",
        ):
            self.assertNotIn(removed, main_buttons)
        for gone in ("copy_history_button", "open_history_button", "delete_history_button", "split_archive_check"):
            self.assertFalse(hasattr(app, gone), gone)
        # task_12：上传到GitHub 已回到上传资料卡；其余主操作仍在「本次上传内容」卡片右侧。
        history_children = list(_walk(app.history_card))
        upload_children = list(_walk(app.upload_card))
        self.assertIn(app.upload_button, upload_children)
        self.assertNotIn(app.upload_button, history_children)
        for widget in (app.ai_generate_button, app.submit_button, app.batch_history_button):
            self.assertIn(widget, history_children)
        self.assertIn(app.ai_refill_button, list(_walk(app.refill_card)))
        self.assertNotIn("复制链接", _texts(app.history_card))
        self.assertNotIn("打开链接", _texts(app.history_card))
        self.assertNotIn("删除记录", _texts(app.history_card))

        # 新增文件数量进度条，初始 0/0，随已上传成功数 / 计划总数更新。
        self.assertTrue(hasattr(app, "batch_progress_bar"))
        self.assertEqual(app.upload_count_var.get(), "已上传 0/0 个文件")
        app._set_upload_count(2, 5)
        self.assertEqual(app.upload_count_var.get(), "已上传 2/5 个文件")
        self.assertAlmostEqual(float(app.batch_progress_var.get()), 40.0)
        app._set_upload_count(9, 5)
        self.assertEqual(app.upload_count_var.get(), "已上传 5/5 个文件")
        self.assertAlmostEqual(float(app.batch_progress_var.get()), 100.0)

        # 主窗口不再显示拆分 ZIP 选项；它在「设置 → 上传参数」里，并能保存/恢复。
        self.assertNotIn("拆分 ZIP 内的 PDF（默认整包上传）", _texts(self.root))
        app._open_settings("upload")
        self.root.update()
        win = app._settings_window
        self.assertIn("拆分 ZIP 内的 PDF（默认整包上传）", _texts(win))
        self.assertFalse(app._settings_split_var.get())
        app._settings_split_var.set(True)
        _button(win, "保存设置").invoke()
        self.root.update()
        self.assertIsNone(app._settings_window)
        cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertTrue(cfg[up.SPLIT_ZIP_CONFIG_KEY])
        self.assertTrue(app.split_archive_var.get())
        # 重新打开后勾选状态来自配置；取消勾选再保存也会写回。
        app._open_settings("upload")
        self.root.update()
        self.assertTrue(app._settings_split_var.get())
        app._settings_split_var.set(False)
        _button(app._settings_window, "保存设置").invoke()
        self.root.update()
        cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertFalse(cfg[up.SPLIT_ZIP_CONFIG_KEY])
        self.assertFalse(app.split_archive_var.get())

        # 设置 → AI 助手：无启用开关，页面描述改为 AI辅助助手api_key配置，仍可配置地址/模型/Key。
        app._open_settings("ai")
        self.root.update()
        texts = _texts(app._settings_window)
        self.assertIn("AI辅助助手api_key配置", texts)
        self.assertNotIn("启用 AI 辅助", texts)
        self.assertNotIn("启用AI辅助", texts)
        self.assertIsNone(app._settings_enabled_var if hasattr(app, "_settings_enabled_var") else None)
        _button(app._settings_window, "取消").invoke()
        self.root.update()

        # 默认启用：仅保存了 Key（无需任何启用勾选）时，本次上传的可读文件即可点击 AI 填写。
        record = self.make_record("ready.txt")
        app.current_records = [record]
        app.history = [record]
        app._refresh_history_tree()
        self.assertTrue(app.ai_settings.enabled)
        self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")

    # ---- AI重填板块 ---------------------------------------------------------

    def test_invalid_format_moves_to_refill_section_and_successful_refill_appends_to_current(self):
        app = self.make_app()
        records = [self.make_record(name, i) for i, name in enumerate(("a.txt", "b.txt", "c.txt", "d.txt"))]
        bad = records[1]
        app.current_records = records
        app.history = list(records)
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")

        calls = []
        refilled = {"done": False}

        def fake_analyze(path, settings, api_key, **kwargs):
            name = Path(path).name
            calls.append((name, kwargs, api_key))
            if name == "b.txt" and not refilled["done"]:
                refilled["done"] = True
                return invalid_result()
            if name == "d.txt":
                return ai.AnalysisResult(ok=False, error_code="UPSTREAM", error_message="AI 服务暂时不可用，请稍后重试")
            if name == "b.txt":
                return valid_result(name, course_name={"status": "suggested", "value": "线性代数"})
            return valid_result(name)

        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        with mock.patch.object(ai, "analyze_file", side_effect=fake_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._generate_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "initial AI fill did not finish")
            self.root.update()
        self.assertFalse(warns)
        self.assertFalse(errors)
        self.assertEqual([c[0] for c in calls], ["a.txt", "b.txt", "c.txt", "d.txt"])
        for _name, kwargs, api_key in calls:
            self.assertIs(kwargs["cache"], app.ai_cache)
            self.assertFalse(kwargs["bypass_cache"])
            self.assertEqual(api_key, FAKE_KEY)
        # 格式不正确的 b 与其它原因未生成的 d 都已从「本次上传内容」移入「AI重填」板块。
        saved_names = {r["file_name"]: up.ai_fill_status(r) for r in app.history}
        self.assertEqual(saved_names, {
            "a.txt": up.AI_FILL_VALID,
            "b.txt": up.AI_FILL_INVALID_FORMAT,
            "c.txt": up.AI_FILL_VALID,
            "d.txt": up.AI_FILL_FAILED,
        })
        self.assertEqual([r["file_name"] for r in app.current_records], ["a.txt", "c.txt"])
        self.assertEqual([r["file_name"] for r in app.refill_records], ["b.txt", "d.txt"])
        self.assertIs(app.refill_records[0], bad)
        self.assertNotIn(bad, app.current_records)
        self.assertEqual(list(app.refill_tree.get_children()), ["0", "1"])
        self.assertEqual(app.refill_tree.set("0", "ai"), "格式不正确")
        self.assertEqual(app.refill_tree.set("0", "file"), "b.txt")
        self.assertEqual(app.refill_tree.set("1", "ai"), "未生成")
        self.assertEqual(app.refill_tree.set("1", "file"), "d.txt")
        self.assertEqual(list(app.history_tree.get_children()), ["0", "1"])
        self.assertEqual([app.history_tree.set(iid, "file") for iid in app.history_tree.get_children()],
                         ["a.txt", "c.txt"])
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 2 份 · 待重填 2 份")
        self.assertEqual(app.refill_summary_var.get(), "待重填 2 份")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")
        self.assertIn("AI重填", infos[-1][1])
        self.assertIn("已放入「AI重填」板块", infos[-1][1])
        # 状态持久化到本机历史（包括没有成功草稿的格式错误）。
        saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
        self.assertEqual([r[up.AI_FILL_STATUS_KEY] for r in saved], [
            up.AI_FILL_VALID, up.AI_FILL_INVALID_FORMAT, up.AI_FILL_VALID, up.AI_FILL_FAILED,
        ])
        self.assertNotIn("ai_assist", saved[1])

        # 在「AI重填」板块选中 b 重填：只重发选中的 b，绕过本机草稿缓存，成功后追加到本次上传内容末尾。
        calls.clear()
        infos.clear()
        app.refill_tree.selection_set("0")
        self.root.update()
        with mock.patch.object(ai, "analyze_file", side_effect=fake_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "AI refill did not finish")
            self.root.update()
        self.assertEqual([c[0] for c in calls], ["b.txt"])
        self.assertTrue(calls[0][1]["bypass_cache"])
        self.assertIs(calls[0][1]["cache"], app.ai_cache)
        self.assertEqual(up.ai_fill_status(bad), up.AI_FILL_VALID)
        self.assertEqual(bad["ai_assist"]["fields"]["course_name"]["value"], "线性代数")
        self.assertEqual([r["file_name"] for r in app.refill_records], ["d.txt"])
        self.assertEqual(list(app.refill_tree.get_children()), ["0"])
        self.assertEqual(app.refill_tree.set("0", "ai"), "未生成")
        self.assertEqual([r["file_name"] for r in app.current_records], ["a.txt", "c.txt", "b.txt"])
        self.assertIs(app.current_records[-1], bad)
        self.assertEqual(infos[-1][0], "AI重填完成")
        self.assertIn("已追加放入「本次上传内容」板块", infos[-1][1])
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 3 份 · 待重填 1 份")
        self.assertEqual(app.refill_summary_var.get(), "待重填 1 份")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
        self.assertEqual(saved[1][up.AI_FILL_STATUS_KEY], up.AI_FILL_VALID)
        self.assertEqual(saved[1]["ai_assist"]["fields"]["course_name"]["value"], "线性代数")

        # 现在从「本次上传内容」预填，a/c/b 可填；b 在末尾并带格式正确的 AI 草稿，d 仍留待重填。
        rows = up.records_to_prefill_rows(app.current_records)
        self.assertEqual([r["title"] for r in rows], ["a", "c", "b"])
        self.assertIn("assist", rows[-1])

    def test_refill_temporary_failure_keeps_record_in_refill_section_and_can_retry(self):
        app = self.make_app()
        bad = self.make_record("retry.txt")
        bad[up.AI_FILL_STATUS_KEY] = up.AI_FILL_INVALID_FORMAT
        app.refill_records = [bad]
        app.history = [bad]
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        self.assertEqual(str(app.ai_generate_button.cget("state")), "disabled")
        app.refill_tree.selection_set("0")
        self.root.update()
        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        calls = []

        def failing(path, settings, api_key, **kwargs):
            calls.append(kwargs)
            return ai.AnalysisResult(ok=False, error_code="UPSTREAM", error_message="AI 服务暂时不可用，请稍后重试")

        with mock.patch.object(ai, "analyze_file", side_effect=failing), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb):
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)))
            self.root.update()
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0]["bypass_cache"])
        self.assertEqual(up.ai_fill_status(bad), up.AI_FILL_INVALID_FORMAT)
        self.assertNotIn("ai_assist", bad)
        self.assertEqual(app.current_records, [])
        self.assertEqual(len(app.refill_records), 1)
        self.assertIs(app.refill_records[0], bad)
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        self.assertEqual(infos[-1][0], "AI 未生成草稿")
        self.assertIn("仍有 1 份未成功生成的资料未重填成功", infos[-1][1])
        saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
        self.assertEqual(saved[0][up.AI_FILL_STATUS_KEY], up.AI_FILL_INVALID_FORMAT)

        # 稍后重试成功（板块内未选择时默认重填全部可重填项），追加到本次上传内容。
        calls.clear()
        infos.clear()
        def succeeding(path, settings, api_key, **kwargs):
            calls.append(kwargs)
            return valid_result("retry.txt")

        with mock.patch.object(ai, "analyze_file", side_effect=succeeding), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb):
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)))
            self.root.update()
        self.assertTrue(calls[0]["bypass_cache"])
        self.assertEqual(app.refill_records, [])
        self.assertEqual([r["file_name"] for r in app.current_records], ["retry.txt"])
        self.assertIs(app.current_records[0], bad)
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")

    def test_unfinished_ai_result_moves_to_refill_and_can_be_retried(self):
        app = self.make_app()
        ok_record = self.make_record("ok.txt")
        failed_record = self.make_record("failed.txt")
        app.current_records = [ok_record, failed_record]
        app.history = [ok_record, failed_record]
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")

        def failing_analyze(path, settings, api_key, **kwargs):
            if Path(path).name == "failed.txt":
                return ai.AnalysisResult(ok=False, error_code="UPSTREAM", error_message="AI 服务暂时不可用，请稍后重试")
            return valid_result(Path(path).name)

        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        with mock.patch.object(ai, "analyze_file", side_effect=failing_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._generate_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "initial AI fill did not finish")
            self.root.update()
        self.assertFalse(warns)
        self.assertFalse(errors)
        # 未生成的 failed 自动移入「AI重填」，不再留在「本次上传内容」。
        self.assertEqual([r["file_name"] for r in app.current_records], ["ok.txt"])
        self.assertEqual([r["file_name"] for r in app.refill_records], ["failed.txt"])
        self.assertEqual(list(app.refill_tree.get_children()), ["0"])
        self.assertEqual(app.refill_tree.set("0", "ai"), "未生成")
        self.assertEqual(app.refill_tree.set("0", "file"), "failed.txt")
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 1 份 · 待重填 1 份")
        self.assertEqual(app.refill_summary_var.get(), "待重填 1 份")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        self.assertIn("已放入「AI重填」板块", infos[-1][1])

        # 直接在该板块重试未生成的记录；成功后追加回「本次上传内容」。
        infos.clear()
        calls = []

        def succeeding_analyze(path, settings, api_key, **kwargs):
            calls.append((Path(path).name, kwargs))
            return valid_result(Path(path).name)

        app.refill_tree.selection_set("0")
        self.root.update()
        with mock.patch.object(ai, "analyze_file", side_effect=succeeding_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb):
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "AI refill did not finish")
            self.root.update()
        self.assertEqual([c[0] for c in calls], ["failed.txt"])
        self.assertTrue(calls[0][1]["bypass_cache"])
        self.assertEqual([r["file_name"] for r in app.current_records], ["ok.txt", "failed.txt"])
        self.assertEqual(app.refill_records, [])
        self.assertEqual(list(app.refill_tree.get_children()), [])
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 2 份 · 待重填 0 份")
        self.assertEqual(app.refill_summary_var.get(), "")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")

    def test_refill_without_invalid_files_does_nothing_and_explains(self):
        app = self.make_app()
        good = self.make_record("ok.txt")
        good[up.AI_FILL_STATUS_KEY] = up.AI_FILL_VALID
        good["ai_assist"] = ai.sanitize_assist_for_prefill({"fields": good_fields(), "model": "fake-task11-model"})
        app.current_records = [good]
        app.history = [good]
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")
        infos, _warns, _errors, info_cb, _warn_cb, _error_cb = self.collect_messageboxes()
        with mock.patch.object(ai, "analyze_file") as analyze, \
                mock.patch.object(up.messagebox, "askyesno") as ask, \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb):
            app._refill_ai_suggestions()
        self.assertFalse(analyze.called)
        self.assertFalse(ask.called)
        self.assertEqual(infos[-1][0], "没有需要重填的资料")
        self.assertIn("「AI重填」板块中没有", infos[-1][1])

    # ---- 历史上传记录：分组 + AI填写资料 ------------------------------------

    def test_history_window_groups_by_upload_and_ai_fill_selected_batch_appends_to_current(self):
        app = self.make_app()
        batch = "same-upload-20261222-001"
        new1 = self.make_record("new1.txt", 0, **{
            up.UPLOAD_BATCH_KEY: batch, "release_url": "https://github.com/demo/r/releases/tag/v1",
            "repo": "demo/r", "tag": "v1",
        })
        new2 = self.make_record("new2.txt", 1, **{
            up.UPLOAD_BATCH_KEY: batch, "release_url": "https://github.com/demo/r/releases/tag/v1",
            "repo": "demo/r", "tag": "v1",
        })
        legacy_release = "https://github.com/demo/r/releases/tag/v2"
        old1 = self.make_record("old1.txt", 2, release_url=legacy_release, repo="demo/r", tag="v2",
                                time="2026-12-20T10:00:00+08:00")
        old2 = self.make_record("old2.txt", 3, release_url=legacy_release, repo="demo/r", tag="v2",
                                time="2026-12-20T10:00:00+08:00")
        old3 = self.make_record("old3.txt", 4, release_url=legacy_release, repo="demo/r", tag="v2",
                                time="2026-12-19T09:00:00+08:00")
        app.history = [new1, new2, old1, old2, old3]
        app.current_records = []
        app._refresh_history_tree()
        self.assertEqual([g["indexes"] for g in up.group_history_records(app.history)], [[0, 1], [2, 3], [4]])

        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        with mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._open_history_window()
            self.root.update()
            win = app._history_window
            self.assertIsNotNone(win)
            tree = app._history_tree
            self.assertEqual(list(tree.get_children()), ["group:0", "group:1", "group:2"])
            self.assertEqual(list(tree.get_children("group:0")), ["0", "1"])
            self.assertEqual(list(tree.get_children("group:1")), ["2", "3"])
            self.assertEqual(list(tree.get_children("group:2")), ["4"])
            self.assertIn("第2次上传", tree.item("group:1", "text"))
            self.assertIn("2 份", tree.item("group:1", "text"))
            self.assertEqual(tree.set("2", "file"), "old1.txt")
            self.assertEqual(tree.set("3", "file"), "old2.txt")
            self.assertEqual(tree.set("2", "ai"), "—")

            ai_button = _button(win, "AI填写资料")
            # 没选中任何记录时不调用模型，只提示先选择。
            with mock.patch.object(ai, "analyze_file") as analyze:
                ai_button.invoke()
                self.root.update()
                self.assertFalse(analyze.called)
            self.assertEqual(infos[-1][0], "请先选择文件")

            calls = []

            def fake_analyze(path, settings, api_key, **kwargs):
                name = Path(path).name
                calls.append((name, kwargs))
                if name == "old1.txt":
                    return valid_result(name, course_name={"status": "suggested", "value": "概率论与数理统计"})
                return invalid_result()

            infos.clear()
            # 选中整个旧上传批次：其下两条记录都应参与，而不是只看父节点。
            tree.selection_set("group:1")
            self.root.update()
            with mock.patch.object(ai, "analyze_file", side_effect=fake_analyze) as analyze, \
                    mock.patch.object(up.messagebox, "askyesno", return_value=True) as ask:
                ai_button.invoke()
                self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "history AI fill did not finish")
                self.root.update()
        self.assertFalse(warns)
        self.assertFalse(errors)
        self.assertTrue(ask.called)
        self.assertEqual(ask.call_args.args[0], "AI填写资料")
        self.assertIn("2 份历史资料", ask.call_args.args[1])
        self.assertIn("追加到「本次上传内容」", ask.call_args.args[1])
        self.assertEqual([c[0] for c in calls], ["old1.txt", "old2.txt"])
        self.assertTrue(all(c[1]["bypass_cache"] for c in calls))
        self.assertIsNone(app._history_window)

        # 重填结果：valid 的 old1 追加到本次上传内容；仍格式不正确的 old2 放入 AI重填板块。
        self.assertEqual([r["file_name"] for r in app.current_records], ["old1.txt"])
        self.assertIs(app.current_records[0], old1)
        self.assertEqual(len(app.refill_records), 1)
        self.assertIs(app.refill_records[0], old2)
        self.assertNotIn(old2, app.current_records)
        self.assertEqual(infos[-1][0], "AI填写完成")
        self.assertIn("已追加放入「本次上传内容」板块", infos[-1][1])
        self.assertIn("已放入「AI重填」板块", infos[-1][1])
        self.assertEqual(old1[up.AI_FILL_STATUS_KEY], up.AI_FILL_VALID)
        self.assertEqual(old1["ai_assist"]["fields"]["course_name"]["value"], "概率论与数理统计")
        self.assertEqual(old2[up.AI_FILL_STATUS_KEY], up.AI_FILL_INVALID_FORMAT)
        self.assertEqual(app.refill_tree.set("0", "file"), "old2.txt")
        self.assertEqual(app.history_tree.set("0", "file"), "old1.txt")
        self.assertEqual(app.ai_summary_var.get(), "AI 填写：正确 1 份 · 待重填 1 份")
        self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
        by_name = {r["file_name"]: r for r in saved}
        self.assertEqual(by_name["old1.txt"][up.AI_FILL_STATUS_KEY], up.AI_FILL_VALID)
        self.assertEqual(by_name["old2.txt"][up.AI_FILL_STATUS_KEY], up.AI_FILL_INVALID_FORMAT)
        self.assertIn("ai_assist", by_name["old1.txt"])
        self.assertNotIn("ai_assist", by_name["old2.txt"])

    def test_history_ai_fill_requires_selection_and_local_file(self):
        app = self.make_app()
        remote_only = self.make_record("gone.txt")
        Path(remote_only["file_path"]).unlink()
        present = self.make_record("here.txt")
        app.history = [present, remote_only]
        app._refresh_history_tree()
        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        with mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._open_history_window()
            self.root.update()
            win = app._history_window
            tree = app._history_tree
            ai_button = _button(win, "AI填写资料")
            tree.selection_set("1")  # remote_only 的本地文件已不存在
            self.root.update()
            with mock.patch.object(ai, "analyze_file") as analyze, \
                    mock.patch.object(up.messagebox, "askyesno") as ask:
                ai_button.invoke()
                self.root.update()
                self.assertFalse(analyze.called)
                self.assertFalse(ask.called)
            self.assertEqual(infos[-1][0], "没有可分析的资料")
            self.assertIsNotNone(app._history_window)
            _button(win, "关闭").invoke()
            self.root.update()
        self.assertIsNone(app._history_window)

    # ---- 上传文件数量进度条 / 同一次上传批次号 --------------------------------

    def test_upload_progress_counts_files_and_assigns_one_batch_id_per_upload(self):
        app = self.make_app()
        samples = []
        for name in ("one.txt", "two.txt", "bad.txt"):
            path = self.make_file(name)
            stat = path.stat()
            samples.append({"path": path, "size": stat.st_size, "mtime": stat.st_mtime_ns,
                            "sha": "b" * 64, "ready": True})
        app.selected_files = samples
        app._set_var(app.token_var, "github_pat_fake_task11_upload")
        app._active_token = "github_pat_fake_task11_upload"
        app._active_login = "mock-user"
        app._set_account_badge("● GitHub 已连接", "ok")
        app._refresh_file_list()
        app._update_upload_button()
        app.ai_key = ""
        app._update_ai_buttons()
        self.assertEqual(str(app.upload_button.cget("state")), "normal")

        counts_seen = []

        def fake_github(method, path, token, payload=None, timeout=30):
            if method == "GET" and "/releases/tags/" in path:
                return {"id": 99, "html_url": "https://github.com/mock-user/xmu-new-materials/releases/tag/v1.0"}
            raise AssertionError((method, path))

        def fake_upload(**kwargs):
            file_name = Path(kwargs["file_path"]).name
            if file_name == "bad.txt":
                raise RuntimeError("模拟网络中断")
            return {"name": kwargs["asset_name"],
                    "browser_download_url": f"https://github.com/mock-user/xmu-new-materials/releases/download/v1.0/{kwargs['asset_name']}"}

        infos, warns, errors, info_cb, warn_cb, error_cb = self.collect_messageboxes()
        with mock.patch.object(up, "github_api", side_effect=fake_github), \
                mock.patch.object(up, "upload_release_asset", side_effect=fake_upload) as upload_mock, \
                mock.patch.object(up.preview_image, "generate_first_page_preview", return_value=SimpleNamespace(ok=False, message="无预览", path=None, bytes=0)), \
                mock.patch.object(up, "log_error"), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror", side_effect=error_cb):
            app._start_upload()
            # 初始：0/3；上传过程中经队列逐步更新。
            self.assertEqual(app.upload_count_var.get(), "已上传 0/3 个文件")
            self.assertTrue(self.pump(lambda: not app._upload_running and bool(warns)), "partial upload did not finish")
            self.root.update()
            counts_seen.append((app.upload_count_var.get(), float(app.batch_progress_var.get())))
        self.assertFalse(errors)
        self.assertEqual(upload_mock.call_count, 3)
        self.assertEqual(len(app.current_records), 2)
        self.assertEqual([r["file_name"] for r in app.current_records], ["one.txt", "two.txt"])
        self.assertEqual(app.upload_count_var.get(), "已上传 2/3 个文件")
        self.assertAlmostEqual(float(app.batch_progress_var.get()), 200.0 / 3.0, places=3)
        self.assertEqual(str(app.upload_button.cget("text")), "上传到GitHub")
        # 同一次点击上传产生的两条记录共用一个批次号；未进入本次上传内容的失败项不占用批次。
        first_batch = app.current_records[0].get(up.UPLOAD_BATCH_KEY)
        self.assertTrue(first_batch)
        self.assertEqual(app.current_records[1].get(up.UPLOAD_BATCH_KEY), first_batch)
        # 失败的文件仍留在待上传列表里。
        self.assertEqual([item["path"].name for item in app.selected_files], ["bad.txt"])
        self.assertEqual(warns[-1][0], "部分文件没传成功")
        self.assertIn("成功 2 个，失败 1 个", warns[-1][1])
        self.assertEqual(app.ai_summary_var.get(), "")


if __name__ == "__main__":
    unittest.main()
