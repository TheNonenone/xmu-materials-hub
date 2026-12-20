#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the onefile Windows uploader and optionally package the release zip.

Examples:
    python tools/uploader-build/build_uploader.py
    python tools/uploader-build/build_uploader.py --zip software/releases/chuandeng-uploader-ocr-cache.zip

All build intermediates go under .tmp/ (gitignored) or the given work/dist dirs;
the reproducible spec/hooks/dependency list live in this directory.
"""
from __future__ import annotations

import argparse
import hashlib
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = ROOT / "tools" / "uploader-build" / "uploader.spec"
EXE_NAME = "传灯上传助手.exe"


def build(work: Path, dist: Path, clean: bool = True) -> Path:
    work.mkdir(parents=True, exist_ok=True)
    dist.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable, "-m", "PyInstaller", "--noconfirm",
        "--workpath", str(work), "--distpath", str(dist),
    ]
    if clean:
        cmd.append("--clean")
    cmd.append(str(SPEC))
    print("[build] " + " ".join(cmd))
    subprocess.run(cmd, cwd=str(ROOT), check=True)
    exe = dist / EXE_NAME
    if not exe.is_file():
        raise SystemExit(f"build output missing: {exe}")
    return exe


def package_zip(exe: Path, zip_path: Path) -> Path:
    readme = ROOT / "software" / "README.md"
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.write(exe, arcname=EXE_NAME)
        zf.write(readme, arcname="使用说明.md")
    return zip_path


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description="Build 传灯上传助手 (Windows onefile exe)")
    parser.add_argument("--work-dir", default=str(ROOT / ".tmp" / "uploader-build-task3"))
    parser.add_argument("--dist-dir", default=str(ROOT / ".tmp" / "uploader-dist-task3"))
    parser.add_argument("--zip", dest="zip_path", default="", help="optional release zip output path")
    parser.add_argument("--no-clean", action="store_true", help="reuse PyInstaller work dir")
    args = parser.parse_args()
    exe = build(Path(args.work_dir), Path(args.dist_dir), clean=not args.no_clean)
    print(f"[ok] exe={exe} size={exe.stat().st_size} sha256={sha256(exe)}")
    if args.zip_path:
        zip_path = Path(args.zip_path)
        if not zip_path.is_absolute():
            zip_path = ROOT / zip_path
        package_zip(exe, zip_path)
        print(f"[ok] zip={zip_path} size={zip_path.stat().st_size} sha256={sha256(zip_path)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
