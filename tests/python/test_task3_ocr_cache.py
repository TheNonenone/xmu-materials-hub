# -*- coding: utf-8 -*-
"""task_3：ZIP 本机 OCR 摘要与上传助手 AI 上下文隔离/本地缓存测试（不联网、不使用真实 Key）。"""
from __future__ import annotations

import base64
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))

import ai_assist as ai  # noqa: E402
import local_ocr  # noqa: E402

FAKE_KEY = "sk-fake-task3-only-not-real"
FONT_CANDIDATES = (
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\simsun.ttc",
)


def _text_png(lines: list[str], *, color: str = "black", size: tuple[int, int] = (1100, 520)) -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    font_path = next((p for p in FONT_CANDIDATES if Path(p).exists()), None)
    if not font_path:
        raise unittest.SkipTest("no CJK font available for synthetic OCR image")
    img = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.truetype(font_path, 46)
    y = 40
    for line in lines:
        draw.text((50, y), line, fill=color, font=font)
        y += 110
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _blank_png(color: str = "red") -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (32, 24), color).save(buf, format="PNG")
    return buf.getvalue()


def _zip(path: Path, entries: list[tuple[str, bytes]]) -> None:
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries:
            zf.writestr(name, data)


def _fields(**overrides) -> dict:
    fields = {
        "material_type": {"status": "suggested", "value": "lecture_notes", "reason": "RULE_FILENAME_KEYWORD"},
        "course_name": {"status": "suggested", "value": "数据结构"},
        "college": {"status": "uncertain", "value": None, "candidates": ["信息学院", "数学科学学院"], "reason": "MULTIPLE_COLLEGES"},
        "description": {"status": "draft", "value": "围绕线性表、树与图整理的复习提纲。"},
        "tags": {"status": "suggested", "value": ["数据结构", "线性表", "复习"]},
    }
    fields.update(overrides)
    return fields


def _api_body(fields: dict, *, usage: dict | None = None) -> bytes:
    usage = usage or {"prompt_tokens": 400, "completion_tokens": 120, "total_tokens": 520}
    return json.dumps({
        "choices": [{"message": {"role": "assistant", "content": json.dumps({"fields": fields}, ensure_ascii=False)}}],
        "usage": usage,
    }, ensure_ascii=False).encode("utf-8")


class FakeTransport:
    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.calls: list[dict] = []

    def __call__(self, url, headers, payload, timeout):
        self.calls.append({"url": url, "headers": headers, "payload": json.loads(json.dumps(payload))})
        if not self.responses:
            raise AssertionError("unexpected network call")
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return 200, {"content-type": "application/json"}, response


class LocalOcrRuntimeTests(unittest.TestCase):
    @unittest.skipUnless(local_ocr.availability()[0], "RapidOCR/ONNX Runtime not installed")
    def test_real_rapidocr_reads_synthetic_chinese_image_locally(self):
        png = _text_png(["数据结构期末复习提纲", "第一章 线性表与链表", "二叉树遍历"])
        result = local_ocr.recognize_image_bytes(png)
        self.assertTrue(result.ok, result.error)
        joined = "\n".join(result.lines)
        self.assertIn("数据结构", joined)
        self.assertIn("线性表", joined)
        self.assertEqual((result.width, result.height), (1100, 520))

    @unittest.skipUnless(local_ocr.availability()[0], "RapidOCR/ONNX Runtime not installed")
    def test_real_scanned_pdf_inside_zip_falls_back_to_local_ocr(self):
        try:
            import pymupdf
            import pypdf  # noqa: F401
        except ImportError:
            self.skipTest("pymupdf/pypdf not installed")
        png = _text_png(["扫描版复习提纲", "操作系统 进程与线程", "第二章 内存管理"])
        doc = pymupdf.open()
        page = doc.new_page(width=1100, height=520)
        page.insert_image(page.rect, stream=png)
        pdf = doc.tobytes()
        doc.close()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "扫描件合集.zip"
            _zip(path, [("操作系统/扫描版复习提纲.pdf", pdf)])
            ext = ai.extract_document(path, 12000)
            self.assertTrue(ext.supported)
            self.assertIn("扫描版复习提纲.pdf", ext.text)
            self.assertIn("本机 OCR 识别文本", ext.text)
            self.assertIn("操作系统", ext.text)
            self.assertIn("内存管理", ext.text)
            self.assertNotIn("base64", ext.text)


