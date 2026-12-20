# Handoff：AI 助手 / 压缩包 / 检索改造后的当前状态

> **历史快照（已被取代，不再作为当前状态）**：最新请看 [HANDOFF_2026-12-20_AFTER_TASK4.md](HANDOFF_2026-12-20_AFTER_TASK4.md) 与 [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) v0.9。本文只记录 task_1_2 结束时状态；task_3（OCR/AI缓存/真实链路/归档）与 task_4（护眼 UI/统一设置/状态与文案精简）已完成，详见最新交接、results 与 DECISIONS。
>
> 交接时间：2026-12-20（Asia/Shanghai）
> **Status：in-progress**（项目继续在演示环境迭代）
> **Done when：** 下一线程仅凭当前文件即可重建状态并接手后续需求；截至本交接，`task_1.md`、`task_2.md` 与用户追加的压缩包整包改造均已完成，无未完成的当前用户请求。
> 最新权威索引：[AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) v0.6；本文是压缩后的交接。旧 [HANDOFF_2026-12-20.md](HANDOFF_2026-12-20.md) 是早期快照，只作历史，若冲突以当前文件和本文为准。

## 1. 现场（Verified）

- Workspace：`D:\资料共享网站`；Branch：`main`；HEAD：`e619c87`。
- **Dirty worktree：yes（交接开始核对 84 条；新增本文与交接结果后 85 条，含大量本会话之前就存在的改动和未跟踪目录）。** 禁止 `git reset`、批量格式化、回退无关文件；不要改动 `账号/`、`.dev.vars`、`R_and_Q/.rq` 等敏感/无关内容。
- 演示站：<https://chuangdeng.xyz>。独立 Worker `chuangdeng-demo`、D1 `chuwang-demo-db`、KV `d703d4c767804ca3bf35d7624b986d2a`、R2 `chuangdeng-demo-downloads`；配置 `wrangler.demo.jsonc`。
- **正式站：<https://chuandeng.xyz> 从未由本线程部署/迁移/写入。** 当前上传助手 `SUBMIT_URL` 仍为演示 `https://chuangdeng.xyz/submit`。未经用户明确授权，禁止生产部署、正式 D1/R2/KV 写入或改回生产 URL。
- 交接时只读复核：演示 `/api/health` 200、`ok:true`、D1/KV `ok`、`environment=demo`；无残留 `workerd`/`传灯上传助手` 进程。
- `R_and_Q/tasks/资料共享网站-task_1.md` 含用户提供的**明文 API Key**：只可从文件内存读取用于验证，绝不复述、不写入源码/文档/日志/结果/发布包。本文件与结果均不含 Key。

## 2. 已完成，勿重做

### 2.1 前序 P0/P1a/P1b 与 task_1（详见 result_1_1）
- P0 受控校园别名（高数/线代/概统/大物等）与简介原词检索；P1a 上传助手规则+AI 元数据/自动标签/第一页预览；旧 AI 生成扩展词已由后续 AI 智能筛选替换。
- 真实 API 已验证：首选 `https://token.xmu.edu.cn/v1` / `deepseek-v4.1-flash`（本机上传助手默认；本机 DPAPI Key 匹配首选、可用）；备选官方 `https://api.deepseek.com` / `deepseek-flash` 也可用。两端兼容 JSON 输出与 `thinking: disabled`；不关闭思考时短预算会被 reasoning 占满。网页 AI 仍固定官方（首选网关无 CORS，`OPTIONS` 无 ACAO/401），不添加 Worker 代理、不内置 Key。
- 默认仓库已改为 `xmu-new-materials`，旧默认 `xmu-materials` 自动迁移，自定义仓库名和旧历史链接不改。
- 学院多值“可能学院”：AI 不确定最多 6 个候选，可多选/取消/全选候选/手动添加；`migrations/0016_multi_college.sql` 已在演示 D1 应用并 6/6 回填；`college` 为首个兼容字段，`colleges` 为完整 JSON 数组；API/前端/筛选按集合。
- task_1 的 1/2/6/7/8 已在 result_1_1 中答复；用户后来要求实际实现 2/6/7，已由 task_2 / task_1_2 覆盖，无需再按旧答复重做。

