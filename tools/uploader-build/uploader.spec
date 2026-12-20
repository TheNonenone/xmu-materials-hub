# -*- mode: python ; coding: utf-8 -*-
"""Reproducible PyInstaller spec for the Windows uploader.

Usage (from repository root):
    python tools/uploader-build/build_uploader.py

The spec lives in the repository so temporary build directories under .tmp can
be archived without losing the hook/model configuration.
"""
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files

SPEC_DIR = Path(SPECPATH).resolve()
ROOT = SPEC_DIR.parents[1]
UPLOADER = ROOT / "software" / "uploader"
HOOKS = SPEC_DIR / "hooks"

# RapidOCR ships its ONNX models inside the package; include them explicitly so
# the frozen exe can run OCR fully offline.
RAPIDOCR_DATA = collect_data_files("rapidocr", includes=["**/*.onnx", "**/*.yaml", "**/*.yml"])

a = Analysis(
    [str(UPLOADER / "chuandeng_uploader.py")],
    pathex=[str(UPLOADER)],
    binaries=[],
    datas=RAPIDOCR_DATA,
    hiddenimports=[
        "local_ocr",
        "rapidocr",
        "onnxruntime",
        "cv2",
        "numpy",
        "pyclipper",
        "shapely",
        "omegaconf",
        "colorlog",
        "yaml",
    ],
    hookspath=[str(HOOKS)],
    hooksconfig={},
    runtime_hooks=[],
    # Keep the onefile uploader lean; OCR needs numpy/onnxruntime/yaml so those
    # are intentionally NOT excluded (unlike the pre-OCR build).
    excludes=[
        "cryptography", "Crypto", "psutil", "setuptools", "wheel", "jaraco",
        "pkg_resources", "scipy", "networkx", "pymupdf4llm", "pymupdf_layout",
        "tabulate", "tzdata",
        # RapidOCR/PyMuPDF optional analytics/visualization deps: never imported by
        # the uploader's OCR path; excluding them keeps the onefile exe much smaller.
        "matplotlib", "pandas", "pandas.plotting", "sklearn", "torch", "torchvision",
        "torchaudio", "onnx", "openvino", "paddle", "paddleocr", "tensorflow",
        "IPython", "jupyter", "notebook", "nbconvert", "pytest", "fontTools",
    ],
    noarchive=False,
    optimize=0,
)
# OpenCV's FFmpeg video I/O backend is only for reading video files; the uploader
# uses cv2 solely for still-image OCR preprocessing. Drop the 39MB DLL.
a.binaries = [entry for entry in a.binaries if "opencv_videoio_ffmpeg" not in str(entry[0]).lower()]
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="传灯上传助手",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
