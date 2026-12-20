#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从本地资料的第一页/第一张幻灯片生成小尺寸 JPEG 预览图。

只读本地文件，不联网。PDF 用 PyMuPDF 渲染；PNG/JPEG/WebP 等图片取第一帧；
DOCX/PPTX 等 Office 文档在装有 Microsoft Office 的 Windows 上通过其导出接口
取得真正的第一页/第一张幻灯片；缺少对应组件时明确返回不支持，绝不伪造预览。
"""

from __future__ import annotations

import io
import os
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path


MAX_PREVIEW_BYTES = 600 * 1024
MAX_PREVIEW_WIDTH = 640
PREVIEW_EXT = ".jpg"


@dataclass
class PreviewResult:
    ok: bool = False
    path: Path | None = None
    reason: str = ""
    message: str = ""
    bytes: int = 0
    width: int = 0
    height: int = 0


def _fail(reason: str, message: str) -> PreviewResult:
    return PreviewResult(ok=False, reason=reason, message=message)


def _save_jpeg(image, out_path: Path) -> PreviewResult:
    """把 Pillow 图像缩到小卡片够用的尺寸并压成 ≤600KB 的 JPEG。"""
    try:
        from PIL import Image
    except ImportError:
        return _fail("IMAGE_RENDERER_MISSING", "缺少本地图片处理组件，无法生成预览图")
    rgb = image.convert("RGB")
    # 逐级缩小/降质量，优先保住可读性，同时满足站点已有预览文件大小约定。
    for max_width in (MAX_PREVIEW_WIDTH, 560, 480, 400, 320):
        copy = rgb.copy()
        copy.thumbnail((max_width, 10_000), Image.Resampling.LANCZOS)
        for quality in (82, 74, 66, 58, 50):
            buf = io.BytesIO()
            copy.save(buf, format="JPEG", quality=quality, optimize=True, progressive=True)
            data = buf.getvalue()
            if len(data) <= MAX_PREVIEW_BYTES:
                out_path.write_bytes(data)
                return PreviewResult(True, out_path, bytes=len(data), width=copy.width, height=copy.height)
    return _fail("PREVIEW_TOO_LARGE", "第一页预览图超过 600KB，未自动上传，可手动上传小图")


def _render_pdf_first_page(source: Path, out_path: Path) -> PreviewResult:
    try:
        import pymupdf  # PyMuPDF；作为随包可选渲染组件
    except ImportError:
        return _fail("PDF_RENDERER_MISSING", "当前安装缺少 PDF 预览渲染组件，请手传预览图")
    try:
        from PIL import Image
    except ImportError:
        return _fail("IMAGE_RENDERER_MISSING", "缺少本地图片处理组件，无法生成预览图")
    try:
        with pymupdf.open(str(source)) as doc:
            if getattr(doc, "needs_pass", False):
                return _fail("ENCRYPTED", "加密 PDF 无法自动生成预览图，请手传")
            if doc.page_count < 1:
                return _fail("EMPTY_DOCUMENT", "PDF 没有页面，无法生成预览图")
            page = doc.load_page(0)
            rect = page.rect
            if rect.width <= 0 or rect.height <= 0:
                return _fail("RENDER_FAILED", "PDF 第一页尺寸异常")
            scale = min(1.6, MAX_PREVIEW_WIDTH / float(rect.width))
            scale = max(0.25, scale)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            png = pix.tobytes("png")
        with Image.open(io.BytesIO(png)) as img:
            img.load()
            return _save_jpeg(img, out_path)
    except Exception:
        return _fail("RENDER_FAILED", "PDF 第一页渲染失败（可能损坏或格式特殊），请手传预览图")


_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff"}


def _render_image_first_frame(source: Path, out_path: Path) -> PreviewResult:
    try:
        from PIL import Image
    except ImportError:
        return _fail("IMAGE_RENDERER_MISSING", "缺少本地图片处理组件，无法生成预览图")
    try:
        with Image.open(source) as img:
            img.seek(0)
            return _save_jpeg(img, out_path)
    except Exception:
        return _fail("RENDER_FAILED", "图片无法解码，无法生成预览图")


_WORD_EXTS = {".docx", ".doc", ".rtf"}
_POWERPOINT_EXTS = {".pptx", ".ppt", ".pptm"}

_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _run_powershell(script: str, env_extra: dict[str, str], timeout: float) -> bool:
    env = dict(os.environ)
    env.update(env_extra)
    try:
        done = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=timeout,
            creationflags=_NO_WINDOW,
            check=False,
        )
        return done.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


_WORD_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$word = $null
$doc = $null
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $doc = $word.Documents.Open($env:CD_PREVIEW_SRC, $false, $true, $false)
    $doc.ExportAsFixedFormat($env:CD_PREVIEW_OUT, 17)
    $doc.Close(0)
    $doc = $null
    $word.Quit()
    $word = $null
    exit 0
} catch {
    try { if ($doc -ne $null) { $doc.Close(0) } } catch {}
    try { if ($word -ne $null) { $word.Quit() } } catch {}
    exit 1
}
"""