### 2.2 task_2（详见精简版 result_2_brief）
- **榜单整体下线**：删除后端 `rankings.ts`、`/api/rankings`；前端 `Rank.tsx`、`/rank`、导航“榜单”、相关类型/样式/测试断言。旧 `/rank` 404、演示 `/api/rankings` 404。下载/点赞数据表与历史迁移 `0003_profiles_links_rankings.sql` 保留，不删表。帮助/文档已更新，历史设计文档保留并加注。
- **网页搜索改为“确定性候选检索 + AI 白名单筛选”**：
  - `/api/materials/related` 只做人工受控别名补充，忽略旧 `ai_terms`，无 AI 扩展词代码/UI。
  - 新 `POST /api/materials/ai-candidates`（需登录）：只取已发布且符合当前硬筛选的资料；最多扫描 400 条池，池 ≤60 全部送 AI，超过按原查询/别名相关度+较新资料补足 60。候选画像只含短编号 `c1…`、标题、类型、课程、学院、标签、清洗截断简介；不含原文/下载链接/提交者身份。
  - `shared/ai-screening.ts`：简介清洗（NFKC/去零宽控制/Markdown HTML/URL/邮箱手机号等）并按句读截 ≤180 字；提示词声明候选为不可信数据；严格 JSON `{"matches":[{"ref":"c1","reason":"..."}]}`；只接受候选白名单 ref、去重、最多 20 条、理由 ≤80 字；合法空匹配合法。
  - `web/src/lib/ai-search.ts`：`screenSearchCandidates`，浏览器 BYOK 直连官方 DeepSeek，`thinking: disabled`、JSON、`max_tokens≤1400`、25s 超时、缓存键含查询+候选画像、TTL10min/20 条；Key 仅页面内存。
  - Search 页“AI 智能筛选”：原词与受控别名先显示且不受影响；仅显示 AI 白名单命中并附判断依据/候选数；失败降级。真实官方模型小样本实测 200 且只返回应命中的两份线代资料（c3 速成提纲、c4 历年试卷）。
- **ZIP 可选拆分**：`software/uploader/archive_expand.py` 本地安全拆 PDF、防路径穿越、上限/回退/临时清理；**自 task_1_2 起仅作为手动勾选选项，不再是默认行为**，不要恢复为自动默认。

### 2.3 task_1_2 最新改造（详见 result_1_2）
- **压缩包默认整包上传**：`.zip` 无论含 PDF/PNG/MD/TXT 或混合，默认只作为一条原始压缩包资料上传，不拆、不单独上传内部文件。主界面新增复选框「可选：把 ZIP 内的 PDF 拆成独立资料（默认整包上传，由 AI 读包内摘要）」，`split_archive_var` 默认 False；勾选才走 `archive_expand`。`.rar/.7z` 仍不支持摘要/自动拆分，单文件手填。整包无自动第一页预览，可手传小图。
- **AI 读 ZIP 本地摘要**：`software/uploader/ai_assist.py::_extract_zip_digest`（`extract_document` 支持 `.zip`）：
  - 只在本机生成摘要，**不把压缩包二进制/原图字节发 AI**。目录清单最多列 120 条（忽略 `__MACOSX`/隐藏/`.DS_Store`/`Thumbs.db`，不递归嵌套包）；有限文字片段来自 `.md/.markdown/.txt/.rst/.csv/.tsv`、有文字层 `.pdf`、`.docx/.pptx`（单文本读≤96KB字节、文档≤48MB/条、图片≤24MB/条；最多 12 个文件片段、每条≤1800字、总预算首轮1.2万/补充2.4万字符）。
  - PNG/JPG/WebP/BMP/GIF/TIFF：**本地 Pillow 只读格式和像素尺寸，不做 OCR、不发像素**（当前环境无 pytesseract/tesseract/easyocr/rapidocr）；摘要明确写未做 OCR。敏感文件名/截图勿用 AI。
  - 空/坏 ZIP 不支持不调用模型；加密条目不读取；摘要与文件名是不可信数据，沿用防注入系统提示。
