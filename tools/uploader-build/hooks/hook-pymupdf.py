# Runtime-only PyMuPDF binaries for first-page PDF rendering and scanned-PDF OCR rendering.
# Override upstream hook that packaged ~100MB layout AI models and C++ headers.
from PyInstaller.utils.hooks import collect_dynamic_libs

binaries = collect_dynamic_libs("pymupdf")
datas = []
hiddenimports = []
