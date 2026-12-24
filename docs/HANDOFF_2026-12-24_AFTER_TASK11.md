# Handoff：task_11（找资料 AI 智筛改 GLM 官方 + Worker AI；上传助手 9 项）之后

> 交接时间：2026-12-24 14:40（Asia/Shanghai）；**本交接已被 [HANDOFF_2026-12-24_AFTER_TASK12.md](HANDOFF_2026-12-24_AFTER_TASK12.md) 取代，仅作历史**。
> **Status：abandoned（交接载体已由 task_12 接手；task_11 工作已在后续继续）**
> **Done when：** 用户验收 task_11（最好用真实登录态在演示站看 GLM 官方结果与自动切换 Worker AI；用真实 GitHub 令牌跑一次上传助手），并明确是否提交、如何处理 task_10 的暂存改动；正式站只在另行明确授权（合并或替换）后才可动。
> **上一交接：** [HANDOFF_2026-12-22_AFTER_TASK10.md](HANDOFF_2026-12-22_AFTER_TASK10.md)，已被本文件取代，仅作历史。更早交接只看历史。
> **最新设计：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.18**；本轮结果见 [资料共享网站-精简版 资料共享网站-result_11_brief.md](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_11_brief.md)。

## 1. Git 与工作区（重要）

- Workspace `D:\资料共享网站`；Branch `main`；**HEAD 仍是 `2fd7b2b`，本轮没有 commit / 没有暂存新改动**。
- **task_10 与 task_11 都未提交，二者叠加在同一工作区：**
  - 暂存区仍有 task_10 的代码/测试/文档改动（以及外部删除/假重命名），所以不少文件显示 `MM`：`M` 是已暂存的 task_10 版本，`M` 的后一位是未暂存的 task_11 后续修改。
  - task_11 新增未跟踪：`src/ai/glm-official.ts`、`tests/glm-official.test.ts`、`tests/python/test_task11.py`、`software/releases/chuandeng-uploader-20261224-task11.zip`、本交接文件、result_11 brief。
  - task_11 删除（工作区未暂存）：`web/src/lib/ai-search.ts`、`tests/ai-search.test.ts`。
- **外部改动，勿回退/勿盲目提交：**
  - `传灯宣传页.html` 从磁盘删除且删除已被暂存（不是本线程所为）。
  - `software/releases/` 7 个旧 zip 被 git 暂存区识别成删除/假重命名（如 `20261220-clean-ui.zip -> 20261221-d-temp/传灯上传助手.exe`、`20261220-eye-care-settings.zip -> 20261222-ai-refill.zip`）；新增未跟踪解压目录 `software/releases/chuandeng-uploader-20261222-ai-refill/`、旧 zip `20261222-ai-refill.zip` 与 task_10 的未跟踪交接文件。
  - `R_and_Q/results/` 的 task_5/9/10 brief 已被外部加项目前缀（暂存区里是改名）；**result_11 按要求创建为 `精简版 资料共享网站-result_11_brief.md` 后，立即被 R_and_Q 工具自动改名为 `资料共享网站-精简版 资料共享网站-result_11_brief.md`**，实际只有这一份（未跟踪）。
  - `docs/AI_ASSIST_DESIGN.md` 的工作区版本含外部加的 result_10 链接项目前缀，本轮在该工作区版本上更新至 v0.18；暂存区仍是旧的 task_10 版本。提交前需按自己的改动精确拆开，勿把外部改动混进提交。
- **敏感文件永不提交/不回显：** `.dev.vars`、`账号/`、`R_and_Q/tasks`、`R_and_Q/.rq`、`.tmp`。GLM Key 只在被忽略的 `R_and_Q/tasks/资料共享网站-task_11.md` 和演示 Worker 秘密 `GLM_API_KEY` 中；本轮全仓文本扫描除该任务文件外无命中。不要把 Key 写进代码、文档、测试、结果或日志。
- `pnpm` 不在 PATH；统一用 `node node_modules/...`。演示命令只带 `-c wrangler.demo.jsonc`。

## 2. task_11 已完成内容（不要重做）