- **AI 建议标题**：Python 提示词新增可选 `title`（2～60字、硬上限80、不含 `< > { }`、不编造）；`parse_ai_fields` 合法则 `{"status":"suggested","value":...}`，缺失/非法/超长忽略，不算错、不进 `unresolved`，旧草稿兼容。`shared/ai-metadata.ts` 的 `AssistFieldKey` 加 `title` 并白名单校验；上传页有合法 AI 标题时优先预填并标「AI 建议标题，需你确认；可直接修改」，手动改标题移除该 AI 标记；仍需勾选确认草稿才提交；历史重开经 assist 同样带出。
- **真实 AI 整包验证**：本机首选网关+DPAPI Key 对合成 ZIP（两份高数 Markdown+空白 PNG）真实 `analyze_file` 一次成功：建议标题「高等数学期末复习资料包（公式速记与复习提纲）」、类型 collection、课程高等数学、学院 6 个不确定候选、简介/标签合理；发给模型的只有目录/文字片段/图片名称尺寸，无图片字节或 Key。

## 3. 关键文件地图

- 状态/设计：`docs/AI_ASSIST_DESIGN.md`（v0.6 最新）；`docs/HANDOFF_2026-12-20_TASK_FOLLOWUP.md`（本文）；旧 `docs/HANDOFF_2026-12-20.md` 仅历史；`DECISIONS.md` 2026-12 条目。
- 结果库（`R_and_Q/results/`）：`资料共享网站-result_1.md`（最初交接）、`资料共享网站-result_1_1.md`（API核验/学院多选/仓库）、`资料共享网站-result_1_2.md`（整包摘要/AI标题）、`资料共享网站-精简版 资料共享网站-result_2_brief.md`（榜单下线+AI筛选）。R_and_Q 会把不以项目名开头的新 result 自动加 `资料共享网站-` 前缀（已验证），命名以目录实际为准。
- 上传助手：`software/uploader/chuandeng_uploader.py`（配置迁移、AI 预设、可选拆分复选框、历史/预填）、`ai_assist.py`（ZIP摘要、title、多学院候选、真实 API 客户端）、`archive_expand.py`（手动拆分）、`preview_image.py`、`software/README.md`（打进 zip 作使用说明）。
- 网页/后端：`shared/ai-metadata.ts`、`shared/ai-screening.ts`、`shared/search-assist.ts`、`shared/colleges.ts`；`web/src/lib/ai-search.ts`、`web/src/pages/Search.tsx`、`Upload.tsx`、`CollegeMultiPicker.tsx`、`MetadataEditor.tsx`、`EditSubmission.tsx`；`src/api/materials.ts`、`src/api/metadata.ts`、`src/api/submissions.ts`、`src/api/links.ts`、`src/api/submission-edit.ts`、`src/api/review.ts`、`src/api/admin.ts`、`src/db/college-sql.ts`、`src/db/map.ts`、`src/db/submissions.ts`、`src/db/related-search.ts`；`src/index.ts`、`src/downloads.ts`。
- 测试：`tests/frontend.test.tsx`、`tests/ai-search.test.ts`、`tests/ai-screening.test.ts`、`tests/search-assist.test.ts`、`tests/uploader-prefill.test.ts`、`tests/metadata.test.ts`、`tests/colleges.test.ts`、`tests/python/test_ai_assist.py`、`tests/python/test_archive_expand.py`、`tests/python/test_preview_image.py`。`scripts/e2e.mjs` 已移除榜单断言，但本轮未整套重跑。
- 迁移：`migrations/0016_multi_college.sql`（已应用到演示 D1）；`0003_profiles_links_rankings.sql` 是历史迁移名保留。
- 发布包：`software/releases/chuandeng-uploader-20261220-ai-archive-digest.zip` 为当前演示包；旧 `20261217-ai-preview`、`20261220-ai-multicollege`、`20261220-ai-split-search` 均保留。R2 key `uploader/chuandeng-uploader-20261220-ai-archive-digest.zip`；`src/downloads.ts::UPLOADER_ARCHIVE_KEY` 已指向它。
- 构建临时资产：`.tmp/pyi-hooks/hook-pymupdf.py`（gitignored、非受控）、`.tmp/uploader-build-task3` 等；`.tmp` 可能被清理，重建前确认 hook/日志还在，最好正式落仓库。

## 4. 验证证据（截至交接）

