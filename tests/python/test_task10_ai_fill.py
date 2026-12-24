# -*- coding: utf-8 -*-
"""task_10：AI 课程名看内容、填写格式分类、预填只带格式正确文件、AI重填。

全部使用假 transport/假分析结果与临时 APPDATA；不联网、不读写真实凭据或历史。
"""
from __future__ import annotations

import base64
import json
import sys
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))
sys.path.insert(0, str(ROOT / "tests" / "python"))

import ai_assist as ai  # noqa: E402
import chuandeng_uploader as up  # noqa: E402
from test_ai_assist import FakeTransport, api_body, good_fields  # noqa: E402

FAKE_KEY = "sk-fake-task10-only-not-real"


def valid_result(name: str, **overrides) -> ai.AnalysisResult:
    fields = ai.parse_ai_fields(
        json.dumps({"fields": good_fields(**overrides)}, ensure_ascii=False),
        ai.rule_suggestions(name),
    )
    return ai.AnalysisResult(ok=True, fields=fields, model="fake-task10-model")


def invalid_result() -> ai.AnalysisResult:
    return ai.AnalysisResult(
        ok=False,
        error_code="AI_OUTPUT_INVALID",
        error_message="AI 返回的表单草稿不符合要求，请重试或手填",
    )


def decode_prefill(url: str) -> dict:
    token = url.split("#fill=", 1)[1]
    kind, data = token[:2], token[2:]
    raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
    if kind == "z:":
        raw = zlib.decompress(raw, -15)
    return json.loads(raw.decode("utf-8"))


class ContentCourseRuleTests(unittest.TestCase):
    def test_task10_prompt_requires_content_course_when_filename_is_unclear(self):
        prompt = ai._SYSTEM_PROMPT
        self.assertIn("如果文件名没有明确的课程名", prompt)
        self.assertIn("必须根据资料片段/摘要的具体内容判断它所属的课程", prompt)
        self.assertIn("不要因此直接给 null", prompt)
        self.assertIn("只有文件名和资料片段都无法判断时才给 null", prompt)
        # 仍保留课程名规范/长度与旧有上限，不破坏其他字段规则。
        for kept in ("最多 20 字", "简称如“高数”应写规范名“高等数学”", "不要猜课程代码", "1～250 字", "1～50 字"):
            self.assertIn(kept, prompt)
        self.assertIn("task10", ai.AI_PROMPT_VERSION)
        self.assertNotIn("task8-friendly-description", ai.AI_PROMPT_VERSION)

    def test_unclear_filename_sends_content_and_accepts_course_inferred_from_it(self):
        # 文件名没有任何课程信息，规则不预填课程；模型依据片段主题给出规范课程名时被接受。
        rules = ai.rule_suggestions("随手记.pdf")
        self.assertNotIn("course_name", rules)
        body = api_body(good_fields(course_name={"status": "suggested", "value": "线性代数"}))
        transport = FakeTransport([body])
        result = ai.analyze_excerpts(
            "随手记.pdf",
            "第三章 矩阵的初等变换；行列式、线性方程组与特征值、特征向量。",
            ai.AISettings(enabled=True),
            FAKE_KEY,
            transport=transport,
            sleep=lambda _: None,
        )
        self.assertTrue(result.ok)
        self.assertEqual(result.fields["course_name"], {"status": "suggested", "value": "线性代数"})
        sent = transport.calls[0]["payload"]["messages"][1]["content"]
        self.assertIn("随手记.pdf", sent)
        self.assertIn("行列式、线性方程组与特征值、特征向量", sent)
        self.assertIn("如果文件名没有明确的课程名", transport.calls[0]["payload"]["messages"][0]["content"])
        payload = json.dumps(result.to_assist_payload(), ensure_ascii=False)
        self.assertIn("线性代数", payload)
        self.assertNotIn(FAKE_KEY, payload)
        self.assertNotIn("行列式、线性方程组与特征值", payload)

    def test_prompt_version_change_invalidates_old_cache_identity(self):
        settings = ai.AISettings(enabled=True)
        key = ai.analysis_cache_key("随手记.pdf", "片段", "", settings)
        self.assertEqual(len(key), 64)
        with mock.patch.object(ai, "AI_PROMPT_VERSION", "older-version"):
            old_key = ai.analysis_cache_key("随手记.pdf", "片段", "", settings)
        self.assertNotEqual(key, old_key)


