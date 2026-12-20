# -*- coding: utf-8 -*-
"""上传助手界面回归：简约护眼主题、右上角统一设置入口、配置集中与保存/验证行为。

使用临时 APPDATA 路径与假令牌/假 Key，不读取或改写真实配置、账号和凭据。没有可用图形桌面时跳过。
"""
from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))

import ai_assist  # noqa: E402
import chuandeng_uploader as up  # noqa: E402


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
    for w in _walk(win):
        try:
            if isinstance(w, (up.ttk.Button, up.ttk.Label, up.ttk.Checkbutton)):
                out.append(str(w.cget("text")))
        except Exception:
            pass
    return out


def _button(win, text: str):
    for w in _walk(win):
        try:
            if isinstance(w, up.ttk.Button) and str(w.cget("text")) == text:
                return w
        except Exception:
            pass
    raise AssertionError(f"button not found: {text}")


class UploaderUiTests(unittest.TestCase):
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
            if self.app is not None and getattr(self.app, "_settings_window", None) is not None:
                try:
                    self.app._settings_window.grab_release()
                except Exception:
                    pass
            if self.app is not None:
                self.app._closing = True
                if getattr(self.app, "_poll_id", None) is not None:
                    try:
                        self.root.after_cancel(self.app._poll_id)
                    except Exception:
                        pass
                    self.app._poll_id = None
            if self.root is not None:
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

    def pump(self, predicate, timeout=5.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.root.update()
            if predicate():
                return True
            time.sleep(0.02)
        return False

    def test_main_window_simple_eye_care_theme_and_only_settings_in_top_right(self):
        app = self.make_app()
        self.assertEqual(str(self.root.cget("bg")).upper(), up.PALETTE["bg"].upper())
        style = up.ttk.Style(self.root)
        self.assertEqual(style.theme_use(), "clam")
        self.assertEqual(str(style.lookup("Primary.TButton", "background")).upper(), up.PALETTE["accent"].upper())

        # 配置控件不再常驻主窗；主窗右上角保留「使用说明」+ 新的「⚙ 设置」按钮，且设置在最右列。
        self.assertIsNone(app.token_entry)
        self.assertIsNone(app.repo_entry)
        self.assertIsNone(app.verify_button)
        self.assertFalse(hasattr(app, "advanced_button"))
        self.assertIn("设置", str(app.settings_button.cget("text")))
        self.assertEqual(int(app.settings_button.grid_info()["column"]), 2)
        self.assertEqual(int(app.help_button.grid_info()["column"]), 1)
        self.assertEqual(str(app.settings_button.grid_info()["sticky"]), "e")
        button_texts = [str(w.cget("text")) for w in _walk(self.root) if isinstance(w, up.ttk.Button)]
        self.assertIn("使用说明", button_texts)
        self.assertIn("⚙  设置", button_texts)
        for forbidden in ("AI 助手设置", "高级设置（一般不用改）", "连接 GitHub", "创建/检查仓库", "清空列表", "上传到 GitHub"):
            if forbidden in ("清空列表", "上传到 GitHub"):
                self.assertIn(forbidden, button_texts)  # 上传操作仍留在主窗
            else:
                self.assertNotIn(forbidden, button_texts)
        # 主窗仍保留核心上传/历史操作与进度条，不是简单隐藏功能。
        for attr in ("select_button", "upload_button", "ai_generate_button", "submit_button", "copy_button", "batch_history_button", "progress_bar", "history_tree", "status_label"):
            self.assertTrue(hasattr(app, attr), attr)

    def test_settings_dialog_has_all_three_tabs_and_holds_all_config_widgets(self):
        app = self.make_app()
        app.ai_key_store.save("sk-fake-ui-layout")
        app.ai_key = "sk-fake-ui-layout"
        app._open_settings("github")
        self.root.update()
        win = app._settings_window
        self.assertIsNotNone(win)
        self.assertIn("设置", win.title())
        tabs = [app._settings_notebook.tab(i, "text") for i in range(app._settings_notebook.index("end"))]
        self.assertEqual(tabs, ["GitHub 与仓库", "AI 助手", "上传参数"])
        self.assertEqual(win, app.token_entry.winfo_toplevel())
        self.assertEqual(win, app.repo_entry.winfo_toplevel())
        self.assertEqual(win, app.verify_button.winfo_toplevel())
        self.assertEqual(win, app.repo_button.winfo_toplevel())
        texts = _texts(win)
        for expected in ("连接 GitHub", "创建 / 检查仓库", "清除本机令牌", "清除已保存 Key", "取消", "保存设置"):
            self.assertIn(expected, texts)
        self.assertEqual(app._settings_base_var.get(), ai_assist.DEFAULT_BASE_URL)
        self.assertEqual(app._settings_model_var.get(), ai_assist.DEFAULT_MODEL)
        self.assertEqual(app._settings_tag_var.get(), "v1.0")
        self.assertEqual(app._settings_title_var.get(), "传灯文件上传")
        self.assertTrue(app._settings_enabled_var is not None)
        # 打开指定页并复用同一个窗口（不叠加弹窗）。
        app._open_settings("ai")
        self.root.update()
        self.assertIs(app._settings_window, win)
        self.assertEqual(int(app._settings_notebook.index("current")), 1)
        _button(win, "取消").invoke()
        self.root.update()
        self.assertIsNone(app._settings_window)
        self.assertIsNone(app.token_entry)
        self.assertIsNone(app.repo_entry)

    def test_save_settings_persists_repo_ai_and_upload_parameters_without_plain_key(self):
        app = self.make_app()
        app._open_settings("ai")
        self.root.update()
        app.repo_var.set("paper-notes")
        app._settings_enabled_var.set(True)
        app._settings_base_var.set(ai_assist.DEEPSEEK_BASE_URL)
        app._settings_model_var.set(ai_assist.DEEPSEEK_MODEL)
        fake_key = "sk-fake-ui-settings-only"
        app._settings_key_var.set(fake_key)
        app._settings_tag_var.set("v2.3")
        app._settings_title_var.set("我的学习资料")
        self.root.update()
        with mock.patch.object(up.messagebox, "showerror") as err:
            _button(app._settings_window, "保存设置").invoke()
            self.root.update()
        self.assertFalse(err.called)
        self.assertIsNone(app._settings_window)
        cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertEqual(cfg["repo_name"], "paper-notes")
        self.assertEqual(cfg["ai"], {"provider": "deepseek", "enabled": True, "base_url": ai_assist.DEEPSEEK_BASE_URL, "model": ai_assist.DEEPSEEK_MODEL})
        raw_config = up.CONFIG_PATH.read_text(encoding="utf-8")
        self.assertNotIn(fake_key, raw_config)
        self.assertEqual(app.ai_key, fake_key)
        self.assertTrue(app.ai_settings.enabled)
        self.assertEqual(app.ai_settings.model, ai_assist.DEEPSEEK_MODEL)
        self.assertTrue(up.AI_KEY_PATH.is_file())
        self.assertNotIn(fake_key.encode("utf-8"), up.AI_KEY_PATH.read_bytes())
        self.assertEqual(app.tag_var.get(), "v2.3")
        self.assertEqual(app.title_var.get(), "我的学习资料")
        self.assertFalse(app._tag_auto)
        self.assertFalse(app._title_auto)

    def test_save_blocks_unverified_token_and_disabling_ai_does_not_require_key(self):
        app = self.make_app()
        app._open_settings("github")
        self.root.update()
        app.token_var.set("github_pat_fake_unverified_value")
        with mock.patch.object(up.messagebox, "showwarning") as warn:
            _button(app._settings_window, "保存设置").invoke()
            self.root.update()
        self.assertTrue(warn.called)
        self.assertEqual(warn.call_args.args[0], "GitHub 令牌尚未验证")
        self.assertIsNotNone(app._settings_window)
        self.assertFalse(up.CONFIG_PATH.exists())
        # 清空未验证令牌并关闭 AI 后，可正常保存上传参数。
        app.token_var.set("")
        app._settings_enabled_var.set(False)
        app._settings_tag_var.set("v9.0")
        app._settings_title_var.set("只改上传参数")
        app._settings_key_var.set("")
        with mock.patch.object(up.messagebox, "showerror") as err:
            _button(app._settings_window, "保存设置").invoke()
            self.root.update()
        self.assertFalse(err.called)
        self.assertIsNone(app._settings_window)
        cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertFalse(cfg["ai"]["enabled"])
        self.assertTrue(cfg["ai"]["base_url"].startswith("https://"))
        self.assertEqual(cfg["repo_name"], up.DEFAULT_REPO)
        self.assertEqual(app.tag_var.get(), "v9.0")

    def test_clear_saved_github_token_requires_confirmation_and_updates_state(self):
        up.CONFIG_PATH.write_text(json.dumps({"token": "github_pat_fake_saved_value", "login": "fake-user", "repo_name": "xmu-new-materials"}), encoding="utf-8")
        app = self.make_app()
        self.assertEqual(app._active_token, "github_pat_fake_saved_value")
        self.assertEqual(app._active_login, "fake-user")
        app._open_settings("github")
        self.root.update()
        with mock.patch.object(up.messagebox, "askyesno", return_value=False) as ask:
            _button(app._settings_window, "清除本机令牌").invoke()
            self.root.update()
        self.assertTrue(ask.called)
        self.assertEqual(app._active_login, "fake-user")
        self.assertIn("token", json.loads(up.CONFIG_PATH.read_text(encoding="utf-8")))
        with mock.patch.object(up.messagebox, "askyesno", return_value=True):
            _button(app._settings_window, "清除本机令牌").invoke()
            self.root.update()
        cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
        self.assertNotIn("token", cfg)
        self.assertNotIn("login", cfg)
        self.assertEqual(cfg["repo_name"], "xmu-new-materials")
        self.assertEqual(app.token_var.get(), "")
        self.assertEqual(app._active_login, "")
        self.assertIn("未连接", app.account_status_label.cget("text"))
        self.assertIn("未准备", app.repo_status_label.cget("text"))

    def test_connect_and_check_repo_from_settings_run_real_ui_callbacks(self):
        app = self.make_app()
        app._open_settings("github")
        self.root.update()
        app.token_var.set("github_pat_fake_connect_ok")
        calls = []

        def fake_github(method, path, token, payload=None, timeout=30):
            calls.append((method, path))
            if path == "/user":
                return {"login": "mock-user"}
            if method == "GET" and path == "/repos/mock-user/paper-notes":
                return {"name": "paper-notes", "private": False, "html_url": "https://github.com/mock-user/paper-notes"}
            raise AssertionError((method, path))

        with mock.patch.object(up, "github_api", side_effect=fake_github), \
                mock.patch.object(up.messagebox, "showwarning") as warn, \
                mock.patch.object(up.messagebox, "showerror") as err:
            app._verify_token()
            self.assertTrue(self.pump(lambda: not app._token_busy and app._active_login == "mock-user"))
            self.root.update()
            self.assertEqual(app._active_login, "mock-user")
            self.assertIn("@mock-user", app.account_status_label.cget("text"))
            self.assertEqual(str(app.verify_button.instate(["disabled"])), "False")
            app.repo_var.set("paper-notes")
            app._check_or_create_repo()
            self.assertTrue(self.pump(lambda: not app._repo_busy and app._repo_full_checked == "mock-user/paper-notes"))
            self.root.update()
            self.assertEqual(app._repo_full_checked, "mock-user/paper-notes")
            self.assertIn("仓库已就绪", app.repo_status_label.cget("text"))
            cfg = json.loads(up.CONFIG_PATH.read_text(encoding="utf-8"))
            self.assertEqual(cfg["token"], "github_pat_fake_connect_ok")
            self.assertEqual(cfg["login"], "mock-user")
            self.assertEqual(cfg["repo_name"], "paper-notes")
            self.assertFalse(warn.called)
            self.assertFalse(err.called)
        self.assertEqual(calls[:3], [("GET", "/user"), ("GET", "/repos/mock-user/paper-notes")])
        _button(app._settings_window, "取消").invoke()
        self.root.update()
        self.assertIsNone(app._settings_window)


if __name__ == "__main__":
    unittest.main()