### 找资料页 AI 智筛

- 删除 DeepSeek 官方 BYOK 通道、`web/src/lib/ai-search.ts`、`tests/ai-search.test.ts`、浏览器直连所需 CSP `api.deepseek.com`、旧的 `/api/materials/ai-candidates` 与 `/api/materials/ai-screen/cache` 写接口（仍保留 GET 共享缓存读取）。
- 保留 Worker AI 免费通道；新增 **GLM 官方通道**：`src/ai/glm-official.ts` 经 `https://open.bigmodel.cn/api/paas/v4/chat/completions` 调 `glm-4.7-flash`，`thinking.type=disabled`、JSON、`max_tokens=1400`、30 秒超时。Key 只从 Worker 秘密 `GLM_API_KEY` 读取，结果/日志不回传；每用户 30 次/24h + 全站 300 次/日限额。
- `src/api/materials.ts`：GLM 官方与 Worker AI 共用召回、每日/每人限额与 D1 共享缓存；`provider=glm` 使用 `model=glm-4.7-flash`、`mode=ai_screening`。`src/ai/screen-cache.ts` 只接受 `glm`/`worker-ai`，旧 `deepseek` 缓存行自动失效。`src/index.ts` 新增 `POST /api/materials/ai-screen/glm`。
- `web/src/pages/Search.tsx`：删除「AI 智筛设置」展开面板、通道单选与 Key 输入，仅保留单个 **「启用AI智筛」** 按钮（启用后为「停用AI智筛」，`aria-pressed`）。启用后自动优先请求 `/api/materials/ai-screen/glm`，失败自动回落 `/api/materials/ai-screen`（Worker AI）并提示；命中共享缓存不自动重筛；「重新 AI 智筛」带 `refresh:true`，未启用会先自动启用，失败保留旧结果。

### 传灯上传助手（`software/uploader/chuandeng_uploader.py`、`ai_assist.py`）

1. 拆分 ZIP 内 PDF 选项移到「设置 → 上传参数」，保存于本机配置 `split_zip_pdf`，启动恢复；主窗口不再显示。
2. 上传资料卡新增独立文件数量进度条 `batch_progress_bar` / `upload_count_var`：显示「已上传 N/M 个文件」；原字节/当前文件进度保留。
3. 主窗口「本次上传内容」删除复制链接/打开链接/删除记录三个按钮；双击行仍可复制，历史上传窗口保留复制全部/选中。
4. 「上传到GitHub」「AI填写资料」「打开上传页并预填」全部移入「本次上传内容」板块。
5. 新增独立 **「AI重填」** 板块（`refill_records` / `refill_tree`）：AI 返回格式不正确的记录从 `current_records` 移入；可多选（不选则全部可重填项），重填 `bypass_cache=True`，成功追加到 `current_records` 末尾并移出板块；临时失败仍留在板块内可再试。
6. 历史上传记录按 **是否属于同一次上传** 分组：新记录共用 `upload_batch_id`；旧记录用 Release 地址（缺失时 repo+tag）+ 秒级时间推断。`group_history_records()` 供窗口树形分组。
7. 历史上传窗口新增 **「AI填写资料」**：选中文件或批次父节点后重填本地文件（绕过草稿缓存），成功的结果追加进「本次上传内容」，仍格式不正确的进「AI重填」板块（`_fill_ai_from_history`、`_start_ai_fill(origin="history")`、`_on_ai_done`）。
8. AI 辅助默认启用：`ai_assist.AISettings.enabled` 默认 True、旧 `enabled=false` 不再关闭；设置页删除「启用 AI 辅助」开关，标题改为 **「AI辅助助手api_key配置」**；只要已保存 Key 即可用，未填 Key 仍可手工上传。`_update_ai_buttons` 不再依赖 enabled。
9. 左上角改为程序内绘制的灯焰图标 `brand_logo` + 单行标题 `brand_title_label` **「传灯·GitHub&AI资料上传助手」**；窗口高度按常见屏幕适配，四块内容可见。

### 发布与文档