_PPT_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$ppt = $null
$pres = $null
try {
    $ppt = New-Object -ComObject PowerPoint.Application
    $pres = $ppt.Presentations.Open($env:CD_PREVIEW_SRC, -1, 0, 0)
    $slide = $pres.Slides.Item(1)
    $slide.Export($env:CD_PREVIEW_OUT, 'PNG', 960, 720)
    $pres.Close()
    $pres = $null
    $ppt.Quit()
    $ppt = $null
    exit 0
} catch {
    try { if ($pres -ne $null) { $pres.Close() } } catch {}
    try { if ($ppt -ne $null) { $ppt.Quit() } } catch {}
    exit 1
}
"""


def _render_office_first_page(source: Path, out_path: Path, ext: str) -> PreviewResult:
    if os.name != "nt":
        return _fail("OFFICE_UNAVAILABLE", f"当前系统不能渲染 {ext} 的第一页，请手传预览图")
    with tempfile.TemporaryDirectory(prefix="cd-office-preview-") as tmp:
        tmp_dir = Path(tmp)
        if ext in _WORD_EXTS:
            pdf_path = tmp_dir / "word-first.pdf"
            ok = _run_powershell(
                _WORD_SCRIPT,
                {"CD_PREVIEW_SRC": str(source.resolve()), "CD_PREVIEW_OUT": str(pdf_path.resolve())},
                timeout=70,
            )
            if not ok or not pdf_path.is_file() or pdf_path.stat().st_size == 0:
                return _fail("OFFICE_UNAVAILABLE", "未能调用本机 Word 渲染第一页，可安装/打开 Word 重试或手传预览图")
            # 用 PDF 渲染器仅取转换后的第一页。
            return _render_pdf_first_page(pdf_path, out_path)
        if ext in _POWERPOINT_EXTS:
            png_path = tmp_dir / "ppt-first.png"
            ok = _run_powershell(
                _PPT_SCRIPT,
                {"CD_PREVIEW_SRC": str(source.resolve()), "CD_PREVIEW_OUT": str(png_path.resolve())},
                timeout=70,
            )
            if not ok or not png_path.is_file() or png_path.stat().st_size == 0:
                return _fail("OFFICE_UNAVAILABLE", "未能调用本机 PowerPoint 渲染第一张幻灯片，可安装/打开 PowerPoint 重试或手传预览图")
            return _render_image_first_frame(png_path, out_path)
    return _fail("UNSUPPORTED_FORMAT", "该 Office 格式暂不支持自动生成预览图，请手传")


def generate_first_page_preview(source: Path | str, out_dir: Path | str) -> PreviewResult:
    """生成本地 JPEG；成功时 result.path 指向 out_dir/first-page.jpg。"""
    src = Path(source)
    directory = Path(out_dir)
    try:
        directory.mkdir(parents=True, exist_ok=True)
    except OSError:
        return _fail("WRITE_ERROR", "无法创建预览图临时目录")
    out_path = directory / ("first-page" + PREVIEW_EXT)
    ext = src.suffix.lower()
    try:
        if ext == ".pdf":
            result = _render_pdf_first_page(src, out_path)
        elif ext in _IMAGE_EXTS:
            result = _render_image_first_frame(src, out_path)
        elif ext in _WORD_EXTS or ext in _POWERPOINT_EXTS:
            result = _render_office_first_page(src, out_path, ext)
        else:
            result = _fail("UNSUPPORTED_FORMAT", f"{ext or '该'} 格式暂不支持自动生成第一页预览图，可手动上传")
    except Exception:
        result = _fail("RENDER_FAILED", "预览图生成失败，可手动上传预览图")
    if not result.ok and out_path.exists():
        try:
            out_path.unlink()
        except OSError:
            pass
    return result


__all__ = ["MAX_PREVIEW_BYTES", "PREVIEW_EXT", "PreviewResult", "generate_first_page_preview"]