class ArchiveOcrDigestTests(unittest.TestCase):
    def test_zip_digest_includes_local_ocr_text_and_never_sends_pixels(self):
        png = _blank_png("blue")
        md = "# 数据结构复习\n\n包含线性表与二叉树。".encode("utf-8")
        fake = local_ocr.OcrResult(ok=True, text="课堂板书 OCR：二叉树遍历\n前序、中序、后序", lines=("课堂板书 OCR：二叉树遍历", "前序、中序、后序"))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "数据结构资料包.zip"
            _zip(path, [("笔记.md", md), ("板书/遍历截图.png", png)])
            with patch.object(local_ocr, "availability", return_value=(True, "FakeOCR 本机离线")), \
                    patch.object(local_ocr, "recognize_image_bytes", return_value=fake) as rec:
                ext = ai.extract_document(path, 12000)
            self.assertTrue(ext.supported)
            self.assertIn("本机 OCR 识别文本", ext.text)
            self.assertIn("二叉树遍历", ext.text)
            self.assertIn("PNG 32×24", ext.text)
            self.assertIn("FakeOCR", ext.text)
            rec.assert_called_once_with(png)
            # 真正送给模型的仍只有摘要文字，不含图片字节/base64/数据 URL。
            seen = FakeTransport([_api_body(_fields())])
            with patch.object(local_ocr, "availability", return_value=(True, "FakeOCR 本机离线")), \
                    patch.object(local_ocr, "recognize_image_bytes", return_value=fake):
                result = ai.analyze_file(path, ai.AISettings(), FAKE_KEY, transport=seen)
            self.assertTrue(result.ok)
            sent = json.dumps(seen.calls[0]["payload"]["messages"], ensure_ascii=False)
            self.assertIn("二叉树遍历", sent)
            self.assertIn("可能有误", sent)
            self.assertNotIn(base64.b64encode(png).decode("ascii")[:32], sent)
            self.assertNotIn("data:image", sent)
            self.assertNotIn(FAKE_KEY, sent)

    def test_zip_digest_degrades_to_metadata_when_ocr_unavailable(self):
        png = _blank_png("green")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "资料.zip"
            _zip(path, [("截图.png", png)])
            with patch.object(local_ocr, "availability", return_value=(False, "本机未安装 OCR 组件")), \
                    patch.object(local_ocr, "recognize_image_bytes") as rec:
                ext = ai.extract_document(path, 12000)
            self.assertTrue(ext.supported)
            self.assertIn("本机未配置 OCR", ext.text)
            self.assertIn("PNG 32×24", ext.text)
            rec.assert_not_called()

    def test_zip_ocr_is_capped_per_archive(self):
        counter = {"n": 0}

        def fake(data):
            counter["n"] += 1
            i = counter["n"]
            return local_ocr.OcrResult(ok=True, text=f"图片{i}的识别文字：栈与队列", lines=(f"图片{i}的识别文字：栈与队列",))

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "多图.zip"
            _zip(path, [(f"截图{i}.png", _blank_png()) for i in range(11)])
            with patch.object(local_ocr, "availability", return_value=(True, "FakeOCR")), \
                    patch.object(local_ocr, "recognize_image_bytes", side_effect=fake):
                ext = ai.extract_document(path, 12000)
            self.assertTrue(ext.supported)
            self.assertEqual(counter["n"], ai.ARCHIVE_OCR_MAX_IMAGES)
            self.assertIn("栈与队列", ext.text)
            self.assertLessEqual(len(ext.text), 12000)

    def test_scanned_pdf_uses_ocr_but_text_layer_pdf_does_not(self):
        try:
            import pymupdf
        except ImportError:
            self.skipTest("pymupdf not installed")
        # 纯图片 PDF（没有文字层）应触发 OCR。
        doc = pymupdf.open()
        page = doc.new_page(width=400, height=300)
        page.insert_image(page.rect, stream=_blank_png())
        scanned = doc.tobytes()
        doc.close()
        fake_pdf = local_ocr.OcrResult(ok=True, text="扫描页 OCR：概率论 条件概率", lines=("扫描页 OCR：概率论 条件概率",))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "扫描资料包.zip"
            _zip(path, [("概率论扫描页.pdf", scanned)])
            with patch.object(local_ocr, "availability", return_value=(True, "FakeOCR")), \
                    patch.object(local_ocr, "recognize_pdf_bytes", return_value=fake_pdf) as pdf_rec:
                ext = ai.extract_document(path, 12000)
            self.assertTrue(ext.supported)
            self.assertIn("条件概率", ext.text)
            self.assertIn("本机 OCR 识别文本", ext.text)
            self.assertEqual(pdf_rec.call_args.kwargs["max_pages"], ai.ARCHIVE_OCR_MAX_PDF_PAGES)

            # 有文字层的 PDF 直接用文字层，不重复 OCR。
            doc = pymupdf.open()
            page = doc.new_page()
            page.insert_text((72, 72), "Normal PDF text layer: limits and derivatives")
            textual = doc.tobytes()
            doc.close()
            path2 = Path(tmp) / "文字版.zip"
            _zip(path2, [("高数.pdf", textual)])
            with patch.object(local_ocr, "availability", return_value=(True, "FakeOCR")), \
                    patch.object(local_ocr, "recognize_pdf_bytes") as pdf_rec2:
                ext2 = ai.extract_document(path2, 12000)
            self.assertIn("derivatives", ext2.text)
            pdf_rec2.assert_not_called()