class RefillTransportTests(unittest.TestCase):
    def test_bypass_cache_resends_to_model_and_still_writes_new_valid_draft(self):
        settings = ai.AISettings(enabled=True)
        with tempfile.TemporaryDirectory() as tmp:
            cache = ai.AIResultCache(Path(tmp) / "ai_cache.json")
            first = FakeTransport([api_body(good_fields(course_name={"status": "suggested", "value": "高等数学"}))])
            original = ai.analyze_excerpts(
                "随手记.pdf", "极限、导数与积分。", settings, FAKE_KEY,
                cache=cache, transport=first, sleep=lambda _: None,
            )
            self.assertTrue(original.ok)
            self.assertFalse(original.cached)
            self.assertEqual(len(first.calls), 1)

            # 普通再次调用命中本机缓存，不请求模型。
            hit_transport = FakeTransport([])
            hit = ai.analyze_excerpts(
                "随手记.pdf", "极限、导数与积分。", settings, FAKE_KEY,
                cache=cache, transport=hit_transport, sleep=lambda _: None,
            )
            self.assertTrue(hit.cached)
            self.assertEqual(len(hit_transport.calls), 0)

            # AI重填显式绕过本机缓存，真实重发模型，并接受新返回的合法草稿。
            second = FakeTransport([api_body(good_fields(course_name={"status": "suggested", "value": "数学分析"}))])
            refilled = ai.analyze_excerpts(
                "随手记.pdf", "极限、导数与积分。", settings, FAKE_KEY,
                cache=cache, transport=second, sleep=lambda _: None, bypass_cache=True,
            )
            self.assertTrue(refilled.ok)
            self.assertFalse(refilled.cached)
            self.assertEqual(len(second.calls), 1)
            self.assertEqual(refilled.fields["course_name"]["value"], "数学分析")
            # 重填成功的新草稿覆盖旧缓存，后续普通调用命中新值。
            after = ai.analyze_excerpts(
                "随手记.pdf", "极限、导数与积分。", settings, FAKE_KEY,
                cache=cache, transport=FakeTransport([]), sleep=lambda _: None,
            )
            self.assertTrue(after.cached)
            self.assertEqual(after.fields["course_name"]["value"], "数学分析")

    def test_bypass_still_reports_invalid_format_without_faking_fields(self):
        settings = ai.AISettings(enabled=True)
        with tempfile.TemporaryDirectory() as tmp:
            cache = ai.AIResultCache(Path(tmp) / "ai_cache.json")
            bad_transport = FakeTransport([json.dumps({"choices": [{"message": {"content": "not json"}}]}).encode()])
            result = ai.analyze_excerpts(
                "随手记.pdf", "片段", settings, FAKE_KEY,
                cache=cache, bypass_cache=True, transport=bad_transport, sleep=lambda _: None,
            )
            self.assertFalse(result.ok)
            self.assertEqual(result.error_code, "AI_OUTPUT_INVALID")
            self.assertEqual(result.fields, {})
            self.assertEqual(len(bad_transport.calls), 1)


