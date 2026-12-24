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


if __name__ == "__main__":
    unittest.main()
