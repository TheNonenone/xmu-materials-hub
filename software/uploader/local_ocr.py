#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""上传助手的本机离线 OCR 适配层（可选依赖 RapidOCR + ONNX Runtime）。

职责边界：
- 只在本机把图片/扫描版 PDF 页识别为文字，不联网、不上传图片像素；
- 依赖缺失/模型损坏/文件损坏时返回安全错误，由调用方回退到仅文件名/尺寸；
- 不保存任何图片或识别文本；只把有限文字交回 ai_assist 的摘要预算统一截断。
"""

from __future__ import annotations

import importlib.util
import io
import logging
import threading
import unicodedata
from dataclasses import dataclass

OCR_ENGINE_ID = "rapidocr"
OCR_ENGINE_LABEL = "RapidOCR · ONNX Runtime（本机离线）"
OCR_MAX_IMAGE_SIDE = 2200
OCR_MIN_CONFIDENCE = 0.30

_ENGINE = None
_ENGINE_LOCK = threading.Lock()


@dataclass(frozen=True)
class OcrResult:
    """一次本机 OCR 的结果；text 是唯一会进入 AI 摘要的内容。"""

    ok: bool = False
    text: str = ""
    lines: tuple[str, ...] = ()
    error: str = ""
    image_format: str = ""
    width: int = 0
    height: int = 0


def availability() -> tuple[bool, str]:
    """只探测依赖是否安装，不加载模型、不下载任何文件。"""
    try:
        installed = all(
            importlib.util.find_spec(name) is not None
            for name in ("rapidocr", "onnxruntime", "PIL", "numpy")
        )
    except (ImportError, ValueError):
        installed = False
    if installed:
        return True, OCR_ENGINE_LABEL
    return False, "本机未安装 OCR 组件（仅使用图片文件名/格式/尺寸）"


def _get_engine():
    """懒加载并复用线程安全的单例模型；初始化失败不缓存半成品。"""
    global _ENGINE
    if _ENGINE is not None:
        return _ENGINE
    with _ENGINE_LOCK:
        if _ENGINE is not None:
            return _ENGINE
        try:
            logging.getLogger("RapidOCR").setLevel(logging.ERROR)
            from rapidocr import RapidOCR  # type: ignore

            # 只影响 RapidOCR 自己的日志级别；识别失败仍由返回值表达，不静默吞掉业务错误。
            _ENGINE = RapidOCR(params={"Global.log_level": "error"})
        except Exception as exc:  # pragma: no cover - 依赖缺失/模型损坏的真实环境
            raise RuntimeError("OCR_ENGINE_UNAVAILABLE") from exc
        return _ENGINE


def _clean_line(value: object) -> str:
    text = unicodedata.normalize("NFKC", str(value or ""))
    text = "".join(ch for ch in text if ch in "\t\n" or ord(ch) >= 32)
    return " ".join(text.replace("\t", " ").split()).strip()


def _normalize_lines(txts, scores) -> tuple[str, ...]:
    lines: list[str] = []
    last = ""
    for index, raw in enumerate(txts or ()):
        try:
            score = float(scores[index]) if scores is not None and index < len(scores) else 1.0
        except (TypeError, ValueError, IndexError):
            score = 1.0
        if score < OCR_MIN_CONFIDENCE:
            continue
        line = _clean_line(raw)
        if not line or line == last:
            continue
        lines.append(line)
        last = line
    return tuple(lines)


def _load_for_ocr(data: bytes, max_side: int = OCR_MAX_IMAGE_SIDE):
    """在本地解码首帧、转 RGB，并限制超大图片的最长边以控制内存/耗时。"""
    from PIL import Image, ImageOps  # type: ignore

    with Image.open(io.BytesIO(data)) as img:
        fmt = str(img.format or "")
        width, height = int(img.size[0]), int(img.size[1])
        if width <= 0 or height <= 0 or width * height > 80_000_000:
            raise ValueError("IMAGE_TOO_LARGE")
        img.seek(0)  # 动图只识别第一帧
        img.load()
        try:
            img = ImageOps.exif_transpose(img)
        except Exception:
            pass
        # 透明背景铺白，避免透明 PNG 的黑底影响识别。
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, "white")
            background.paste(rgba, mask=rgba.getchannel("A"))
            rgb = background
        else:
            rgb = img.convert("RGB")
        longest = max(rgb.size)
        if longest > max_side > 0:
            scale = max_side / float(longest)
            rgb = rgb.resize((max(1, int(rgb.size[0] * scale)), max(1, int(rgb.size[1] * scale))), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        rgb.save(buf, format="PNG")
        return fmt, width, height, buf.getvalue()


def recognize_image_bytes(data: bytes, *, max_side: int = OCR_MAX_IMAGE_SIDE) -> OcrResult:
    """识别单张图片（首帧）为纯文本；任何依赖/解码/推理失败都返回 ok=False，不抛出。"""
    if not isinstance(data, (bytes, bytearray)) or not data:
        return OcrResult(ok=False, error="EMPTY_IMAGE")
    try:
        fmt, width, height, processed = _load_for_ocr(bytes(data), max_side=max_side)
    except Exception:
        return OcrResult(ok=False, error="IMAGE_DECODE_FAILED")
    try:
        engine = _get_engine()
        output = engine(processed)
        lines = _normalize_lines(getattr(output, "txts", None), getattr(output, "scores", None))
    except Exception:
        return OcrResult(ok=False, error="OCR_FAILED", image_format=fmt, width=width, height=height)
    return OcrResult(
        ok=True,
        text="\n".join(lines),
        lines=lines,
        image_format=fmt,
        width=width,
        height=height,
    )


def _page_indexes(total: int, max_pages: int) -> list[int]:
    if total <= 0 or max_pages <= 0:
        return []
    if total <= max_pages:
        return list(range(total))
    if max_pages == 1:
        return [0]
    return sorted({round(i * (total - 1) / (max_pages - 1)) for i in range(max_pages)})


def recognize_pdf_bytes(data: bytes, *, max_pages: int = 3, dpi: int = 120) -> OcrResult:
    """对扫描版 PDF 的少量代表页在本机渲染并 OCR；有文字层的 PDF 不应调用本函数。"""
    if not isinstance(data, (bytes, bytearray)) or not data:
        return OcrResult(ok=False, error="EMPTY_PDF")
    try:
        import pymupdf  # type: ignore
    except Exception:
        return OcrResult(ok=False, error="OCR_UNAVAILABLE")
    try:
        doc = pymupdf.open(stream=bytes(data), filetype="pdf")
    except Exception:
        return OcrResult(ok=False, error="PDF_DECODE_FAILED")
    try:
        if getattr(doc, "needs_pass", False):
            return OcrResult(ok=False, error="ENCRYPTED")
        lines: list[str] = []
        for index in _page_indexes(len(doc), max(0, int(max_pages))):
            try:
                page = doc.load_page(index)
                pix = page.get_pixmap(dpi=max(72, min(200, int(dpi))), alpha=False, colorspace=pymupdf.csRGB)
                png = pix.tobytes("png")
            except Exception:
                continue
            result = recognize_image_bytes(png, max_side=2400)
            if not result.ok:
                continue
            lines.extend(result.lines)
        # 不同页之间可能有重复页眉/页脚，保留页序但去掉相邻完全重复行。
        cleaned: list[str] = []
        for line in lines:
            if not cleaned or cleaned[-1] != line:
                cleaned.append(line)
        return OcrResult(ok=True, text="\n".join(cleaned), lines=tuple(cleaned))
    finally:
        try:
            doc.close()
        except Exception:
            pass


__all__ = [
    "OCR_ENGINE_ID",
    "OCR_ENGINE_LABEL",
    "OCR_MAX_IMAGE_SIDE",
    "OCR_MIN_CONFIDENCE",
    "OcrResult",
    "availability",
    "recognize_image_bytes",
    "recognize_pdf_bytes",
]
