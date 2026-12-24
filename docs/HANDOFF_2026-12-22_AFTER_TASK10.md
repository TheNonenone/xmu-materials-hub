# Handoff：task_10（AI 按内容判课程、格式分类与 AI重填、上传页字段同行）之后

> **已被 [HANDOFF_2026-12-24_AFTER_TASK11.md](HANDOFF_2026-12-24_AFTER_TASK11.md) 取代，仅作历史。** 当前工作区状态与下一步以最新交接为准。
> 交接时间：2026-12-24 13:30（Asia/Shanghai）；本文件为当时交接，现已由 task_11 交接取代。
> **Status：in-progress**
> **Done when：** 用户确认 task_10 符合预期（可选：用真实 Key 在演示站跑一次“格式不正确 → AI重填 → 预填”），并明确是否提交这批改动、是否授权演示内容迁移到正式站。当前**没有待修代码缺陷**。
> **最新设计索引：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.17**。更早的 [HANDOFF_2026-12-21_AFTER_TASK9.md](HANDOFF_2026-12-21_AFTER_TASK9.md) 及以前文件只作历史。

## 1. Git 与工作区（重要）

- Workspace `D:\资料共享网站`；Branch `main`；**HEAD 仍是 `2fd7b2b`**（task_9 文档提交）。
- **task_10 全部改动当前只 staged、尚未 commit**（`git status` 中为 `A/M/R/D` 而非 `??`）。需提交时再决定提交粒度。
- **工作区混有外部改动，勿回退、勿盲目提交：**
  - `传灯宣传页.html`（741 行）已从磁盘删除且删除被暂存，**不是本线程所为**。
  - `software/releases/` 7 个旧 zip 显示 `D`，并被 git 的相似度检测改写成 `R` 型重命名（`20261220-clean-ui.zip -> 20261221-d-temp/传灯上传助手.exe`、`20261220-eye-care-settings.zip -> 20261222-ai-refill.zip`）。这只是暂存区的表现，不代表真实改名意图。
  - 新增未跟踪解压目录 `software/releases/chuandeng-uploader-20261222-ai-refill/`（2026-12-24 13:02 外部生成，内含 exe + 使用说明，与 zip 内容一致）。
  - `R_and_Q/results/` 的 brief 已被外部改名加项目前缀（task_5、task_9、task_10 均为 `资料共享网站-精简版 …` 形式）。
- `.tmp/` 被忽略；本轮临时物（`.tmp/task10-*`、`.tmp/handoff-*`、`.tmp/uploader-dist-task10`、`.tmp/d1-task9` 的本地测试账号等）可清理。敏感文件 `.dev.vars`、`账号/`、`R_and_Q/tasks/`、`.rq`、`.tmp` 永不提交/回显。
- `pnpm` 不在 PATH，用 `node node_modules/...`；演示命令只带 `-c wrangler.demo.jsonc`。

## 2. task_10 已完成内容