class ClassificationAndPrefillTests(unittest.TestCase):
    URL = "https://github.com/demo/xmu-materials/releases/download/v1/"

    def record(self, name: str, **extra) -> dict:
        rec = {"url": self.URL + name.lower() + ".pdf", "file_name": name + ".pdf", "time": "2026-12-22T12:00:00+08:00"}
        rec.update(extra)
        return rec

    def valid_assist(self) -> dict:
        return ai.sanitize_assist_for_prefill({
            "fields": good_fields(course_name={"status": "suggested", "value": "线性代数"}),
            "model": "fake-task10-model",
        })

    def test_status_inference_and_counts(self):
        valid = self.record("a", ai_assist=self.valid_assist())
        legacy_valid = self.record("legacy", ai_assist=self.valid_assist())
        explicit_valid = self.record("b", ai_fill_status=up.AI_FILL_VALID, ai_assist=self.valid_assist())
        invalid = self.record("c", ai_fill_status=up.AI_FILL_INVALID_FORMAT)
        failed = self.record("d", ai_fill_status=up.AI_FILL_FAILED)
        untouched = self.record("e")
        corrupted = self.record("f", ai_assist={"fields": "not-a-dict"})
        # 即使残留了合法草稿，明确标记格式不正确也以状态为准。
        explicit_invalid = self.record("g", ai_fill_status=up.AI_FILL_INVALID_FORMAT, ai_assist=self.valid_assist())
        for rec in (valid, legacy_valid, explicit_valid):
            self.assertEqual(up.ai_fill_status(rec), up.AI_FILL_VALID)
            self.assertEqual(up.ai_fill_label(rec), "格式正确")
        for rec in (invalid, corrupted, explicit_invalid):
            self.assertEqual(up.ai_fill_status(rec), up.AI_FILL_INVALID_FORMAT)
            self.assertEqual(up.ai_fill_label(rec), "格式不正确")
        self.assertEqual(up.ai_fill_status(failed), up.AI_FILL_FAILED)
        self.assertEqual(up.ai_fill_status(untouched), "")
        self.assertEqual(up.ai_fill_label(untouched), "—")
        counts = up.count_ai_fill_statuses([
            valid, legacy_valid, explicit_valid, invalid, failed, untouched, corrupted, explicit_invalid, None, {"url": ""},
        ])
        self.assertEqual(counts, {up.AI_FILL_VALID: 3, up.AI_FILL_INVALID_FORMAT: 3, up.AI_FILL_FAILED: 1, "none": 1})

    def test_prefill_skips_only_format_invalid_whole_records(self):
        preview = "https://github.com/demo/xmu-materials/releases/download/v1/preview-x.jpg"
        good = self.record("Good", ai_assist=self.valid_assist(), preview_url=preview)
        invalid = self.record("Bad", ai_fill_status=up.AI_FILL_INVALID_FORMAT, preview_url=preview, ai_assist=self.valid_assist())
        corrupted = self.record("Broken", ai_assist={"fields": []})
        failed = self.record("Failed", ai_fill_status=up.AI_FILL_FAILED)
        untouched = self.record("NoAi")
        rows = up.records_to_prefill_rows([good, invalid, corrupted, failed, untouched])
        self.assertEqual([r["title"] for r in rows], ["Good", "Failed", "NoAi"])
        self.assertEqual([r["url"] for r in rows], [good["url"], failed["url"], untouched["url"]])
        # 格式正确的保留白名单 AI 草稿；非格式类失败/未用 AI 只填链接标题，不丢原有预填能力。
        self.assertEqual(rows[0]["assist"]["fields"]["course_name"]["value"], "线性代数")
        self.assertNotIn("assist", rows[1])
        self.assertNotIn("assist", rows[2])
        payload = decode_prefill(up.build_prefill_url(rows))
        self.assertEqual(payload["v"], 2)
        dumped = json.dumps(payload, ensure_ascii=False)
        self.assertNotIn("Bad", dumped)
        self.assertNotIn("Broken", dumped)
        self.assertIn("Good", dumped)
        self.assertIn("NoAi", dumped)

    def test_all_invalid_yields_no_rows(self):
        records = [
            self.record("Bad1", ai_fill_status=up.AI_FILL_INVALID_FORMAT),
            self.record("Bad2", ai_assist={"fields": "broken"}),
        ]
        self.assertEqual(up.records_to_prefill_rows(records), [])

    def test_display_order_groups_valid_then_invalid_then_others_stably(self):
        records = [
            self.record("none0"),
            self.record("bad1", ai_fill_status=up.AI_FILL_INVALID_FORMAT),
            self.record("good2", ai_assist=self.valid_assist()),
            self.record("failed3", ai_fill_status=up.AI_FILL_FAILED),
            self.record("bad4", ai_fill_status=up.AI_FILL_INVALID_FORMAT),
            self.record("good5", ai_assist=self.valid_assist()),
            self.record("broken6", ai_assist={"fields": "broken"}),
        ]
        self.assertEqual(up.ordered_history_indices(records), [2, 5, 1, 4, 6, 3, 0])


