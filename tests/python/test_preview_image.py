"""第一页预览图生成测试：真实 PDF/图片用本地库渲染；Office COM 冒烟默认跳过。"""
from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "software" / "uploader"))

import preview_image  # noqa: E402


def make_test_pdf(path: Path, pages: int = 2) -> None:
    # 第二页用来验证确实只渲染第一页；全部是手工构造的合法最小 PDF。
    kids = " ".join(f"{i + 3} 0 R" for i in range(pages))
    font_id = 3 + pages * 2
    objects: list[bytes | None] = [None] * (font_id + 1)
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {pages} >>".encode()
    for i in range(pages):
        page_id = i + 3
        content_id = i + 3 + pages
        text = f"PAGE {i + 1} Preview".encode()
        stream = b"BT /F1 24 Tf 72 760 Td (" + text + b") Tj ET"
        objects[page_id] = f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {content_id} 0 R >>".encode()
        objects[content_id] = f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"
    objects[font_id] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    data = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects[1:], 1):
        assert obj is not None
        offsets.append(len(data))
        data += f"{i} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(data)
    data += f"xref\n0 {len(objects)}\n0000000000 65535 f \n".encode()
    for off in offsets[1:]:
        data += f"{off:010d} 00000 n \n".encode()
    data += f"trailer\n<< /Size {len(objects)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.write_bytes(data)


class PreviewImageTests(unittest.TestCase):
    def test_pdf_first_page_renders_small_jpeg(self):
        try:
            import pymupdf  # noqa: F401
            from PIL import Image
        except ImportError:
            self.skipTest("optional renderer not installed")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pdf = root / "资料.pdf"
            make_test_pdf(pdf, pages=2)
            result = preview_image.generate_first_page_preview(pdf, root / "out")
            self.assertTrue(result.ok, result.message)
            self.assertEqual(result.path, root / "out" / "first-page.jpg")
            data = result.path.read_bytes()
            self.assertTrue(data.startswith(b"\xff\xd8"))
            self.assertLessEqual(len(data), preview_image.MAX_PREVIEW_BYTES)
            self.assertEqual(result.bytes, len(data))
            self.assertGreater(result.width, 100)
            self.assertLessEqual(result.width, preview_image.MAX_PREVIEW_WIDTH)
            with Image.open(result.path) as img:
                self.assertEqual(img.format, "JPEG")
                self.assertEqual((img.width, img.height), (result.width, result.height))
            # 是真正的第一页：图中有深色文字像素（不是空白占位图）。
            with Image.open(result.path).convert("L") as img:
                self.assertLess(img.getextrema()[0], 80)

    def test_image_file_uses_first_frame_and_limits_size(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("Pillow not installed")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "第一页.png"
            Image.new("RGB", (1400, 1800), (230, 240, 255)).save(src, format="PNG")
            result = preview_image.generate_first_page_preview(src, root / "out")
            self.assertTrue(result.ok, result.message)
            self.assertLessEqual(result.width, preview_image.MAX_PREVIEW_WIDTH)
            self.assertLessEqual(result.bytes, preview_image.MAX_PREVIEW_BYTES)
            self.assertTrue(result.path.read_bytes().startswith(b"\xff\xd8"))

    def test_unsupported_or_broken_files_fail_cleanly_without_fake_preview(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name, data in (("notes.txt", b"plain text"), ("broken.pdf", b"not pdf"), ("bad.png", b"not png"), ("slides.key", b"binary")):
                src = root / name
                src.write_bytes(data)
                result = preview_image.generate_first_page_preview(src, root / ("out-" + name))
                self.assertFalse(result.ok, name)
                self.assertTrue(result.reason)
                self.assertFalse(result.path and result.path.exists())

    @unittest.skipUnless(os.environ.get("CD_TEST_OFFICE") == "1", "set CD_TEST_OFFICE=1 on Windows with Microsoft Office to test real first-page export")
    def test_office_formats_real_first_page_when_available(self):  # pragma: no cover - optional integration
        samples = os.environ.get("CD_TEST_OFFICE_SAMPLES", "")
        if not samples:
            self.skipTest("CD_TEST_OFFICE_SAMPLES directory not given")
        for path in sorted(Path(samples).glob("*.docx")) + sorted(Path(samples).glob("*.pptx")):
            with self.subTest(file=path.name):
                with tempfile.TemporaryDirectory() as tmp:
                    result = preview_image.generate_first_page_preview(path, tmp)
                    self.assertTrue(result.ok, result.message)
                    self.assertGreater(result.width, 100)


if __name__ == "__main__":
    unittest.main()