- 新包 `software/releases/chuandeng-uploader-20261224-task11.zip` 已上传演示 R2 `chuangdeng-demo-downloads/uploader/chuandeng-uploader-20261224-task11.zip`；`src/downloads.ts`、`src/api/uploader.ts` 默认下载改为 **版本化站内路径 `/downloads/chuandeng-uploader-20261224-task11.zip`**（旧固定路径 `/downloads/chuandeng-uploader.zip` 曾命中边缘缓存的回退 HTML；版本化路径实测正常，别在未确认缓存已清的情况下切回旧路径）。
- 同步更新 `software/README.md`、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md`、`docs/AI_ASSIST_DESIGN.md` v0.18、`.dev.vars.example`（只加 `GLM_API_KEY` 占位说明）。
- 结果简报：[资料共享网站-精简版 资料共享网站-result_11_brief.md](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_11_brief.md)。

## 3. 关键文件

- 找资料 AI：`shared/ai-screening.ts`、`src/ai/glm-official.ts`、`src/ai/screen-cache.ts`、`src/api/materials.ts`、`src/index.ts`、`web/src/pages/Search.tsx`、`web/src/styles.css`。
- 上传助手：`software/uploader/chuandeng_uploader.py`（主要）、`software/uploader/ai_assist.py`（默认 enabled）、`software/README.md`。
- 测试：`tests/glm-official.test.ts`（5）、`tests/ai-screen-cache.test.ts`（7）、`tests/frontend.test.tsx`（55，含 6 个新 AI 智筛场景）、`tests/python/test_task11.py`（9）、`tests/python/test_uploader_ui.py`、`tests/python/test_ai_assist.py`、`tests/python/test_task10_ai_fill.py`（已移除被 task_11 取代的 3 个 UI 用例，保留 9 个纯逻辑回归）。
- 构建脚本：`tools/uploader-build/build_uploader.py`、`tools/uploader-build/uploader.spec`。

## 4. 验证（2026-12-24 本轮实测，均为当前工作区）

- **PASS tsc：** `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 与 `node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit` 均 exit 0。
- **PASS Vitest：** `node node_modules/vitest/vitest.mjs run` → **26 文件 199 项全通过**。
- **PASS Python：** `python -X utf8 -m unittest discover -s tests/python -p 'test_*.py'` → **90 项 OK（skipped=1）**。
- **PASS 构建：** `node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → `assets/index-BmVmHtNZ.js`（388,684B，SHA-256 `8C09C09B…E0C3`）、`assets/index-Dv3FcFyR.css`（57,024B，SHA-256 `F907F2D7…F096`）。
- **PASS 上传助手打包：** `python -X utf8 tools/uploader-build/build_uploader.py --work-dir .tmp/uploader-build-task11 --dist-dir .tmp/uploader-dist-task11 --zip software/releases/chuandeng-uploader-20261224-task11.zip` → exe 130,979,122B（SHA-256 `A28EFCF9…5989F`），zip 130,248,626B（SHA-256 `DA36F355…A0FCE`）。
- **PASS 冻结包：** exe `--ocr-self-test .tmp/task8-ocr.png .tmp/task11-ocr-result.json` → ok，RapidOCR 输出「高等数学期末复习提纲」；Start-Process 启动后子进程主窗口标题为「传灯·GitHub&AI资料上传助手」。
- **PASS 真实 GLM 请求（模块级）：** 临时 Vitest 用任务提供的 Key 调本仓库 `rerankWithGlmOfficial` 直连智谱官方 API，约 1.73s 返回白名单 `c1` 与中文理由；临时测试文件已删除，未打印/写入 Key。
- **PASS 演示站只读复核：** `/api/health` 200 ok/demo/D1/KV ok；`/api/uploader` 返回 `/downloads/chuandeng-uploader-20261224-task11.zip`；首页引用的 JS/CSS 与构建一致（Node 按 UTF-8 检查线上 JS 含「启用AI智筛」「GLM 官方」，不含 DeepSeek）；`POST /api/materials/ai-screen/glm` 未登录 401；版本化下载 HEAD 200 `Content-Type: application/zip`、`Content-Length: 130248626`；Range 请求 206、`Content-Range: bytes 0-31/130248626`、ZIP 头 `PK\x03\x04`。
- **PASS 演示 R2 一致性：** 从演示 R2 实际取回对象 SHA-256 与本地 zip 完全一致。
- **演示 Worker 最终 100% 版本：** `2212f555-f7f8-4ce9-ac50-89bac377c6da`（`wrangler deployments list -c wrangler.demo.jsonc` 确认最后一条 100%）。`GLM_API_KEY` 已通过 `wrangler secret put` 安装到演示 Worker；未打印密钥。
- 临时 `.tmp` 探针/日志可清理，永不提交。

## 5. 未验证 / 风险 / 待决定

- **未用演示站真实登录会话端到端验收：** 启用按钮 → `/api/materials/ai-screen/glm` → 页面结果未在真实登录浏览器里跑过；GLM 是模块级直连真实 API 成功，Worker 路由/限额/缓存由 Vitest 假环境覆盖。不要称「演示站真实模型端到端已测」。
- **Worker AI 线上真实登录态未重测**；其免费额度/预算逻辑沿用 task_7，并与 GLM 共用新缓存逻辑。
- **上传助手真实 GitHub 上传未在本轮执行**（仍用假 API/假文件验证）；真实限流、断网、500 文件体验需用户验收。AI 真实模型生成（上传助手侧）沿用旧验证，本轮新增的是板块/流转/历史重填，均由假分析结果验证。
- **旧下载路径 `/downloads/chuandeng-uploader.zip`：** 旧固定路径在本次排查时仍返回 CF 缓存的 HTML；不要把默认链接切回旧路径，除非确认缓存已清或重新验证。新版本路径已正常。
- **正式站未配置、未部署、未写正式数据**；`GLM_API_KEY` 只在演示 Worker 秘密。若后续要求上线，先取得明确授权并确认「合并」还是「替换」，再只做正式环境只读盘点。
- **task_10 验收问题未获具体说明：** 用户此前选了「发现问题，需要调整」但未描述；随后直接给 task_11。task_10 的暂存改动仍在，并由 task_11 在其上修改；提交前需要用户确认是否一起提交、如何拆分。
- 提交前先剥离外部改动（宣传页删除、旧 zip 假重命名/删除、解压目录、R_and_Q/results 改名与外部链接前缀）；本轮没有执行任何 git add/commit，避免混入。

## 6. 推荐下一步

1. 请用户验收 task_11（演示站 `https://chuangdeng.xyz`：登录后找资料页点「启用AI智筛」看 GLM 官方结果；上传助手用新包试一次真实上传与 AI重填/历史重填）。
2. 用户确认后才提交：先逐文件拆分 task_10/task_11 自己的改动与外部暂存删除/假重命名，核对 `git diff --cached` 后再 commit；不要推送/部署正式站除非另行明确授权。

## 7. 最小可粘贴的下线程提示

```text
Workspace: D:\资料共享网站
Branch: main
Status: in-progress
Done when: 用户验收 task_11 并明确是否提交（以及如何处理 task_10 暂存改动）；正式站须另行明确授权。
Current date: 2026-12-24

先读 docs/HANDOFF_2026-12-24_AFTER_TASK11.md 与 docs/AI_ASSIST_DESIGN.md v0.18；task_10 及更早交接只看历史。
task_11 已完成（找资料 AI 智筛 GLM 官方 + Worker AI 按钮改造；上传助手 9 项），演示站已更新，但 HEAD 仍为 2fd7b2b，task_10/task_11 均未提交，工作区混有外部删除/假重命名与结果文件自动前缀，勿回退/勿盲目提交。
下一步请向用户汇报现状并请其验收 task_11，不要重做已完成项。仅当用户明确要求提交时才整理暂存并提交自己的改动；提交前剥离外部改动。正式站未授权，不得写入或部署。敏感文件 .dev.vars、账号/、R_and_Q/tasks、.rq、.tmp 永不提交/回显。
```
