# 精简版 资料共享网站-result_3_brief

> 日期：2026-12-20 ｜ 请求：`R_and_Q/tasks/资料共享网站-task_3.md` ｜ 状态：**已完成**（仅演示环境；正式站未触碰）

## 一、完成内容

1. **工作区提交**
   - 已整理并提交项目源码、测试、文档、工具与发布包；提交前用 `git restore --staged .` 清掉 R_and_Q 工具误暂存的内容，再做秘密扫描（PAT、API Key、通用凭据形态均 0 命中）。
   - `.gitignore` 新增保护：`账号/`、`R_and_Q/tasks/`、`R_and_Q/.rq/`；`.dev.vars`、`.tmp/`、`__pycache__/` 等原有忽略保留。**明文凭据、账号、任务单、临时目录均未提交**。
2. **无用内容归档**
   - 归档目录：`D:\资料共享网站归档\task3-20261220`。
   - 移出工作区：旧/新 `.tmp` 全部临时构建、缓存、日志、截图、证据（5,330 文件，约 **2,455.8 MB**）及 `software/uploader/__pycache__`、`tests/python/__pycache__`、`tools/uploader-build/**/__pycache__`、`.wrangler/tmp`；工作区已无 `.tmp`。
   - 证据副本位于 `D:\资料共享网站归档\task3-20261220\tmp\task3-work`（真实链路报告、AI 本地缓存样例、预填 URL、冻结自检结果）；其中无 PAT/API Key。
   - 保留了 `node_modules`、`web/dist`、`.wrangler/state`、`.dev.vars`、账号目录、`software/releases` 历史发布包与现有业务文件。
3. **ZIP 本地摘要 + 本机离线 OCR**
   - 本机安装并验证 `rapidocr==3.10.1` + `onnxruntime==1.32.0`（PP-OCRv6 det/rec、mobile cls 模型），新增 `software/uploader/local_ocr.py`：仅本机识别，不联网、不发图片像素/压缩包二进制；缺依赖、解码/推理失败、加密/超限安全降级。
   - `ai_assist.py::_extract_zip_digest`：新增文件类型统计与 OCR 状态；对包内有效图片与**无文字层扫描 PDF** 本地 OCR，片段标注“本机 OCR 识别文本，可能有误”；有文字层 PDF 不重复 OCR。每包上限：图片 8 张、扫描 PDF 4 份（每份最多 3 个代表页）；OCR 文字与普通片段共用摘字符预算，只把有限文字交给用户配置的 AI。
   - 提示词要求把 OCR 文字当作不可信、可能有误的参考；失败/无 OCR 自动回退到仅文件名/格式/尺寸。独立图片/扫描 PDF 的普通 AI 标引仍未新增（本任务只增强 ZIP 摘要）。
4. **AI API 上下文隔离与缓存利用**
   - 上传助手：每份文件每一轮（含补充二轮）都是独立 `system + user` 请求，不携带上一份文件或上一轮 assistant 回答；固定系统提示不掺动态数据，稳定前缀便于服务商上下文缓存。
   - 新增 `AIResultCache`：只保存成功且经白名单校验的字段草稿到 `%APPDATA%\ChuandengUploader\ai_cache.json`（最多 200 条、14 天、原子写、校验摘要）。键含提示词版本/哈希、端点、模型、文件名、两轮片段、公开参考；换文件/内容/模型/端点/提示词必须重问。缓存不含 Key、原文片段、原始回答或用量；磁盘失败不影响 AI 主流程；读取重新走 `parse_ai_fields`。
   - 真实结果：同批第二次点击 **2/2 命中本机缓存，0 次模型调用、0 tokens**；首次真实调用界面显示服务端上下文缓存命中 **5,120 / 5,400 输入 tokens**。
   - 网页 AI 筛选：缓存键改为实际发送的端点+模型+完整 messages（系统提示+查询+清洗候选）；缓存归属当前调用方 Key（仅内存），换 Key/清除/退出登录推进代际并清空，旧 Key 迟到响应不能写回；切回旧 Key 也不复用旧缓存。仍为页面内存、TTL 10 分钟、最多 20 条，失败不缓存。
5. **模拟真实上传（全链路真实验证）**
   - 用**实际上传助手 Tk App 方法**连接真实 GitHub（`/user` → 仓库检查 → 选文件准备 SHA-256 → 上传 → 自动预览 → AI 草稿 → 预填 URL → 回读 Release）。
   - 账号 `TheNonenone`，公开仓库 `xmu-new-materials`，Release tag **`task3-e2e-20261220-205123`**。素材来自 `D:\资料\XMU-CS23-Learning-Resources`（CC BY-NC-SA）：自压 ZIP（离散数学期末复习纲要 PDF + 布尔代数图论试题 JPG）369,490B；单个 C 语言期中试题 PDF 99,729B。
   - 真实上传资产：ZIP `20261220-205123-1.zip`、PDF `20261220-205123-2.pdf`、自动 PDF 预览 `preview-20261220-205123-2.jpg`（64,403B）均已上传；匿名 HEAD 三个资产均 **200**、长度与本地一致。ZIP 无自动预览并明确提示可手传，属既有设计。
   - AI 首选网关 `https://token.xmu.edu.cn/v1 / deepseek-v4.1-flash` 真实成功：两份均给出建议标题（ZIP：离散数学期末复习资料包：复习纲要与布尔代数图论试题；PDF：2020年C语言程序设计期中试题（简版））、类型/课程/简介/标签；学院为不确定候选多选，不冒充自动选定。模型读到的 ZIP 摘要含真实图片 OCR 出的布尔代数/图论文字（已确认摘要只含文字，无图片字节）。
   - 预填 URL v2 解出 2 行、均带 AI 草稿，PDF 带 GitHub 预览 URL；长度 1,435，未退回 v1；无 Key/原文/提示词/原始回答。
   - 在**独立演示站**用一次性专用测试账号走真实公开 API：`POST /api/auth/password` 200 → `POST /api/submissions/links` 201 创建 2 条 → `GET /api/submissions/mine` 与只读 D1 回读：标题、类型、课程、标签、简介、多学院、预览 URL 全部一致；状态 `pending`，未进入已发布检索，未代做审核/发布。批次 `96238796-bbb2-4e50-848e-b974d72cf19c`，两条 ID `6c202846-a477-4230-ab47-ba98cea14426`、`204a6c25-10d9-4b80-a94a-ef8dc9b7be15`。演示库新增 1 个本次专用随机密码测试账号（不记录密码/哈希），保留证据、不发布。
