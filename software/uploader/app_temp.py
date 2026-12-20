#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""上传助手自建临时目录：优先放在 D 盘，D 盘不可用时自动回退到系统临时目录。

只管理助手自己创建的 ZIP 拆分副本与预览临时文件；不修改系统 TEMP/TMP，
也不影响 PyInstaller 启动时由引导程序解包的运行时目录（那是另一个 `_MEI...` 目录）。
"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

DEFAULT_APP_TEMP_ROOT = Path("D:/ChuandengUploader/temp")
TEMP_ROOT_ENV = "CHUANDENG_TEMP_DIR"


def _usable_directory(path: Path) -> Path | None:
    try:
        path.mkdir(parents=True, exist_ok=True)
        if not path.is_dir():
            return None
        # mkdtemp 会真实创建目录，能确认目录可写；用完立即删除，不留下探测文件。
        probe = Path(tempfile.mkdtemp(prefix=".cd-write-probe-", dir=str(path)))
        probe.rmdir()
        return path.resolve()
    except OSError:
        return None


def app_temp_root(
    *,
    preferred: str | Path | None = None,
    fallback: str | Path | None = None,
) -> Path:
    """返回可写的助手临时根目录：环境覆盖 > preferred > D 盘默认 > fallback > 系统临时目录。"""
    override = str(os.environ.get(TEMP_ROOT_ENV) or "").strip()
    preferred_dir = Path(preferred) if preferred is not None else DEFAULT_APP_TEMP_ROOT
    fallback_dir = Path(fallback) if fallback is not None else Path(tempfile.gettempdir())
    candidates: list[Path] = []
    for candidate in ([Path(override)] if override else []) + [preferred_dir, fallback_dir]:
        if candidate not in candidates:
            candidates.append(candidate)
    for candidate in candidates:
        usable = _usable_directory(candidate)
        if usable is not None:
            return usable
    return Path(tempfile.gettempdir())


__all__ = ["DEFAULT_APP_TEMP_ROOT", "TEMP_ROOT_ENV", "app_temp_root"]