1. **课程名按内容判断**：`_SYSTEM_PROMPT` 第 3 条改为“文件名没有明确课程名时（如「笔记.pdf」「第一章.pdf」「随手记」）不得直接给 null，必须依据片段/摘要中的课程名、章节体系、学科术语判断正规课程；只有文件名与内容都无法判断才 null，不猜课程代码”。`AI_PROMPT_VERSION` → `2026-12-22-task10-content-course-v1`，旧本机缓存自动失效。
2. **AI 填写格式分类**：新增 `ai_fill_status` 字段（`valid` / `invalid_format` / `failed`），展示为「格式正确 / 格式不正确 / 未生成 / —（未使用 AI）」，写入本机 history。`AI_OUTPUT_INVALID`（含非 JSON、缺 `fields`、结构损坏、旧记录坏草稿）归入格式不正确；网络/额度/无文字/不支持归入未生成，二者不混淆。
3. **预填过滤**：`records_to_prefill_rows` 只排除格式不正确的记录（整条跳过，含链接与标题），其余照旧（格式正确带 AI 草稿，未使用 AI / 非格式失败只填链接+标题）。全部被排除时给出专门提示。
4. **新增「AI重填」按钮**：只挑本次上传中格式不正确且本地文件仍存在的记录重发 AI，`analyze_file(..., bypass_cache=True)` 显式绕过本机草稿缓存；成功转 valid，仍格式错保持 invalid，临时网络失败保留可重填资格。按钮可用性由 `_update_ai_buttons` 计算。
5. **上传页字段布局**：`Field` 新增 `inline` 属性，链接/标题/类型/学院/系别/课程/标签/简介/预览图九个字段标签与控件同行（CSS 两列网格）；类型列加宽到 `minmax(136px, 1.1fr)`；简介框 `min-height` 40px → **88px**（max 220px）。
6. **文档与发布物**：`software/README.md`、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md`、`docs/AI_ASSIST_DESIGN.md` v0.17 已同步；新上传助手包 `software/releases/chuandeng-uploader-20261222-ai-refill.zip` 已上传演示 R2，站点默认下载切到 `?v=20261222-ai-refill`。

## 3. 关键文件

- AI/上传助手：`software/uploader/ai_assist.py`（提示词、`PROMPT_VERSION`、`bypass_cache`）、`software/uploader/chuandeng_uploader.py`（`ai_fill_status` / `records_to_prefill_rows` / `_refill_ai_suggestions` / `_start_ai_fill` / `_on_ai_done` / `_update_ai_buttons` / history 表 AI 列）。
- 前端：`web/src/ui.tsx`（`Field.inline`）、`web/src/pages/Upload.tsx`（各字段 `inline`、上传助手默认 URL）、`web/src/styles.css`（`.field-inline`、`.upload-fields-primary`、简介高度）。
- 站点配置：`src/downloads.ts`（`UPLOADER_ARCHIVE_KEY`）、`src/api/uploader.ts`（`DEFAULT_UPLOADER_URL`）。
- 测试：`tests/python/test_task10_ai_fill.py`（12 项）、`tests/upload-layout.test.ts`、`tests/frontend.test.tsx`（inline 断言）、`tests/python/test_ai_assist.py`（版本断言改为 task10）。
- 结果：`R_and_Q/results/资料共享网站-精简版 资料共享网站-result_10_brief.md`（唯一一份）。

## 4. 验证（2026-12-24 13:29 复跑，均为当前工作区）

- **PASS**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 与 `-p web/tsconfig.json --noEmit`（exit 0）。
- **PASS**：`node node_modules/vitest/vitest.mjs run` → **26 文件 205 项全通过**。
- **PASS**：`python -X utf8 -m unittest discover -s tests/python -p test_*.py` → **84 项 OK（skipped=1）**。
- **PASS（2026-12-22 当日实测）**：Vite 构建 `assets/index-CuE1GkjY.js`（402,534B，SHA-256 `9662BF32…D9030`）、`assets/index-Ca_XoSca.css`（57,870B，SHA-256 `66A24E68…862B`）；本地 Headless Edge 实测 1414px 下 9 个字段 `sameRow=true`、简介 88px、390/1024px 无横向溢出；新 exe（130,970,966B，SHA-256 `94717A49…F1DFB`）OCR 自检与 GUI 启动通过。
- **PASS（演示站，本轮只读复核）**：`/api/health` ok/demo/D1/KV ok；`/api/uploader` 返回 `?v=20261222-ai-refill`；首页仍引用上述 JS/CSS；`wrangler deployments list -c wrangler.demo.jsonc` 最新 100% 为 **`e8ea1113-35c7-4def-bf94-c454e9cc8c56`**。
- 2026-12-22 当日还验证过：R2 包完整下载 130,238,909B、SHA-256 与本地一致；HEAD 长度/ETag（`e56e5492…5b04`）/Range 206 正常。

## 5. 未验证 / 风险 / 待决定

- **未用真实有效 AI Key 验收**：课程名按内容判断、格式不正确的识别、AI重填真实请求均由假 transport/假分析结果 + 真实 Tk 回调验证。**不要宣称真实模型效果已验收。**
- **判据边界**：`invalid_format` 只覆盖“返回内容不符合约定结构”；字段值不合规仍按原策略降级为“不确定/未填入”。格式正确也可能带不确定字段，仍需用户核对。
- **历史窗口限制**：AI重填只作用于“本次上传内容”中本地文件仍在的记录；历史记录里的格式错误状态会阻止预填，但不能在历史窗口直接重填。
- **演示数据现状**：演示站公开条目数为外部新增，本线程未写演示 D1；迁移正式前须另行只读盘点。
- **正式迁移仍未授权**（沿用 task_9 结论）：可在用户明确授权后按“备份正式 D1 → 迁代码/迁移 → 合并或替换业务数据 → 同步 R2 → 配置正式密钥/上传助手 → 验收”执行；未获授权不得部署正式配置、写正式 D1/KV/R2、改生产 `SUBMIT_URL`。

## 6. 推荐下一步

1. 请用户验收 task_10：上传页字段同行与简介高度、AI 填写分类、AI重填流程（最好用真实 Key 跑一次格式错误→重填→预填）。
2. 用户确认后提交这批改动（**提交前先辨析暂存区里外部的 `传灯宣传页.html` 删除与 releases 重命名/删除，不要混进 task_10 提交**）。
3. 若用户要求上线正式站，先取得明确授权并确认“合并”还是“替换”，再执行正式环境只读盘点与迁移方案。