class AiContextIsolationTests(unittest.TestCase):
    def test_stable_system_prefix_is_shared_but_file_data_stays_in_user_message(self):
        a = ai.build_messages("文件A.md", "文件A独有片段：极限", ai.rule_suggestions("文件A.md"), [{"title": "参考一"}])
        b = ai.build_messages("文件B.zip", "文件B独有片段：二叉树", ai.rule_suggestions("文件B.zip"), [{"title": "参考二"}])
        self.assertEqual(a[0]["content"], b[0]["content"])
        self.assertEqual([m["role"] for m in a], ["system", "user"])
        self.assertNotIn("文件A独有片段", a[0]["content"])
        self.assertIn("文件A独有片段", a[1]["content"])
        self.assertNotIn("文件A独有片段", b[1]["content"])
        self.assertNotIn("文件B独有片段", a[1]["content"])

    def test_second_pass_is_fresh_context_not_previous_conversation(self):
        first_fields = _fields(
            college={"status": "uncertain", "value": None, "reason": "INSUFFICIENT_EVIDENCE"},
            description={"status": "draft", "value": "第一轮回答独有标记：只有第一轮才有的内容"},
        )
        second_fields = _fields(college={"status": "suggested", "value": "信息学院"}, description={"status": "draft", "value": "第二轮不同简介"})
        transport = FakeTransport([_api_body(first_fields), _api_body(second_fields)])
        settings = ai.AISettings()
        result = ai.analyze_excerpts(
            "数据结构复习提纲.md", "第一轮片段：线性表。", settings, FAKE_KEY,
            expanded_excerpt="第一轮片段：线性表。补充第二轮片段：二叉树、图、排序与查找。", transport=transport,
        )
        self.assertTrue(result.ok)
        self.assertEqual(result.attempts, 2)
        self.assertEqual(len(transport.calls), 2)
        for call in transport.calls:
            roles = [m["role"] for m in call["payload"]["messages"]]
            self.assertEqual(roles, ["system", "user"])
            self.assertNotIn("assistant", roles)
        self.assertEqual(transport.calls[0]["payload"]["messages"][0]["content"], transport.calls[1]["payload"]["messages"][0]["content"])
        second_user = transport.calls[1]["payload"]["messages"][1]["content"]
        self.assertIn("补充第二轮片段", second_user)
        self.assertNotIn("第一轮回答独有标记", second_user)
        # 只补第一轮未定字段，第一轮确定的简介不被二轮覆盖。
        self.assertIn("第一轮回答独有标记", result.fields["description"]["value"])
        self.assertEqual(result.fields["college"]["value"], "信息学院")

    def test_provider_cache_usage_fields_are_parsed_without_affecting_assistant_payload(self):
        body = json.dumps({
            "choices": [{"message": {"role": "assistant", "content": json.dumps({"fields": _fields()}, ensure_ascii=False)}}],
            "usage": {"prompt_tokens": 500, "completion_tokens": 100, "total_tokens": 600, "prompt_cache_hit_tokens": 320, "prompt_cache_miss_tokens": 180},
        }, ensure_ascii=False).encode("utf-8")
        result = ai.analyze_excerpts("数据结构笔记.md", "线性表与树。", ai.AISettings(), FAKE_KEY, transport=lambda *a: (200, {}, body))
        self.assertTrue(result.ok)
        self.assertEqual((result.usage.prompt_tokens, result.usage.cache_hit_tokens, result.usage.cache_miss_tokens), (500, 320, 180))
        self.assertNotIn("usage", result.to_assist_payload())
        self.assertNotIn("cache_hit", json.dumps(result.to_assist_payload(), ensure_ascii=False))
        body2 = json.dumps({
            "choices": [{"message": {"role": "assistant", "content": "{}"}}],
            "usage": {"prompt_tokens": 500, "completion_tokens": 10, "total_tokens": 510, "prompt_tokens_details": {"cached_tokens": 256}},
        }).encode("utf-8")
        chat = ai.call_chat(ai.AISettings(), FAKE_KEY, [{"role": "user", "content": "x"}], transport=lambda *a: (200, {}, body2))
        self.assertEqual((chat.usage.cache_hit_tokens, chat.usage.cache_miss_tokens), (256, 244))