- PASS：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`（exit 0）。
- PASS：`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`（exit 0）。
- PASS：`node node_modules/vitest/vitest.mjs run` → **18 个测试文件、163 项全通过**。
- PASS：`$env:PYTHONIOENCODING='utf-8'; python -m unittest discover -s tests/python -p 'test_*.py'` → **Ran 46 tests, OK (skipped=1)**（45通过、1项可选 Office skipped；本轮未重跑真实 Office COM）。
- PASS：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → dist 成功，入口 JS `assets/index-DW8_fx2J.js`、CSS `assets/index-DDyLDObn.css`。
- PASS：PyInstaller task3 重建 exe 64,620,435 字节；启动冻结 exe 窗口标题「传灯 · GitHub 上传助手」、Responding=True，已关闭所有本次进程。未做 GUI 实际点选 ZIP/复选框的自动化。
- PASS：真实 AI 证据：task_1_1 两套端点+上传助手草稿；task_2 官方备选 AI 筛选白名单命中；task_1_2 本机首选网关 ZIP 摘要真实返回 title/collection/高等数学/简介/标签。验证脚本在 `.tmp`，未含 Key 明文；扫描 5416 文件无 Key 泄漏（写本交接/result 后建议再扫一次）。
- PASS（只读线上 demo，2026-12-20 交接检查）：`/api/health` 200 ok/D1/KV ok/environment demo；未登录 `/api/materials` 401；`/api/rankings` 404；未登录 `POST /api/materials/ai-candidates` 401；`HEAD /downloads/chuandeng-uploader.zip` 200、`Content-Length: 64045059`、`ETag: "a22598987d02df5d346d17633626273d"`、application/zip；Range bytes=0-31 →206、`PK\x03\x04`；首页 200 引用新 JS/CSS，bundle 含「AI 建议标题，需你确认；可直接修改」与「AI 智能筛选」，不含旧 AI 扩展按钮。
- PASS：演示 R2 上传 exit0；演示 Worker 最终版本 ID **`18462681-ae54-4f31-8754-47ef85a2177a`**（`wrangler deploy -c wrangler.demo.jsonc`）。
- 发布件校验：当前 zip 64,045,059 字节，SHA-256 `169ceee2edfaa93571beb965825b62b5678adbfb6bc4a68226cda1d20ef2367a`，MD5 `a22598987d02df5d346d17633626273d`；exe SHA-256 `3abefcfa735bab9407e89aa11370a1c40a8c4726958c64072953e423baa90522`。旧的 split-search zip SHA-256 `d7a0b464c30b2e0bcdbb63df13b1ac3d45b62c161127852b02ef8cb25886ea11` 仍保留。
- 本地隔离 Worker 实测（task_2）：临时 D1 `.tmp/task2-dev-state`（独立、已停止）验证 `/api/rankings` 404、未登录候选 401、登录后候选接口 200/顺序 ref/画像字段/硬筛选/空查询400、related 忽略 ai_terms、原词搜索正常；**本地临时 state 不是演示 D1**。

## 5. 未验证 / 风险 / 待决定

- **真实 GitHub 上传链路（含预览资产）从未端到端执行**：需要用户提供有效 GitHub PAT/仓库且明确要求；不要擅自上传到真实仓库。
- 浏览器人工端到端未跑：AI 智能筛选/多学院/标题提示主要由单元+jsdom 测试、真实 API/模型脚本与演示只读验证覆盖；没有用真实浏览器完成登录→上传→AI筛选全流程。若要做需用户 Key 在页面内存输入，不要写入仓库。
- 演示站没有在本线程新做登录后的真实数据提交（不知道/不保存演示密码）；演示 D1 仍是种子数据+0016 回填。真实 demo 业务端到端如需要，请用户配合登录或提供测试方式。
- 限制：`.rar/.7z` 无本地摘要/拆分；PNG 无 OCR，只发名称/格式/尺寸；无 embedding/FTS/OCR/题目索引，AI 搜索只是有限候选白名单筛选，候选超过 60 可能漏召回；本地临时 candidate pool 最多扫400条、极旧资料可能不在内。
- 演示 R2 大包上传实测约 5–6 分钟且沙箱出口很慢；更新发布包需后台任务并等待完成再部署 Worker，避免下载路由短暂指向不存在对象（本轮先上传完成再 deploy）。
- `pnpm` 不在 PATH；使用上面直接 `node node_modules/...` 命令。`wrangler` OAuth 本机已登录，仅用于演示读/写；**不要运行默认 `wrangler.jsonc` 的 deploy**。
- R_and_Q 会重命名新 result（无项目前缀时自动加 `资料共享网站-`）；最终文件名以 `Get-ChildItem R_and_Q/results` 为准。
- `DECISIONS.md`/`docs/OPERATIONS.md` 里历史榜单/旧扩展词条目保留为历史并已加注；不要误当当前实现。
- `.tmp` 验证脚本/隔离 D1 状态是可丢弃且 gitignored；不要依赖它们作唯一证据，本文/result 已保留关键结果。

## 6. 推荐下一步

1. 新线程先读本文和 `docs/AI_ASSIST_DESIGN.md`；确认 `git status`、演示健康/新包 HEAD；**无待处理的用户任务，等待新需求**。
2. 若用户要继续质量收尾，最小且最有价值的动作是：征得同意后做真实浏览器演示端到端（上传含 MD/PNG 的 ZIP → 检查 AI 建议标题/简介 → 确认提交）或真实 GitHub 小样本上传；两者都涉及用户凭据/真实仓库，必须先问。不要自动部署正式站。

## 7. 粘贴给下一线程的提示词

```text
Workspace: D:\资料共享网站
Branch: main
Dirty worktree: yes（交接后 85 条状态项，含大量既有改动；禁止回退无关文件/账号/.dev.vars）
Status: in-progress
Done when: 接手当前状态并处理用户的新需求；截至交接 task_1/task_2/压缩包整包改造已完成，无未完成请求。
Current date: 2026-12-20

