# Handoff：task_1–task_4 完成后的最新现场

> **最新交接（2026-12-21）：** 演示库已授权重置；task_5、task_6 与 AI 筛选自动启用修复均已完成并部署演示。请优先读 [HANDOFF_2026-12-21_AFTER_TASK6.md](HANDOFF_2026-12-21_AFTER_TASK6.md) 与 [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.11**；本文 task_1–task_4 完整基线与下方各补记只作历史。

> 交接时间：2026-12-20（Asia/Shanghai）
> **Status：in-progress**（项目继续在独立演示环境迭代）
> **Done when：** 下一线程仅凭当前文件即可重建状态并接手后续需求；截至本交接，task_1、task_2、task_3、task_4 均已完成，无未完成的当前用户请求。
> 最新权威索引：[AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.9**；旧的 [HANDOFF_2026-12-20_TASK_FOLLOWUP.md](HANDOFF_2026-12-20_TASK_FOLLOWUP.md)（task_1_2 后）与 [HANDOFF_2026-12-20.md](HANDOFF_2026-12-20.md) 只作历史。若冲突，以当前文件、git 与本文为准。
>
> **2026-12-20 晚补记（演示库重置，已授权并完成）：** 演示 D1 `chuwang-demo-db` 已先全量备份并验证可恢复，再删除重建为**新 ID `882e5cdd-e2ec-4ccf-a557-110d93bc0426`**（旧 ID `2aa02945-1ebf-42b7-911f-04c7a336a9ef` 已删除）。演示 Worker 仅用 `wrangler.demo.jsonc` 重部署为 **`01c259df-ebf3-4c09-a8c4-b8c9c2cfa4a8`**。新库仅含全部 16 个迁移 + `fixtures/dev-seed.json` 种子（8 用户 / 5 课程 / 6 条已发布资料 / 2 题 / 1 授权），旧 task_3 残留 pending、随机密码测试账号及额外测试数据已随旧库清除。KV/R2 与正式站未动。证据见 [资料共享网站-result_1_6.md](../R_and_Q/results/资料共享网站-result_1_6.md)；下文 §1、§2.2、§5 中关于旧 Worker 版本、旧演示库与残留测试数据的记载为重置前历史。
>
> **2026-12-20 task_5 后续（已完成并部署演示）：** 修复缓存导致的旧内容残留、上传页学院多选与 AI 候选预填 bug、预览图点击放大、上传页文案精简与紧凑排版。权威变更与验证见 [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.10** 及 [资料共享网站-精简版 资料共享网站-result_5_brief.md](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_5_brief.md)。当时演示 Worker 版本 **`7b2e7b72-67e6-41c2-8d7f-e34cc83b750f`**，前端入口 `assets/index-N2fJPYQ1.js`、样式 `assets/index-CGnNSJxh.css`、SW `chuandeng-v8`；上传助手包/默认链接未变。本文其余 task_1–task_4 核验数据为当时基线。
>
> **2026-12-21 task_6 后续（已完成并部署演示）：** AI 筛选随请求附带受控校园简称（如计网→计算机网络）修复漏选；搜索页移除学院下拉筛选；上传页简介框加宽至 872px。权威变更见 [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.11** 与 [资料共享网站-精简版 资料共享网站-result_6_brief.md](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_6_brief.md)。演示 Worker 版本 **`71053e43-983d-4433-bb48-5fe30b412e0b`**，前端 `assets/index-BgscWIp4.js` / `assets/index-CCuyKgXt.css`；演示 D1 当前为外部导入后的 34 条已发布资料（本轮未改数据）。上文 task_5 Worker/资源版本为当时记录。

>
> **2026-12-21 凌晨补充（AI 筛选自动启用修复）：** 用户在已填 Key/启用路径上未看到 AI 区域：旧 UI 需点击“仅在本次会话使用”才提交内存草稿，直接点搜索不会启用。现改为搜索/回车自动保存并启用，按钮改“保存并启用”，草稿有提示。当前演示 Worker **`5a6256fb-ef36-4081-acb0-a80e76e239fa`**，前端 `assets/index-OAJtWYPz.js` / `assets/index-CCuyKgXt.css`；验证见 `R_and_Q/results/资料共享网站-result_1_7.md`。上文 task_6 Worker `71053e43…` 为当时记录。

## 1. 现场（Verified）

- Workspace：`D:\资料共享网站`；Branch：`main`。
- Handoff 开始时代码基线 **HEAD `a607277`**（`UI: task_4 精简状态与文案并移除结果预览块`），工作区 **clean（0 条状态项）**。最近三个提交：`70ad18f` task_3 → `9276f77` 护眼 UI+统一设置 → `a607277` task_4。新增交接文档/结果后会有一个仅含交接资料的提交，见 `git log`。
- Demo：<https://chuangdeng.xyz>（注意比生产多一个 `g`）。独立 Worker **`chuangdeng-demo`**、D1 `chuwang-demo-db`、KV `d703d4c767804ca3bf35d7624b986d2a`、R2 `chuangdeng-demo-downloads`；配置 `wrangler.demo.jsonc`。当前演示 Worker 版本 **`920482b8-28b8-47a4-b2bc-1fb23f8b059b`**。
- **正式站 `https://chuandeng.xyz`、正式 D1/R2/KV 从未由本线程部署/迁移/写入。** 未获明确授权不得部署正式站、写正式数据或把上传助手 `SUBMIT_URL` 从演示 `https://chuangdeng.xyz/submit` 改回生产 URL。
- 当前工作区无 `.tmp`、无上传助手/workerd 残留进程；临时产物已归档到 `D:\资料共享网站归档\`（`task3-20261220`、`task4-ui-20261220`、`task5-task4-20261220`）。
- **敏感文件严禁提交/回显**：`R_and_Q/tasks/` 中 task_1 含明文 AI Key、task_3 含明文 GitHub PAT；`账号/`、`.dev.vars`、`R_and_Q/.rq/`、`.tmp/` 均为本机敏感/临时内容。`.gitignore` 已保护 `账号/`、`R_and_Q/tasks/`、`R_and_Q/.rq/`；此前 secret scan（PAT、API Key、通用凭据形态）对可提交文件 0 命中。不要把任何真实 Key/PAT 写入源码、文档、日志、结果、发布包或聊天回复。

## 2. 已完成，勿重做

### 2.1 早前 P0/P1 与 task_1 / task_2（历史细节见旧 handoff、`DECISIONS.md`、results）
- 受控校园别名、简介原词检索；上传助手规则+AI 元数据/自动标签/第一页预览；默认仓库 `xmu-new-materials`（旧默认 `xmu-materials` 自动迁移）；学院多选“可能学院”（`migrations/0016_multi_college.sql` 已应用演示 D1）。
- 真实 API 已核验：上传助手首选 `https://token.xmu.edu.cn/v1` / `deepseek-v4.1-flash`，官方备选 `https://api.deepseek.com` / `deepseek-flash`；上传助手显式关闭思考、JSON 输出。网页 AI 仍固定官方备选 BYOK（首选网关无 CORS，不做 Worker 代理、不内置 Key）。
- 榜单前后端整体下线（`/rank`、`/api/rankings` 404，数据表/历史迁移保留）；旧 AI 扩展词移除；搜索为“确定性候选+AI 白名单筛选”：已发布+硬筛选取候选池最多 400、送审≤60、标题+简介清洗截断≤180 字、只接受服务端 ref、最多 20 条；原词/别名不受影响；失败降级。候选上限可能漏召回，无 embedding/FTS。

### 2.2 task_3：离线 OCR、AI 缓存隔离、提交/归档、真实链路
- **ZIP 本地摘要增强**：新增 `software/uploader/local_ocr.py`，本机安装并随包分发 RapidOCR 3.10.1 + ONNX Runtime（PP-OCRv6 det/rec、mobile cls），不联网下载模型。`ai_assist.py::_extract_zip_digest` 对包内有限图片与**无文字层扫描 PDF** 做本机离线 OCR，只把有限识别文字并入摘要；有文字层 PDF 不重复 OCR；每包最多 8 张图片、4 份扫描 PDF×最多 3 代表页，共用摘要字符预算，标注“可能有误”；绝不发送图片像素/压缩包二进制；缺 OCR/坏文件/加密回退元数据。独立的图片/扫描 PDF/音视频/旧版 Office AI 标引仍不支持；`.rar/.7z` 不支持摘要/拆分。PNG 现可 OCR（但无通用图像视觉）；手写/低质扫描准确率不保证。
- **上传助手 AI 上下文/缓存**：每份每轮（含补充二轮）独立 `system+user`，不带上一份文件或上一轮 assistant；固定系统提示便于服务商前缀缓存。`AIResultCache` 存 `%APPDATA%\ChuandengUploader\ai_cache.json`：只存成功且白名单校验的字段草稿，最多 200 条/14 天/原子写/校验摘要；键含提示词版本/哈希、端点、模型、文件名、两轮片段、公开参考；不含 Key、原文、原始回答、用量；磁盘失败不影响主流程。真实 task_3 验证：第二次点击 **2/2 本机缓存命中、0 次调用/0 tokens**；首次真实调用界面显示服务端上下文缓存命中 **5,120/5,400 输入 tokens**。`AIUsage` 解析服务商缓存命中字段。
- **网页 AI 筛选缓存**：`web/src/lib/ai-search.ts` 内存 TTL10min/最多20 条；键含实际端点/模型/完整 messages；按调用方 Key 隔离并引入代际号，换 Key/清除/退出清缓存，旧 Key 迟到响应不能写回。`tests/ai-search.test.ts` 增补隔离用例。
- **真实端到端证据（task_3 当轮）**：用实际上传助手 Tk App 方法对真实 GitHub 账号 `TheNonenone` 公开仓库 `xmu-new-materials` 上传 Release tag **`task3-e2e-20261220-205123`**：自压公开课程资料 ZIP 369,490B、单个 PDF 99,729B、自动 PDF 预览 JPEG 64,403B；匿名 HEAD 三者均 200。首选网关真实 AI 生成两份草稿，ZIP 摘要包含真实图片 OCR 出的布尔代数/图论文字；预填 v2 长度 1435；再在独立演示站用一次性专用测试账号真实密码登录并 `POST /api/submissions/links` 201 创建 2 条 pending，`mine` 与只读 D1 回读字段一致，未进公开检索。**演示 D1 残留**：该次批 `96238796-bbb2-4e50-848e-b974d72cf19c`，两条 pending ID `6c202846-a477-4230-ab47-ba98cea14426`、`204a6c25-10d9-4b80-a94a-ef8dc9b7be15`，及一个 `t-task3-*@chuandeng.test` 随机密码测试账号（密码/哈希未落结果）。GitHub 该验证 Release 也保留。不要把它们当生产数据；如要清理先确认。
- 真实测试发现既有口径：`POST /api/submissions/links` 将 `source_type` 固定写为 `self_authored`，不采集 CC/授权来源；task_3 测试记录因此标记为 self_authored（仅测试数据）。**未修改**，后续可评估让链接提交显式选择来源。
- 历史真实 API/模型证据在 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_3_brief.md`（R_and_Q 自动加项目前缀）与 `.tmp` 归档证据。旧 task_3 真实 GitHub/API 凭据不得复用外传。

### 2.3 2026-12-20 UI v0.8（提交 `9276f77`）
- `software/uploader/chuandeng_uploader.py`：clam 主题 + 低饱和「晨雾绿」护眼色板（灰绿底、暖白卡片、墨绿强调、浅绿状态/选中/进度条）；品牌头部、状态药丸、上传卡片、本次上传内容卡片、浅绿状态条；统一按钮/输入/复选/表格/滚动条/设置弹窗主题；保留 DPI 缩放与窗口拉伸。
- 右上角唯一 **「⚙ 设置」** 集中全部配置：Notebook 三页 **GitHub 与仓库**（令牌/显示/连接/清除本机令牌、仓库名/创建检查仓库）、**AI 助手**（启用/API 地址/模型/快速填入/API Key/清除 Key）、**上传参数**（版本名/GitHub 标题/文件名规则）。底部「保存设置」统一保存；取消/Esc 不保存；未验证新令牌禁保存；连接/仓库请求进行中禁关闭。旧 `_open_ai_settings`/`_open_advanced` 只是跳转兼容入口；旧独立设置弹窗实现已删。AI Key 仍 DPAPI；清除本机令牌需确认且不动历史/GitHub 文件。
- 文档 `software/README.md`、`docs/help/3-上传助手.md`、`docs/AI_ASSIST_DESIGN.md` v0.8、`DECISIONS.md` 更新；`tests/python/test_uploader_ui.py` 新增真实 Tk 控件回归。

### 2.4 task_4（提交 `a607277`，设计文档 v0.9）
- **状态去用户名**：GitHub 连接（启动已保存登录/真实验证成功/令牌切回已连接）统一 `● GitHub 已连接`；仓库就绪（检查/创建成功、上传后自动就绪）统一 `● <仓库名> 已准备`（如 `● xmu-new-materials 已准备`）。不再在主窗/设置状态显示 `@用户名`、owner 或仓库 URL；内部仍存 login/owner 供 GitHub API，认证/配置/历史不变。成功状态栏也缩短。
- **删除截图指定整块 UI**：移除上传卡片「上传成功后，下载链接会出现在这里」提示、只读链接框、右侧大「复制下载链接」按钮；清理 `result_var/result_title_var/result_entry/result_title_label/copy_button`、`_reset_result_area/_copy_current_links/_restore_copy_button/_update_current_copy_button/_copy_reset_id/_last_url` 及相关引用。链接仍在「本次上传内容」表格完整显示；选中一行用工具栏「复制链接」或双击复制；历史窗口保留多选「复制全部/复制选中」。上传成功/部分成功/失败/网络错误/AI 草稿路径已去除对已删控件引用；成功弹窗精简为“已上传 N 个文件”+预览结果，状态栏 `已上传 N 个文件 · 预览图 X/N`。
- **文案精简**：主窗副标题缩为「GitHub 上传助手」；删「文件直接上传到你的 GitHub 仓库，不经过传灯服务器」「账号与仓库可在设置中更改」「双击复制单条；全部历史可在右侧查看」等说明；ZIP 选项改「拆分 ZIP 内的 PDF（默认整包上传）」；AI 按钮改「AI 填写资料」；提交按钮改「打开上传页并预填」；空状态「未选择文件」。设置弹窗去顶部说明、GitHub/AI/上传参数大段解释与底部提示，只留必要短提示；历史窗口说明/按钮精简；AI 弹窗/状态也精简但保留用量/缓存命中/失败原因。隐私与缓存实现未改。
- 文档/README/决策更新；UI 回归扩为 7 项含上传成功回调路径。

## 3. 关键文件地图

- 权威设计/状态：`docs/AI_ASSIST_DESIGN.md` v0.9（含 v0.7/v0.8/v0.9 增补、演示发布记录）；最新交接本文；旧 handoff 仅历史；`DECISIONS.md` 2026-12 条目。
- 上传助手：
  - `software/uploader/chuandeng_uploader.py`（约 3575 行；主题 `configure_fonts_and_styles`/`PALETTE`、主窗 `_build_ui/_build_header/_build_status_strip/_build_upload_frame/_build_history_frame/_build_status_bar`、统一 `_open_settings`、状态 `_set_account_badge/_set_repo_badge`、验证/仓库/上传/AI/历史逻辑；`--ocr-self-test` 入口）。
  - `software/uploader/ai_assist.py`（规则/提示词/白名单/OCR摘要/本机缓存/API客户端）；`local_ocr.py`；`archive_expand.py`（仅手动拆 PDF）；`preview_image.py`（首屏预览）。
  - `software/README.md` 会打进发布 zip 作「使用说明.md」；`docs/help/3-上传助手.md` 为站内帮助。
  - `tools/uploader-build/`：`build_uploader.py`、`uploader.spec`、`hooks/`、`requirements.txt`、`README.md`。从仓库根运行 `python tools/uploader-build/build_uploader.py --zip software/releases/<name>.zip`；默认写 `.tmp/uploader-build-task3` 与 `.tmp/uploader-dist-task3`（gitignored，可再归档）。spec 已收集 RapidOCR 模型、排除未用 matplotlib/pandas/torch 等并剔除 OpenCV 视频 FFmpeg DLL；旧 `.tmp` 不保留构建能力依赖。
- 网页/后端：`shared/ai-metadata.ts`、`shared/ai-screening.ts`、`shared/search-assist.ts`、`shared/colleges.ts`；`web/src/lib/ai-search.ts`、`web/src/lib/uploader-prefill.ts`、`web/src/pages/Search.tsx`、`Upload.tsx`、`CollegeMultiPicker.tsx`、`MetadataEditor.tsx`；`src/api/materials.ts`、`metadata.ts`、`submissions.ts`、`links.ts`、`uploader.ts`、`downloads.ts`、`src/index.ts` 等。
  - 下载版本指针三处一致：`src/downloads.ts::UPLOADER_ARCHIVE_KEY` = `uploader/chuandeng-uploader-20261220-clean-ui.zip`；`src/api/uploader.ts::DEFAULT_UPLOADER_URL` 与 `web/src/pages/Upload.tsx` fallback 均为 `/downloads/chuandeng-uploader.zip?v=20261220-clean-ui`。`serveDownload` 对上传助手响应 `cache-control: public, max-age=0, must-revalidate`，防同名路径旧缓存。
- 测试：`tests/frontend.test.tsx`、`tests/ai-search.test.ts`、`tests/ai-screening.test.ts`、`tests/search-assist.test.ts`、`tests/uploader-prefill.test.ts`、`tests/metadata.test.ts`、`tests/colleges.test.ts`、`tests/downloads.test.ts` 等 18 文件；`tests/python/test_ai_assist.py`、`test_archive_expand.py`、`test_preview_image.py`、`test_task3_ocr_cache.py`、`test_uploader_ui.py`（7 项）。`scripts/e2e.mjs` 完整套件最新未整套重跑。
- 结果库实际文件名（R_and_Q 自动加了项目前缀，以目录为准）：`R_and_Q/results/资料共享网站-result_1_4.md`（护眼 UI/统一设置）、`资料共享网站-精简版 资料共享网站-result_3_brief.md`、`资料共享网站-精简版 资料共享网站-result_4_brief.md`、`资料共享网站-result_1_5.md`（本次 handoff）；截图在 `R_and_Q/results/assets/uploader-ui-20261220/` 与 `...-task4/`。更早结果见目录。
- 发布包（`software/releases/`，全部保留，不覆盖旧包）：当前 `chuandeng-uploader-20261220-clean-ui.zip`；另有 `...-eye-care-settings.zip`、`...-ocr-cache.zip`、`...-ai-archive-digest.zip`、`...-ai-split-search.zip`、`...-ai-multicollege.zip`、`...-20261217-ai-preview.zip`。大包不要放进 `web/public`（Workers 静态限制）。

## 4. 验证证据（最近 task_4 最终状态）

- PASS：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`；`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`。
- PASS：`node node_modules/vitest/vitest.mjs run` → **18 文件、165 项全通过**。
- PASS：`$env:PYTHONDONTWRITEBYTECODE='1'; python -B -m unittest discover -s tests/python -p 'test_*.py'` → **Ran 66 tests, OK (skipped=1)**（65 通过；1 项为可选 Microsoft Office COM 预览 skipped）。`test_uploader_ui.py` 7 项均通过。
- PASS：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → 成功，入口 `dist/assets/index-BSYeW1Jz.js`、CSS `dist/assets/index-DDyLDObn.css`。
- PASS：task_4 用隔离 APPDATA + 示意数据的真实 Tk 预览核对：空主窗结果块已删/文字精简；有内容示意显示 `● GitHub 已连接`、`● xmu-new-materials 已准备`、无用户名；设置三页精简布局正常。截图见 task_4 结果/assets。
- PASS：PyInstaller clean-ui 构建 exe **130,961,890B**，SHA-256 `fb239ed2bf07b2072a1608addcb8e09d4a365c1ceed2d23e41d7e664a547ccbc`，MD5 `a049ca44356b2cf2a759d517003ed3c0`；冻结 exe 启动标题/Responding 正常并优雅关闭无残留；离线 OCR 自检仍成功。
- PASS：当前发布 zip `software/releases/chuandeng-uploader-20261220-clean-ui.zip` **130,229,753B**，SHA-256 `57620a513fe565696f7e73563d11d9e9c3fa5201ea7d44841b6b124f64fc2d7e`，MD5/ETag `1e55859a000267a35aee2316a436d662`；zip 条目 `传灯上传助手.exe` 130,961,890B + `使用说明.md` 18,030B，`testzip` 无坏条目，使用说明含新状态/新按钮且不含旧大复制按钮文案。
- PASS：新包已上传演示 R2 key `uploader/chuandeng-uploader-20261220-clean-ui.zip`，随后 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` → 演示 Worker 版本 `920482b8-28b8-47a4-b2bc-1fb23f8b059b`。
- PASS（交接时只读线上复核）：`/api/health` 200 ok、environment=demo、D1/KV ok；`/api/uploader` 返回 `?v=20261220-clean-ui`；带版本 HEAD 200、`Content-Length: 130229753`、`ETag: "1e55859a000267a35aee2316a436d662"`、`Cache-Control: public, max-age=0, must-revalidate`；部署时 Range 32 字节 `PK\x03\x04`；首页 `assets/index-BSYeW1Jz.js` 含新版本链接。旧无版本 URL 可能仍命中旧 CDN 对象直至 TTL，但站点默认已用版本化 URL。
- 旧 task_3 真实链路证据（未在 task_4 重跑）：见 §2.2；真实 AI 调用与前序 API 核验为历史已验证，非本轮新跑。

## 5. 未验证 / 风险 / 待决定

- **正式发布未做**：当前成果只在独立演示站。正式站从未由本线程部署/写入，正式环境迁移/凭据/URL 状态未核对；发布需用户另行明确授权，先备份/迁移确认、切回生产 SUBMIT_URL、重打包签名、部署并验证。**不要自动发布正式站。**
- **真实浏览器完整操作仍未验**：task_3 用真实 Tk App 方法/事件循环 + 真实 GitHub API + 真实首选 AI + 真实演示 HTTP API；task_4 用假 API 的真实 Tk 回调 + 真实 Tk 截图。没有用真实浏览器完成登录→上传→AI草稿→提交；没有在真实浏览器点击验证最新版下载/UI。真实 GitHub 上传/AI 调用未在 task_4 重跑；新增 UI 回归为 mock API。
- 真实 Office COM 预览仍 skipped（测试中可选）；未签名 exe 首次运行 SmartScreen 提示未知发布者仍存在；uploader exe 约 131MB（R2 上传可能很慢，task_4 上传耗时较长）。
- **演示测试数据**：task_3 留下的 `task3-e2e-20261220-205123` GitHub Release、演示 2 条 pending 链接提交及 `t-task3-*` 随机密码账号仍在；旧的 `t-*` 演示测试账号也有历史残留。未清理，不影响种子数据，但后续迁移生产必须过滤；不要误当真实资料/正式账号。
- OCR 能力边界：仅 ZIP 内图片和无文字层 PDF 代表页本机 OCR；手写/模糊识别不保证；独立图片/扫描 PDF/音视频/旧版 Office 仍不自动送 AI。无 embedding/FTS/向量语义召回/题目索引；AI 搜索只是有限候选白名单筛选（池≤400/送审≤60/命中≤20）可能漏召回；AI 元数据/OCR 可能出错，草稿需人确认。
- 网页 AI 只能用官方 DeepSeek BYOK（首选网关 CORS 不可用是既有现实）；Key 只在页面内存；无服务端代理/内置 Key。上传助手首选网关失败需手动切备选，无自动故障转移。
- 既有 `POST /api/submissions/links` `source_type` 固定 `self_authored` 口径未改（见 §2.2）；如要做来源合规建模需单独立项。
- 工具环境：`pnpm` 不在 PATH；用 `node node_modules/...` 直接执行。Wrangler 用 `node node_modules/wrangler/bin/wrangler.js`，默认生产 `wrangler.jsonc` 切勿 deploy；演示只用 `-c wrangler.demo.jsonc`。Python 3.14.7，OCR 依赖已安装（见 `tools/uploader-build/requirements.txt`）。`wrangler r2 object put --remote` 上传约130MB可能耗时数分钟到十几分钟，先后台等待完成再 deploy，避免下载路由指向不存在对象。
- `.tmp` 已在 task_4 后归档，当前工作区没有它；下一次构建会重新生成 `.tmp`，可继续按需归档到 `D:\资料共享网站归档`。历史归档不是受控源码，关键证据已进 results/docs。
- 未提交/未回退任何敏感账号/任务单；不要运行 `git reset --hard` 或清理忽略目录。续作时若 R_and_Q 自动重命名新 result（加项目前缀），以 `Get-ChildItem R_and_Q/results` 为准并正常提交即可。

## 6. 推荐下一步

1. 新线程先读本文与 `docs/AI_ASSIST_DESIGN.md`（v0.9），确认 `git status`、`git log -3` 与演示健康；**截至交接没有待办，先向用户确认新需求，不重做 task_1–task_4。**
2. 若用户要质量收尾：先征得授权再做真实浏览器下载/界面/登录提交流程或正式发布前验收；正式站部署/切 URL/生产数据写入需单独明确授权。
3. 若用户继续迭代：优先保持现有 v0.9 状态/精简 UI 约束与安全边界，新增文案测试与构建包，演示发布走 `wrangler.demo.jsonc` + 版本化上传助手 URL，并更新 `docs/AI_ASSIST_DESIGN.md`、结果与交接记录。

## 7. 粘贴给下一线程的提示词

```text
Workspace: D:\资料共享网站
Branch: main
Dirty worktree: no（交接时代码基线 HEAD a607277；随后可能有一个仅含 handoff docs/result_1_5 的提交）
Status: in-progress
Done when: 接手当前状态并处理用户的新需求；截至交接 task_1、task_2、task_3、task_4 均已完成，无未完成请求。
Current date: 2026-12-20

先读 docs/HANDOFF_2026-12-20_AFTER_TASK4.md 和 docs/AI_ASSIST_DESIGN.md（v0.9），以当前文件/git 为准，不依赖聊天历史。

已完成勿重做：
- 受控别名/多学院（0016演示已应用）/默认仓库 xmu-new-materials；榜单已删；搜索=候选+AI白名单筛选（网页固定官方DeepSeek BYOK）；ZIP默认整包上传一条资料。
- task_3：ZIP内图片/扫描PDF本机离线OCR（RapidOCR+ONNX随包，绝不发像素/二进制）；上传助手AI本机草稿缓存（已验证0调用命中；服务端缓存命中展示）；网页AI缓存按Key/端点隔离防迟到污染；真实GitHub上传+首选网关AI+演示站真实提交验证，证据在 results/归档。
- v0.8：上传助手简约护眼晨雾绿主题；右上角唯一「⚙ 设置」三页集中GitHub/仓库、AI助手、上传参数全部配置并统一保存。
- task_4：状态改「● GitHub 已连接」「● <仓库名> 已准备」不显示用户名；删除「上传成功后…」提示+只读链接框+大复制按钮整块UI；主窗/设置/历史窗/提示文案精简。当前发布包 clean-ui，演示Worker 920482b8-28b8-47a4-b2bc-1fb23f8b059b，默认下载 ?v=20261220-clean-ui。
- 当前演示 https://chuangdeng.xyz（独立Worker/D1/KV/R2，配置 wrangler.demo.jsonc）；正式站 chuandeng.xyz 从未由本线程部署，未获授权不得部署/写正式数据/改回生产SUBMIT_URL。SUBMIT_URL 仍演示站。

最近验证（task_4最终，均PASS）：
- node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit 与 -p web/tsconfig.json --noEmit
- node node_modules/vitest/vitest.mjs run（18文件165项）
- python -B -m unittest discover -s tests/python -p 'test_*.py'（66运行/65通过/1可选Office skipped；test_uploader_ui.py 7项）
- node node_modules/vite/bin/vite.js build --config web/vite.config.ts（index-BSYeW1Jz.js）
- clean-ui zip 130229753B SHA-256 57620a51…fc2d7e MD5/ETag 1e55859a000267a35aee2316a436d662；冻结exe启动/OCR自检PASS；演示 /api/health、/api/uploader、版本化HEAD/Range核对PASS。

未验证/边界：正式站发布未做；真实浏览器完整流程未验；task_4未重跑真实GitHub上传/AI（仅假API的真实Tk回调）；Office COM可选skipped；无embedding/FTS，OCR仅ZIP内有限图片/扫描PDF；演示D1有task_3真实测试留下的2条pending+随机密码测试账号、GitHub有测试Release，不要误当正式数据；/api/submissions/links仍固定source_type=self_authored未改。敏感任务文件（明文PAT/AI Key）、账号/.dev.vars/.rq 永不提交/回显；pnpm不在PATH用node直跑；.tmp已归档到D:\资料共享网站归档\task5-task4-20261220，可重建。

没有待办时先向用户确认新需求，不重做已完成功能；不要再问已完成事项，不伪造验证或擅自正式发布。
```
