# Bundle RapidOCR's bundled PP-OCR ONNX models and YAML configs for offline use.
# No models are downloaded at build time or on first OCR use.
from PyInstaller.utils.hooks import collect_data_files

datas = collect_data_files("rapidocr", includes=["**/*.onnx", "**/*.yaml", "**/*.yml"])
hiddenimports = ["rapidocr", "onnxruntime", "cv2", "pyclipper", "shapely", "omegaconf", "colorlog"]
binaries = []