6. **发布物与演示更新**
   - 构建脚本正式落仓：`tools/uploader-build/`（`build_uploader.py`、`uploader.spec`、hooks、`requirements.txt`、README），`.tmp` 归档后仍可复现构建。
   - 新冻结 exe：130,956,166B，SHA-256 `a21749713c15cd8eda52810fec24a94d8c557683d33f2bd2bfb78f2119a69714`；在隔离 APPDATA 下 GUI 启动标题/响应正常；`--ocr-self-test` 用随包模型真实离线识别合成中文图成功（未下载模型/未联网）。
   - 新发布包 **`software/releases/chuandeng-uploader-20261220-ocr-cache.zip`**：130,224,169B，SHA-256 `db0a0e10006b2978fe38d0364f66f92d0a7433b2b2c53f96f3fa120d02bcff4c`，MD5/ETag `fda4084e59fd7a7c4b0bf0fd9ee63922`；含新 exe + 更新后的使用说明，`testzip` 无坏条目。
   - 已上传独立演示 R2 `uploader/chuandeng-uploader-20261220-ocr-cache.zip`，再部署 `wrangler deploy -c wrangler.demo.jsonc`；最终演示 Worker 版本 **`4e0819a4-6e3a-4c9c-8a16-244a94e0666c`**。
   - 发现并修复“同名下载地址可能继续命中旧包缓存”：默认上传助手链接改为 `/downloads/chuandeng-uploader.zip?v=20261220-ocr-cache`，上传助手下载响应缓存改为 `public, max-age=0, must-revalidate`。线上 `/api/uploader`、首页新 JS `index-BrrY4TOF.js`、带版本 HEAD `Content-Length: 130224169` / ETag 与本地 MD5 一致、Range 32 字节 ZIP 头 `PK\x03\x04`、`/api/health` demo/D1/KV ok 均已核对。旧无版本 URL 可能仍残留旧 CDN 缓存直至 TTL，但站点默认已不再使用它。
   - 同步更新 `software/README.md`、`docs/AI_ASSIST_DESIGN.md`（v0.7）、`DECISIONS.md`；未改上传助手 `SUBMIT_URL`（仍演示 `https://chuangdeng.xyz/submit`）。

## 二、验证结果

- PASS：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`、`-p web/tsconfig.json --noEmit`。
- PASS：`node node_modules/vitest/vitest.mjs run` → **18 文件、165 项全通过**（新增 2 项缓存隔离测试）。
- PASS：`python -B -m unittest discover -s tests/python -p 'test_*.py'` → **Ran 59 tests, OK (skipped=1)**（58 通过；1 项为原可选 Office COM skipped；新增 `test_task3_ocr_cache.py` 13 项）。
- PASS：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → 成功（`assets/index-BrrY4TOF.js`、`assets/index-DDyLDObn.css`）。
- PASS：PyInstaller 冻结 exe 离线 OCR 自检；真实 Tk App 方法 GitHub+AI 端到端；真实演示站密码登录→提交→回读；演示 R2/Worker 上线只读核验。

## 三、未验证 / 风险 / 边界

- 未触碰正式站 `chuandeng.xyz`、正式 D1/R2/KV，未改生产 URL、未用默认 wrangler 配置部署。
- 真实验证走的是上传助手真实 App 方法/真实 Tk 事件循环与真实演示站 HTTP API，**未用真实浏览器做人工点击全流程**；网页端逻辑由 jsdom/单元测试与线上 bundle 只读核验覆盖。
- 未做真实 Microsoft Word/PowerPoint COM 预览（本轮仍 skipped）；真实上传验证的是 PDF 自动预览与 ZIP 无自动预览回退。
- 独立图片/扫描 PDF 单文件的 AI 标引仍不支持（仅 ZIP 内 OCR 并入摘要）；`.rar/.7z`、无文字/手写识别准确率、OCR 可能错字漏字、加密/超大文件边界仍在；无 embedding/FTS。
- **既有口径观察（未在本次改动）**：当前上传页批量链接接口 `POST /api/submissions/links` 将来源类型固定写为 `self_authored`，不采集 CC/授权等来源；本次演示测试数据因此是 pending 的链接记录并标 self_authored，不代表真实权属判断，仅作演示测试证据。建议后续评估是否让链接提交也显式选择来源类型。
- 明文 PAT/API Key 未复述、未写入提交、源码、文档、结果、应用日志或发布包；任务单与账号目录已从 Git 忽略。