class AiLocalCacheTests(unittest.TestCase):
    def test_same_input_hits_cache_without_api_call_and_cache_contains_no_key_or_excerpt(self):
        raw_excerpt = "原始资料独有片段XYZ987：不要写进缓存文件。"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "ai_cache.json"
            cache = ai.AIResultCache(path)
            first_transport = FakeTransport([_api_body(_fields(description={"status": "draft", "value": "数据结构复习资料，涵盖线性表、树、图与查找排序。"}))])
            first = ai.analyze_excerpts("数据结构复习提纲.md", raw_excerpt, ai.AISettings(), FAKE_KEY, cache=cache, transport=first_transport)
            self.assertTrue(first.ok)
            self.assertFalse(first.cached)
            self.assertEqual(first.attempts, 1)
            self.assertEqual(len(first_transport.calls), 1)
            self.assertGreater(first.usage.total_tokens, 0)
            self.assertTrue(path.exists())
            raw_cache = path.read_text(encoding="utf-8")
            self.assertNotIn(FAKE_KEY, raw_cache)
            self.assertNotIn("原始资料独有片段", raw_cache)
            self.assertNotIn("不要写进缓存文件", raw_cache)
            self.assertNotIn("Bearer", raw_cache)

            never = FakeTransport()
            second = ai.analyze_excerpts("数据结构复习提纲.md", raw_excerpt, ai.AISettings(), "sk-another-fake", cache=cache, transport=never)
            self.assertTrue(second.ok)
            self.assertTrue(second.cached)
            self.assertEqual(second.attempts, 0)
            self.assertEqual(second.usage.total_tokens, 0)
            self.assertEqual(second.fields["description"]["value"], "数据结构复习资料，涵盖线性表、树、图与查找排序。")
            self.assertEqual(len(never.calls), 0)
            # 新实例从磁盘加载仍能复用，且读取时重新经过白名单校验。
            reloaded = ai.AIResultCache(path)
            third = ai.analyze_excerpts("数据结构复习提纲.md", raw_excerpt, ai.AISettings(), FAKE_KEY, cache=reloaded, transport=never)
            self.assertTrue(third.ok and third.cached)
            self.assertEqual(third.fields["material_type"]["value"], "lecture_notes")

    def test_cache_identity_separates_content_filename_endpoint_model_second_pass_and_references(self):
        s = ai.AISettings()
        base = ai.analysis_cache_key("数据结构笔记.md", "线性表", "", s)
        self.assertEqual(base, ai.analysis_cache_key("数据结构笔记.md", "线性表", "", ai.AISettings(enabled=False)))
        variants = [
            ai.analysis_cache_key("数据结构笔记.md", "线性表与链表", "", s),
            ai.analysis_cache_key("线性代数笔记.md", "线性表", "", s),
            ai.analysis_cache_key("数据结构笔记.md", "线性表", "更多补充片段", s),
            ai.analysis_cache_key("数据结构笔记.md", "线性表", "", ai.AISettings(model="deepseek-flash")),
            ai.analysis_cache_key("数据结构笔记.md", "线性表", "", ai.AISettings(base_url=ai.DEEPSEEK_BASE_URL, model="deepseek-flash")),
            ai.analysis_cache_key("数据结构笔记.md", "线性表", "", s, [{"title": "不同参考"}]),
        ]
        self.assertEqual(len(set([base] + variants)), 7)
        # 不同内容必须重新请求，不能串用上一份文件的草稿。
        with tempfile.TemporaryDirectory() as tmp:
            cache = ai.AIResultCache(Path(tmp) / "ai_cache.json")
            a = ai.analyze_excerpts("笔记A.md", "内容A：线性表。", s, FAKE_KEY, cache=cache, transport=FakeTransport([_api_body(_fields(description={"status": "draft", "value": "A文件的简介。"}))]))
            t_b = FakeTransport([_api_body(_fields(description={"status": "draft", "value": "B文件的简介。"}))])
            b = ai.analyze_excerpts("笔记B.md", "内容B：二叉树。", s, FAKE_KEY, cache=cache, transport=t_b)
            self.assertTrue(a.ok and b.ok)
            self.assertFalse(b.cached)
            self.assertEqual(len(t_b.calls), 1)
            self.assertIn("B文件", b.fields["description"]["value"])
            # 换模型重新请求。
            other = ai.AISettings(base_url=ai.DEEPSEEK_BASE_URL, model="deepseek-flash")
            t_other = FakeTransport([_api_body(_fields(description={"status": "draft", "value": "另一模型的简介。"}))])
            c = ai.analyze_excerpts("笔记A.md", "内容A：线性表。", other, FAKE_KEY, cache=cache, transport=t_other)
            self.assertTrue(c.ok)
            self.assertFalse(c.cached)
            self.assertEqual(len(t_other.calls), 1)
            # 再问原模型/原内容仍命中原 A，不被 B 或另一模型覆盖。
            again = ai.analyze_excerpts("笔记A.md", "内容A：线性表。", s, FAKE_KEY, cache=cache, transport=FakeTransport())
            self.assertTrue(again.cached)
            self.assertEqual(again.fields["description"]["value"], "A文件的简介。")

    def test_tampered_ttl_expired_and_evicted_cache_entries_are_ignored(self):
        now = {"t": 1000.0}
        key = "a" * 64
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "ai_cache.json"
            cache = ai.AIResultCache(path, ttl_seconds=100, now=lambda: now["t"])
            cache.put(key, _fields())
            self.assertIsNotNone(cache.get(key))
            data = json.loads(path.read_text(encoding="utf-8"))
            data["entries"][key]["fields"]["description"]["value"] = "被改写的缓存内容"
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            self.assertIsNone(ai.AIResultCache(path, ttl_seconds=100, now=lambda: now["t"]).get(key))
            # 过期失效。
            cache2 = ai.AIResultCache(path, ttl_seconds=100, now=lambda: now["t"])
            cache2.put(key, _fields())
            now["t"] += 101
            self.assertIsNone(cache2.get(key))
            # 上限淘汰最旧条目。
            lru = ai.AIResultCache(path=None, max_entries=2, ttl_seconds=1000, now=lambda: now["t"])
            lru.put("a" * 64, _fields())
            now["t"] += 1
            lru.put("b" * 64, _fields())
            now["t"] += 1
            lru.put("c" * 64, _fields())
            self.assertEqual(len(lru), 2)
            self.assertIsNone(lru.get("a" * 64))
            self.assertIsNotNone(lru.get("c" * 64))

    def test_cache_disk_failure_never_breaks_ai_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory_as_cache = Path(tmp) / "this_is_a_directory"
            directory_as_cache.mkdir()
            cache = ai.AIResultCache(directory_as_cache)
            transport = FakeTransport([_api_body(_fields())])
            result = ai.analyze_excerpts("数据结构笔记.md", "线性表。", ai.AISettings(), FAKE_KEY, cache=cache, transport=transport)
            self.assertTrue(result.ok)
            self.assertFalse(result.cached)
            self.assertEqual(len(transport.calls), 1)


if __name__ == "__main__":
    unittest.main()