class UploaderTask10UiTests(unittest.TestCase):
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
        self.app.ai_key = FAKE_KEY
        self.app.ai_settings = ai.AISettings(enabled=True)
        return self.app

    def pump(self, predicate, timeout=5.0):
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

    def make_record(self, name: str, index: int) -> dict:
        return {
            "time": f"2026-12-22T12:00:0{index}+08:00",
            "file_name": name,
            "file_path": str(self.make_file(name)),
            "url": f"https://github.com/demo/xmu-new-materials/releases/download/v1.0/{index}.txt",
            "title": "传灯文件上传",
        }

    def collect_messageboxes(self):
        infos = []
        warns = []

        def info(title, message, **kwargs):
            infos.append((title, message))

        def warning(title, message, **kwargs):
            warns.append((title, message))

        return infos, warns, info, warning

    def test_ai_fill_classifies_persists_skips_invalid_in_prefill_and_refills_only_invalid(self):
        app = self.make_app()
        records = [self.make_record(name, i) for i, name in enumerate(("a.txt", "b.txt", "c.txt", "d.txt"))]
        app.current_records = records
        app.history = list(records)
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")
        self.assertEqual(str(app.ai_refill_button.cget("text")), "AI重填")

        calls = []
        b_attempts = {"count": 0}

        def fake_analyze(path, settings, api_key, **kwargs):
            name = Path(path).name
            calls.append((name, kwargs, api_key))
            if name == "b.txt":
                b_attempts["count"] += 1
                if b_attempts["count"] == 1:
                    return invalid_result()
                return valid_result(name, course_name={"status": "suggested", "value": "线性代数"})
            if name == "d.txt":
                return ai.AnalysisResult(ok=False, error_code="UPSTREAM", error_message="AI 服务暂时不可用，请稍后重试")
            return valid_result(name)

        infos, warns, info_cb, warn_cb = self.collect_messageboxes()
        with mock.patch.object(ai, "analyze_file", side_effect=fake_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True) as ask, \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb), \
                mock.patch.object(up.messagebox, "showerror") as err:
            app._generate_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "initial AI fill did not finish")
            self.root.update()
            self.assertFalse(err.called)
            self.assertFalse(warns)
            self.assertTrue(ask.called)
            self.assertEqual([c[0] for c in calls], ["a.txt", "b.txt", "c.txt", "d.txt"])
            for _name, kwargs, api_key in calls:
                self.assertIs(kwargs["cache"], app.ai_cache)
                self.assertFalse(kwargs["bypass_cache"])
                self.assertEqual(api_key, FAKE_KEY)
            self.assertEqual([up.ai_fill_status(r) for r in records], [
                up.AI_FILL_VALID, up.AI_FILL_INVALID_FORMAT, up.AI_FILL_VALID, up.AI_FILL_FAILED,
            ])
            self.assertNotIn("ai_assist", records[1])
            self.assertNotIn("ai_assist", records[3])
            self.assertEqual(records[0]["ai_assist"]["fields"]["course_name"]["value"], "高等数学")
            title, message = infos[-1]
            self.assertEqual(title, "AI 草稿已生成")
            self.assertIn("已生成 2 份格式正确的草稿", message)
            self.assertIn("AI 返回格式不正确：1 份", message)
            self.assertIn("AI重填", message)
            self.assertIn("只会填入格式正确的文件", message)
            self.assertIn("其他原因未生成", message)
            # 分类写入本机历史（包括没有成功草稿的格式错误）。
            saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
            self.assertEqual([r[up.AI_FILL_STATUS_KEY] for r in saved], [
                up.AI_FILL_VALID, up.AI_FILL_INVALID_FORMAT, up.AI_FILL_VALID, up.AI_FILL_FAILED,
            ])
            self.assertNotIn("ai_assist", saved[1])
            # 表格按 格式正确 → 格式不正确 → 其他 分组，iid 保留原下标。
            children = app.history_tree.get_children()
            self.assertEqual(list(children), ["0", "2", "1", "3"])
            self.assertEqual([app.history_tree.set(iid, "ai") for iid in children], ["格式正确", "格式正确", "格式不正确", "未生成"])
            self.assertEqual(app.ai_summary_var.get(), "AI填写：格式正确 2 份 · 格式不正确 1 份（可点「AI重填」）")
            self.assertEqual(str(app.ai_generate_button.cget("state")), "normal")
            self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
            self.assertIn("ai_bad", app.history_tree.item("1", "tags"))

            # 打开上传页并预填：只带格式正确及未使用/非格式失败的记录，格式错误的整条跳过。
            opened = []
            infos.clear()
            with mock.patch.object(up, "open_url_in_browser", side_effect=lambda url: opened.append(url) or True):
                app._open_submit_with_records(records)
            self.assertEqual(len(opened), 1)
            self.assertTrue(opened[0].startswith("https://chuangdeng.xyz/submit#fill="))
            payload = decode_prefill(opened[0])
            urls = [row[0] for row in payload["rows"]]
            self.assertEqual(urls, [records[0]["url"], records[2]["url"], records[3]["url"]])
            self.assertNotIn(records[1]["url"], urls)
            by_url = {row[0]: row for row in payload["rows"]}
            self.assertIn("assist", by_url[records[0]["url"]][2])
            self.assertIn("assist", by_url[records[2]["url"]][2])
            self.assertEqual(len(by_url[records[3]["url"]]), 2)
            self.assertTrue(any(title == "已跳过格式不正确的文件" and "1 份 AI 返回格式不正确" in msg for title, msg in infos))
            self.assertIn("另有 1 份 AI 格式不正确未预填", app.status_var.get())

            # AI重填：只把格式不正确的 b 重新发送，明确绕过本机缓存；成功后归入格式正确。
            calls.clear()
            infos.clear()
            ask.reset_mock()
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)), "AI refill did not finish")
            self.root.update()
            self.assertTrue(ask.called)
            self.assertIn("1 份 AI 返回格式不正确", ask.call_args.args[1])
            self.assertEqual([c[0] for c in calls], ["b.txt"])
            self.assertTrue(calls[0][1]["bypass_cache"])
            self.assertIs(calls[0][1]["cache"], app.ai_cache)
            self.assertEqual([up.ai_fill_status(r) for r in records], [
                up.AI_FILL_VALID, up.AI_FILL_VALID, up.AI_FILL_VALID, up.AI_FILL_FAILED,
            ])
            self.assertEqual(records[1]["ai_assist"]["fields"]["course_name"]["value"], "线性代数")
            self.assertEqual(infos[-1][0], "AI重填完成")
            self.assertIn("已生成 1 份格式正确的草稿", infos[-1][1])
            self.assertEqual(app.ai_summary_var.get(), "AI填写：格式正确 3 份 · 格式不正确 0 份")
            self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")
            # 重填成功的 b（原下标 1）归入格式正确组，组内按上传顺序回到 a、b、c。
            self.assertEqual(list(app.history_tree.get_children()), ["0", "1", "2", "3"])
            self.assertEqual([app.history_tree.set(iid, "ai") for iid in app.history_tree.get_children()], ["格式正确", "格式正确", "格式正确", "未生成"])
            saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
            self.assertEqual(saved[1][up.AI_FILL_STATUS_KEY], up.AI_FILL_VALID)
            self.assertEqual(saved[1]["ai_assist"]["fields"]["course_name"]["value"], "线性代数")

            # 重填成功后再次预填：这次四条都在，包括刚恢复的 b 的 AI 草稿。
            opened.clear()
            infos.clear()
            with mock.patch.object(up, "open_url_in_browser", side_effect=lambda url: opened.append(url) or True):
                app._open_submit_with_records(records)
            self.assertEqual(len(opened), 1)
            payload = decode_prefill(opened[0])
            self.assertEqual([row[0] for row in payload["rows"]], [r["url"] for r in records])
            by_url = {row[0]: row for row in payload["rows"]}
            self.assertIn("assist", by_url[records[1]["url"]][2])
            self.assertFalse(any(title == "已跳过格式不正确的文件" for title, _ in infos))

    def test_refill_temporary_provider_failure_keeps_invalid_record_eligible(self):
        app = self.make_app()
        rec = self.make_record("retry.txt", 0)
        rec[up.AI_FILL_STATUS_KEY] = up.AI_FILL_INVALID_FORMAT
        app.current_records = [rec]
        app.history = [rec]
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        infos, warns, info_cb, warn_cb = self.collect_messageboxes()
        calls = []

        def fake_analyze(path, settings, api_key, **kwargs):
            calls.append(kwargs)
            return ai.AnalysisResult(ok=False, error_code="UPSTREAM", error_message="AI 服务暂时不可用，请稍后重试")

        with mock.patch.object(ai, "analyze_file", side_effect=fake_analyze), \
                mock.patch.object(up.messagebox, "askyesno", return_value=True), \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb):
            app._refill_ai_suggestions()
            self.assertTrue(self.pump(lambda: not app._ai_running and bool(infos)))
            self.root.update()
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0]["bypass_cache"])
        self.assertEqual(up.ai_fill_status(rec), up.AI_FILL_INVALID_FORMAT)
        self.assertNotIn("ai_assist", rec)
        self.assertFalse(warns)
        self.assertEqual(infos[-1][0], "AI 未生成草稿")
        self.assertIn("仍有 1 份格式不正确的资料未重填成功", infos[-1][1])
        self.assertEqual(str(app.ai_refill_button.cget("state")), "normal")
        self.assertEqual(up.ai_fill_label(rec), "格式不正确")
        self.assertEqual(app.ai_summary_var.get(), "AI填写：格式正确 0 份 · 格式不正确 1 份（可点「AI重填」）")
        saved = json.loads(up.HISTORY_PATH.read_text(encoding="utf-8"))
        self.assertEqual(saved[0][up.AI_FILL_STATUS_KEY], up.AI_FILL_INVALID_FORMAT)

    def test_refill_without_invalid_files_does_nothing_and_explains(self):
        app = self.make_app()
        good = self.make_record("ok.txt", 0)
        good[up.AI_FILL_STATUS_KEY] = up.AI_FILL_VALID
        good["ai_assist"] = ai.sanitize_assist_for_prefill({"fields": good_fields(), "model": "fake-task10-model"})
        app.current_records = [good]
        app.history = [good]
        app._refresh_history_tree()
        self.assertEqual(str(app.ai_refill_button.cget("state")), "disabled")
        infos, _warns, info_cb, warn_cb = self.collect_messageboxes()
        with mock.patch.object(ai, "analyze_file") as analyze, \
                mock.patch.object(up.messagebox, "askyesno") as ask, \
                mock.patch.object(up.messagebox, "showinfo", side_effect=info_cb), \
                mock.patch.object(up.messagebox, "showwarning", side_effect=warn_cb):
            app._refill_ai_suggestions()
        self.assertFalse(analyze.called)
        self.assertFalse(ask.called)
        self.assertEqual(infos[-1][0], "没有需要重填的资料")
        self.assertIn("没有「AI 返回格式不正确」", infos[-1][1])


if __name__ == "__main__":
    unittest.main()