先完整阅读 docs/HANDOFF_2026-12-20_TASK_FOLLOWUP.md 和 docs/AI_ASSIST_DESIGN.md（v0.6），以当前文件/git 状态为准，不依赖聊天历史。

已完成勿重做：
- P0 受控别名、上传助手AI元数据/标签/预览、默认仓库 xmu-new-materials 与旧默认迁移、学院多选“可能学院”（0016已应用演示D1）。
- 真实API已核验：上传助手首选 https://token.xmu.edu.cn/v1 / deepseek-v4.1-flash；官方备选 https://api.deepseek.com / deepseek-flash 也可用。task_1 文件含明文 Key，绝不复述/写入任何文件日志。
- 榜单前后端已删除（/rank、/api/rankings 不存在）；网页搜索已是候选检索+AI白名单筛选（官方DeepSeek BYOK，选有限候选≤60、标题+清洗截断≤180字简介、白名单ref、最多20条、原词/别名不变）。
- 压缩包默认整包上传一条资料（ZIP含PDF/PNG/MD/TXT都不默认拆）；AI只读本地ZIP摘要（目录+有限文字+图片名称/尺寸，无OCR/不发二进制/像素）生成整包建议标题/简介/标签等；AI title为可选白名单字段，上传页预填标“AI 建议标题”，手改清除标记。手动勾选选项才拆PDF；rar/7z仍手填。

当前演示：https://chuangdeng.xyz（独立Worker chuangdeng-demo/D1 chuwang-demo-db/R2 chuangdeng-demo-downloads/KV独立）。最终Worker版本 18462681-ae54-4f31-8754-47ef85a2177a；当前上传助手包 software/releases/chuandeng-uploader-20261220-ai-archive-digest.zip（SHA-256 169ceee2…2367a），演示 /downloads/chuandeng-uploader.zip HEAD长度64045059/ETag a225…; 正式站 chuandeng.xyz 从未由本线程部署，未获授权不得部署/改回生产URL/写正式数据。

验证命令（当前均PASS）：
- node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit 与 -p web/tsconfig.json --noEmit
- node node_modules/vitest/vitest.mjs run（18文件163项）
- python -m unittest discover -s tests/python -p 'test_*.py'（46运行/45通过/1可选Office skipped）
- node node_modules/vite/bin/vite.js build --config web/vite.config.ts

未验证/边界：真实GitHub上传端到端、真实浏览器完整操作、demo登录后真实提交未做；PNG无OCR；rar/7z不支持；无embedding/FTS；不要伪造AI成功或部署正式站。没有待办时先向用户确认下一需求，不重做已完成功能。
```
