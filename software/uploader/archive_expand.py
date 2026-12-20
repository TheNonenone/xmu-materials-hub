#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""上传助手：把 ZIP 内的 PDF 安全地拆成独立上传项（只在本机处理）。

设计目标：
- 用户选择的是包含多份 PDF 的 ZIP 时，不再只上传一个无法预览/无法被搜索到的压缩包；
  每个 PDF 复制到助手自己的临时目录，走原有的单文件流程（独立预览、独立 AI 草稿、独立 Release 资产）。
- 不信任压缩包里的路径/大小：绝不按成员原路径解压；使用随机临时目录 + 自己生成的 ASCII 文件名，
  并限制 PDF 数量、单文件与总解压大小、可疑压缩比，拒绝加密/损坏压缩包。不满足条件时回退为原样上传压缩包。
- 只拆分 PDF；包内其它文件不处理。若还有其它有效文件，保留原压缩包本身作为一条“合集原包”资料；
  若全是 PDF（或仅有系统垃圾文件），则只上传拆出的 PDF，避免重复。
"""
from __future__ import annotations

import hashlib
import shutil
import tempfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

MAX_ARCHIVE_PDFS = 100
MAX_ARCHIVE_ENTRY_BYTES = 512 * 1024 * 1024
MAX_ARCHIVE_TOTAL_BYTES = 1024 * 1024 * 1024
RATIO_CHECK_MIN_BYTES = 8 * 1024 * 1024
MAX_COMPRESSION_RATIO = 200
_COPY_CHUNK = 256 * 1024
_IGNORED_BASENAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}


@dataclass(frozen=True)
class ArchivePdf:
    path: Path
    display_name: str
    original_name: str
    size: int


@dataclass
class ArchiveExpansion:
    members: list[ArchivePdf] = field(default_factory=list)
    temp_dir: Path | None = None
    # True 表示调用方仍应把原压缩包作为一个普通文件加入（无 PDF / 回退 / 还含其它有效文件）。
    keep_original: bool = True
    note: str = ""


def _fallback(note: str) -> ArchiveExpansion:
    return ArchiveExpansion(members=[], temp_dir=None, keep_original=True, note=note)


def _normalized_parts(info: zipfile.ZipInfo) -> list[str] | None:
    if info.is_dir():
        return None
    name = info.filename.replace("\\", "/")
    parts = [p for p in PurePosixPath(name).parts if p not in ("", "/", ".", "..")]
    if not parts:
        return None
    if "__MACOSX" in parts:
        return None
    base = parts[-1]
    if base.startswith(".") or base in _IGNORED_BASENAMES:
        return None
    return parts


def _unique_display(base: str, used: set[str]) -> str:
    candidate = base
    n = 2
    stem, suffix = Path(base).stem, Path(base).suffix
    while candidate in used:
        candidate = f"{stem}（{n}）{suffix}"
        n += 1
    used.add(candidate)
    return candidate


def expand_pdf_archive(
    archive_path: Path | str,
    *,
    max_pdfs: int = MAX_ARCHIVE_PDFS,
    max_entry_bytes: int = MAX_ARCHIVE_ENTRY_BYTES,
    max_total_bytes: int = MAX_ARCHIVE_TOTAL_BYTES,
    temp_parent: str | Path | None = None,
) -> ArchiveExpansion:
    """检查 ZIP 并在安全时把 PDF 复制到独立临时目录。

    返回的 `temp_dir` 由调用方负责在适当时机清理；回退/失败时不留下临时目录。
    """
    path = Path(archive_path)
    if path.suffix.lower() != ".zip":
        return _fallback("")
    try:
        zf = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile, RuntimeError, ValueError):
        return _fallback("压缩包无法打开或已损坏，将按原始压缩包上传。")

    with zf:
        try:
            infos = zf.infolist()
        except Exception:  # noqa: BLE001
            return _fallback("压缩包目录无法读取，将按原始压缩包上传。")

        pdfs: list[tuple[zipfile.ZipInfo, str]] = []
        other_count = 0
        for info in infos:
            parts = _normalized_parts(info)
            if parts is None:
                continue
            if parts[-1].lower().endswith(".pdf"):
                pdfs.append((info, parts[-1]))
            else:
                other_count += 1

        if not pdfs:
            return _fallback("压缩包内没有 PDF，将按普通压缩包原样上传；AI 和自动预览仍不支持这种压缩包。")
        if len(pdfs) > max_pdfs:
            return _fallback(f"压缩包内 PDF 超过 {max_pdfs} 个，未自动拆分，将按原始压缩包上传。")
        if any(info.flag_bits & 0x1 for info, _ in pdfs):
            return _fallback("压缩包内有加密的 PDF，未自动拆分，将按原始压缩包上传。")

        total_declared = 0
        for info, _ in pdfs:
            size = int(info.file_size)
            comp = int(info.compress_size)
            if size <= 0 or size > max_entry_bytes:
                return _fallback("压缩包内有空的或过大的 PDF，未自动拆分，将按原始压缩包上传。")
            if size >= RATIO_CHECK_MIN_BYTES and (comp <= 0 or size / comp > MAX_COMPRESSION_RATIO):
                return _fallback("压缩包内 PDF 的压缩比例异常，未自动拆分，将按原始压缩包上传。")
            total_declared += size
            if total_declared > max_total_bytes:
                return _fallback("压缩包内 PDF 解压后总大小过大，未自动拆分，将按原始压缩包上传。")

        temp_dir: Path | None = None
        try:
            temp_dir = Path(tempfile.mkdtemp(prefix="chuandeng-archive-", dir=temp_parent))
            root = temp_dir.resolve()
            members: list[ArchivePdf] = []
            used_display: set[str] = set()
            for index, (info, base) in enumerate(pdfs, start=1):
                digest = hashlib.sha1(info.filename.encode("utf-8", "replace")).hexdigest()[:10]
                target = (temp_dir / f"{index:03d}-{digest}.pdf").resolve()
                if target.parent != root:
                    raise ValueError("target escaped temp dir")
                written = 0
                with zf.open(info, "r") as src, target.open("wb") as dst:
                    while True:
                        chunk = src.read(_COPY_CHUNK)
                        if not chunk:
                            break
                        written += len(chunk)
                        if written > int(info.file_size) or written > max_entry_bytes:
                            raise ValueError("member exceeded declared size")
                        dst.write(chunk)
                if written != int(info.file_size):
                    raise ValueError("member size mismatch")
                members.append(
                    ArchivePdf(
                        path=target,
                        display_name=_unique_display(base, used_display),
                        original_name=info.filename,
                        size=written,
                    )
                )
        except (OSError, zipfile.BadZipFile, RuntimeError, ValueError, NotImplementedError):
            if temp_dir is not None:
                shutil.rmtree(temp_dir, ignore_errors=True)
            return _fallback("压缩包校验或解压失败，未自动拆分，将按原始压缩包上传。")

        keep_original = other_count > 0
        if keep_original:
            note = f"已从压缩包拆出 {len(members)} 个 PDF 作为独立资料；包内另有 {other_count} 个其它文件，原压缩包也保留。"
        else:
            note = f"已从压缩包拆出 {len(members)} 个 PDF，将作为独立资料分别上传。"
        return ArchiveExpansion(members=members, temp_dir=temp_dir, keep_original=keep_original, note=note)


__all__ = [
    "ArchiveExpansion",
    "ArchivePdf",
    "MAX_ARCHIVE_ENTRY_BYTES",
    "MAX_ARCHIVE_PDFS",
    "MAX_ARCHIVE_TOTAL_BYTES",
    "expand_pdf_archive",
]
