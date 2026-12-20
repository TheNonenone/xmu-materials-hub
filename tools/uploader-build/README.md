# 传灯上传助手构建说明（含离线 OCR）

此目录是上传助手冻结包的可复现构建入口；临时目录 `.tmp/` 可以整目录归档而不丢失构建能力。

## 依赖

```powershell
python -m pip install -r tools/uploader-build/requirements.txt
```

- 运行环境：Windows + Python 3.14（本项目验证版本），Tkinter 随 Python 提供。
- OCR：`rapidocr==3.10.1`（ONNX Runtime 后端；PP-OCRv6 det/rec + mobile cls 模型随 wheel 分发），`onnxruntime==1.32.0`；不需要安装 Tesseract，也不在首次识别时联网下载模型。
- PDF 第一页预览/扫描页 OCR 渲染：PyMuPDF；PDF 文字层读取：pypdf。

## 重新构建 exe 与发布 zip

```powershell
python tools/uploader-build/build_uploader.py `
  --zip software/releases/chuandeng-uploader-YYYYMMDD-ocr-cache.zip
```

默认中间产物位于 `.tmp/uploader-build-task3/`、`.tmp/uploader-dist-task3/`（gitignored）。
`uploader.spec` 收集 RapidOCR 的模型/配置，排除 matplotlib/pandas/torch 等未使用的可选依赖，并剔除 OpenCV 的视频 FFmpeg 后端（OCR 只用静图）。

## 冻结包离线 OCR 自检

```powershell
".\.tmp\uploader-dist-task3\传灯上传助手.exe" --ocr-self-test .\path\image.png .\selftest.json
```

窗口版 exe 不打印 stdout；结果写到传入的 JSON 文件（仅本机诊断；正常双击仍启动 GUI）。

## 发布到独立演示环境（不得对生产执行）

1. 先上传 R2：`node node_modules/wrangler/bin/wrangler.js r2 object put "chuangdeng-demo-downloads/uploader/<zip名>" --file "software/releases/<zip名>" --content-type application/zip --remote`。
2. 更新 `src/downloads.ts` 的 `UPLOADER_ARCHIVE_KEY`，重新 `vite build`。
3. R2 上传完成后再 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc`，并核对线上下载 HEAD 大小/ETag 与本地一致。

正式站 URL、R2、D1、KV 与上传助手 `SUBMIT_URL` 的切换需单独明确授权。
