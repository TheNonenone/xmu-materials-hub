# Handoff（历史）：task_6 与 AI 筛选自动启用修复后的现场

> 交接时间：2026-12-21（Asia/Shanghai）
> **Status：done**（已被 [HANDOFF_2026-12-21_AFTER_TASK8.md](HANDOFF_2026-12-21_AFTER_TASK8.md) 取代，仅作历史）
> **Done when：** 下一线程只读当前文件与 git 即可重建现场并接手后续需求。该条件已满足：后续线程已接手并完成 task_7、task_8 与上传助手临时目录改存 D 盘；本文件中的演示版本、模型/ Provider 与功能现场已过时，请勿据此重做或覆盖。
> **最新权威索引：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.15** 与 [最新交接](HANDOFF_2026-12-21_AFTER_TASK8.md)。[HANDOFF_2026-12-20_AFTER_TASK4.md](HANDOFF_2026-12-20_AFTER_TASK4.md)（task_1–task_4 基线）及更早 handoff 只作历史。

## 1. 现场（Verified 2026-12-21 凌晨）

- Workspace：`D:\资料共享网站`；Branch：`main`；最新提交 **`9d66ac6`**（`fix: 搜索时自动保存并启用 AI Key，显示 AI 筛选状态`）。
- 最近提交链：`930b191` task_1–4 handoff → `90f0c71` 经授权重置演示 D1 → `8e32f56` task_5 → `869738c` task_6 → `9d66ac6` AI Key 自动启用修复。
- **Dirty worktree 是（非本交接造成，勿回退/勿顺手提交）**：
  - `D R_and_Q/results/精简版 资料共享网站-result_5_brief.md` + `?? R_and_Q/results/资料共享网站-精简版 资料共享网站-result_5_brief.md`：R_and_Q 在 task_5 结束后自动把结果文件重命名加项目前缀，内容相同，未提交。实际文件名以目录为准；不要 `git reset --hard`。
  - `?? software/releases/chuandeng-uploader-20261220-clean-ui/`：外部解压出的 `传灯上传助手.exe` 130,961,890B + `使用说明.md` 18,030B（与 task_4 发布 zip 内容一致，未跟踪；不是 task_5–7 生成，不要误入提交）。
- `.tmp/seed.sql`（14,621B，gitignored，重置演示库时 dry-run 生成的开发种子 SQL）仍在；本线程启动的本地 Wrangler / 无头 Edge 进程均已结束，无 workerd/msedge 残留。临时脚本/下载已清理；截图/证据在 `D:\资料共享网站归档\`（`task5-20261220`、`task6-20261221`、`task7-20261221`、`db-backups` 等）和 `R_and_Q/results/assets/`。
- 本地 `.dev.vars`、`账号/`、`R_and_Q/tasks/`、`R_and_Q/.rq/`、`.tmp/` 均敏感/临时，严禁提交/回显。`.wrangler` 本地状态被本地视觉验证使用过（gitignored，与演示/正式无关）。

## 2. 演示环境（独立于正式站）

- 演示站 <https://chuangdeng.xyz>（比正式 `chuandeng.xyz` 多一个 `g`）；配置 `wrangler.demo.jsonc`：Worker `chuangdeng-demo`、D1 `chuwang-demo-db`、KV `d703d4c767804ca3bf35d7624b986d2a`、R2 `chuangdeng-demo-downloads`、`ENVIRONMENT=demo`、route `chuangdeng.xyz/*`。
- 当前演示 Worker 版本 **`5a6256fb-ef36-4081-acb0-a80e76e239fa`**（`9d66ac6` 后仅 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 发布）。task_6 时版本 `71053e43-983d-4433-bb48-5fe30b412e0b`、task_5 时 `7b2e7b72-67e6-41c2-8d7f-e34cc83b750f` 均为历史。
- 当前前端入口 **`assets/index-OAJtWYPz.js`**（SHA-256 `F0761E6B296170CD8E74495FFE5E19DB739C7D5D034CD5646C45BA5990719457`），CSS **`assets/index-CCuyKgXt.css`**（SHA-256 `B9C3ED81B005062A8C5AB374E79B2DA5E44B17B2E0649F05C0C9B801D018AD35`），SW `chuandeng-v8`（task_5 后未变）。线上首页引用二者，下载后的线上 JS/CSS SHA-256 与本地 `web/dist` 一致。
- 上传助手默认下载仍为 `/downloads/chuandeng-uploader.zip?v=20261220-clean-ui`，R2 包/exe/zip 自 task_4 后未重建、未改动。
- **演示 D1 当前数据（只读快照）**：外部在重置后导入了一批真实感课程资料；task_6 排查时 `submissions` 40 行，其中 **34 条 published**、6 条旧种子 `removed`；`users=8`、`courses=33`。当前 `/api/public/summary` 返回 `total=34`、`Cache-Control: no-store`。本线程 task_5–7 **未写入/修改演示 D1 数据**；不要把这些演示数据当正式数据。
- 线上只读复核（交接时）：`/api/health` HTTP 200，`ok:true`、`environment=demo`、D1/KV ok；`/api/public/summary` 200 no-store total=34；首页引用 `index-OAJtWYPz.js` / `index-CCuyKgXt.css`。部署后 Cloudflare 边缘 HTML 缓存可能短暂仍指旧哈希，数秒~数十秒自动更新（新 JS 直链可用即资产已上传），必要时用带随机查询串的 URL 验证源站响应。
- **正式站 `https://chuandeng.xyz`、正式 D1 `chuandeng`（ID `5108bbb9-de0c-4879-b368-9c1c288aa226`）、正式 KV/R2 从未由本线程部署/迁移/写入**；`wrangler.jsonc` 是生产配置，未经用户明确授权不得 deploy、不得改回生产 `SUBMIT_URL`。上传助手 `SUBMIT_URL` 仍是演示 `https://chuangdeng.xyz/submit`。

## 3. 已完成，勿重做

### 3.1 更早已完成（task_1–task_4，详见旧交接）
- 受控别名/多学院/默认仓库 `xmu-new-materials`；榜单已删；ZIP 默认整包上传；ZIP 内图片/扫描 PDF 本机离线 OCR；上传助手 AI 草稿本机缓存与服务端缓存统计；网页 AI BYOK 官方 DeepSeek、缓存按 Key/端点隔离；上传助手 v0.8 护眼晨雾绿主题+统一设置，v0.9 状态去用户名/删除结果预览块/精简文案；发布包 clean-ui。真实 GitHub/AI/演示提交证据见旧 handoff 与 `R_and_Q/results/` 历史文件。

### 3.2 演示库备份+重置（提交 `90f0c71`，用户明确授权）
- 旧演示 D1 `chuwang-demo-db` / `2aa02945-1ebf-42b7-911f-04c7a336a9ef`：先 `wrangler d1 export ... --remote -c wrangler.demo.jsonc` 全量备份到仓库外 `D:\资料共享网站归档\db-backups\chuwang-demo-db-before-reset-20261220-233319.sql`（38,277B，SHA-256 `7FA13468097BC740E853DEF1BF944CD4A04914811F33BCD6167A3FCAB188E207`；本地 SQLite 恢复 integrity ok/行数一致）；随后删除并新建同名库，新 D1 ID **`882e5cdd-e2ec-4ccf-a557-110d93bc0426`**，已写入 `wrangler.demo.jsonc`。备份含旧演示数据/哈希，仅本机归档，不提交不分享。
- 新库应用 `migrations/0001`–`0016` 共 16 个迁移；用 `node scripts/seed.mjs --local --file fixtures/dev-seed.json --dry-run` 生成 `.tmp/seed.sql`，再 `wrangler d1 execute chuwang-demo-db --remote -c wrangler.demo.jsonc --file .tmp/seed.sql --yes` 导入并回填 `colleges`。重置后为 8 用户/5 课程/6 已发布种子/2 题/1 授权（后来外部导入现状见 §2）。`scripts/seed.mjs --remote` 仍写死正式库 `chuandeng`，不要直接用它灌演示库。证据：`R_and_Q/results/资料共享网站-result_1_6.md`。

### 3.3 task_5（提交 `8e32f56`；结果 `资料共享网站-精简版 资料共享网站-result_5_brief.md`）
- **旧内容缓存**：`web/src/api.ts` 所有 API fetch `cache:'no-store'`；`src/api/public.ts` 的 `/api/public/summary`、`src/api/materials.ts` coursePage 取消公共缓存返回 no-store；`web/public/sw.js` 缓存 `chuandeng-v8`，导航 `fetch(req,{cache:'no-store'})` 取最新壳、缓存仅离线兜底、API 不进 SW；`web/src/main.tsx` 注册 `updateViaCache:'none'` + `update()`，旧 SW 被接管时自动刷新一次。
- **学院多选 bug**：根因 `Field` 用 `<label>` 包裹 `CollegeMultiPicker`，动态插入的“移除学院”按钮成为 label 首个可标注控件被转发点击而误删。`Field` 新增 `group` 渲染 `div role="group"`，Upload/MetadataEditor/EditSubmission 多选学院启用；选择器去掉 onBlur 关闭，点外部/焦点移出关闭，同步更新。
- **AI 候选学院**：uncertain 候选只展示不计入，文案“AI 候选学院（未选中，可多选）”，`+ 学院` 虚线按钮点后计入；修复 `updateRow` 中 `colleges` 与 AI 字段 `college` 映射，手动增删/不采用清除该 AI 候选状态。
- **预览图放大**：`web/src/ui.tsx::ZoomableImage` portal 全屏看图层（点遮罩/×/Esc 关闭，锁滚动/还焦点，Esc 捕获阶段不关下层弹窗）；接入 Detail、Search 卡片（原词/别名/AI）、Course、Me、ReviewDetail、MetadataEditor、Upload RowPreview；资料卡缩略图 z-index 独立，点其他区域仍走标题链接热区。
- **上传页精简/紧凑**：文案缩短、约束保留；新增 `.upload-page` 紧凑样式，`.upload-extra-row` 简介与预览并排，批量按钮统一“应用”；截图 `R_and_Q/results/assets/task5-20261220/`。
- 新增测试 `tests/college-picker.test.tsx`、`tests/cache-headers.test.ts`、`tests/service-worker.test.ts`；更新 `tests/frontend.test.tsx`。

### 3.4 task_6（提交 `869738c`；结果 `资料共享网站-精简版 资料共享网站-result_6_brief.md`）
- **AI 筛选“计网”漏选**：演示 D1 34 条 published ≤ 60 全部进入 AI 候选池，目标《计算机网络与通信期中试卷及部分答案解析资料包》存在；根因是发给模型只有“计网”且系统提示偏保守。`shared/ai-screening.ts` 系统提示显式说明“计网通常指计算机网络/简称与规范称谓应视为相关”，`buildAiScreeningMessages` 用 `curatedAliasTerms(query)` 生成 `queryAliases`（如 `["计算机网络"]`）随 user JSON 发送，保留原 query、白名单 ref 与隐私边界；提示词变化使旧空结果缓存失效。`shared/search-assist.ts::curatedAliasTerms` 已有计网→计算机网络。
- **移除搜索页学院下拉**：`web/src/pages/Search.tsx` 去掉 CollegePicker、collegeInput 与 URL `college` 筛选状态，搜索/related/ai-candidates 请求不再带 college；占位改“资料名、课程、教师等”，未登录说明去学院；删除无引用的 `web/src/CollegePicker.tsx`。后端 `college` 过滤能力仍保留（旧 API/e2e），关键词 q 仍可匹配学院元数据；卡片学院徽标保留。
- **加宽简介框**：`web/src/styles.css` `.upload-extra-row` 改 `minmax(0,1fr) 220px`，textarea width:100%；本机无头 Edge 1280×1000 实测整行 1100px、简介输入框宽 **872px**、预览列 220px（原 1:0.7 分栏约 642px）。截图 `R_and_Q/results/assets/task6-20261221/submit-wide-description.png`。
- 测试：`tests/ai-screening.test.ts`、`tests/ai-search.test.ts`、`tests/search-assist.test.ts`、`tests/frontend.test.tsx` 增补。

### 3.5 后续修复：填 Key 后直接搜索不显示 AI 区域（提交 `9d66ac6`；结果 `资料共享网站-result_1_7.md`）
- 根因：Key 输入框原只更新 `aiKeyInput` 草稿，必须点击旧按钮“仅在本次会话使用”才写入 `aiKey` 并 `setAiEnabled(true)`；填了 Key 直接搜索/回车不提交草稿，`q && aiEnabled && aiKey` 为假，整段 AI 区域不渲染也不发模型请求。真实浏览器对照证明按旧保存按钮流程本来会显示 loading 并调用模型。
- 修复（`web/src/pages/Search.tsx`）：`submit` 中若 `aiKeyInput.trim()` 非空先 `saveSearchAiKey()` 再 `runSearch`；Key 输入框 Enter 也保存启用；按钮改“保存并启用”并加 title；仅填草稿时状态实时提示“已填写；点击搜索会自动保存并启用 AI 筛选”。Key 仍只在页面内存，不写存储、不发 Worker；非法空白 Key 报错但不阻原词搜索。
- 真实无头 Edge（localhost 开发库+无效测试 Key `sk-invalid-probe-key`，不点保存直接搜索）：提示出现；约 80ms 出现“正在用 AI 筛选资料…”、复选框 checked；网络见 `GET /api/materials`、`POST /api/materials/related`、`POST /api/materials/ai-candidates`、`POST https://api.deepseek.com/chat/completions`、`OPTIONS`；约 250ms 后因测试 Key 无效显示“AI 筛选暂不可用”，无页面异常。**未用有效真实 Key 做付费筛选实测。**

## 4. 关键文件地图

- 权威文档：`docs/AI_ASSIST_DESIGN.md` **v0.11**（含 task_5/6 与 Key 自动启用后续补记）；本文件最新 handoff；`docs/HANDOFF_2026-12-20_AFTER_TASK4.md` 历史+补记。
- 搜索前端：`web/src/pages/Search.tsx`（原词 `useAsync`→`api.get('/api/materials')`；受控别名 effect→`/api/materials/related`；AI effect 条件 `user/query/aiEnabled/aiKey`→`/api/materials/ai-candidates`→`screenSearchCandidates`；`saveSearchAiKey/forgetSearchAiKey/submit/runSearch`；AI 区域 `q && aiEnabled && aiKey`）；`web/src/lib/ai-search.ts`（BYOK 内存 Key、缓存 TTL10min/max20/代际隔离、`fetch(baseUrl+'/chat/completions')`、25s 超时、错误映射、允许 ref 解析）；`shared/ai-screening.ts`（默认官方 `https://api.deepseek.com` / `deepseek-flash`、系统提示、queryAliases、清洗/白名单/最多20匹配）；`shared/search-assist.ts`（CURATED_ALIAS_GROUPS、curatedAliasTerms、rankRelatedCandidates、pickAiCandidateRows 池400/送审60）。
- 搜索后端：`src/index.ts` 路由（`/api/materials`、`/api/materials/related`、`/api/materials/ai-candidates`、`/api/courses/:code` 等）；`src/api/materials.ts`（listMaterials/listRelatedMaterials/listAiCandidates/coursePage）；`src/db/submissions.ts`（buildPublicFilters/listPublished：q 匹配 course_code/title/course_name/teacher/tags/colleges或college/description，published only）；`src/db/related-search.ts`。
- 缓存：`web/src/api.ts`、`src/api/public.ts`、`src/api/materials.ts::coursePage`、`web/public/sw.js`、`web/src/main.tsx`。
- 上传页：`web/src/pages/Upload.tsx`、`web/src/ui.tsx`（Field group、ZoomableImage）、`web/src/CollegeMultiPicker.tsx`、`web/src/styles.css`（末尾 task_5 区块 `.zoom-image`/`.image-lightbox`/`.upload-page`；task_6 改 `.upload-extra-row`）；`MetadataEditor.tsx`/`EditSubmission.tsx` 也使用 Field group。
- 测试（21 文件）：`tests/frontend.test.tsx`、`tests/college-picker.test.tsx`、`tests/cache-headers.test.ts`、`tests/service-worker.test.ts`、`tests/ai-search.test.ts`、`tests/ai-screening.test.ts`、`tests/search-assist.test.ts` 等 TS；Python 测试在 `tests/python/`（task_5–7 未改 Python）。
- 结果/截图：`R_and_Q/results/资料共享网站-result_1_6.md`（重置）、`资料共享网站-精简版 资料共享网站-result_5_brief.md`、`资料共享网站-精简版 资料共享网站-result_6_brief.md`、`资料共享网站-result_1_7.md`（AI Key 自动启用）、`R_and_Q/results/assets/task5-20261220/`、`task6-20261221/`；旧结果见目录。注意 R_and_Q 会给新建 brief 自动加项目前缀（见 §1 dirty）。
- 发布包：`software/releases/` 旧包保留；当前默认 clean-ui zip 130,229,753B SHA-256 `57620a513fe565696f7e73563d11d9e9c3fa5201ea7d44841b6b124f64fc2d7e`，本轮未重建。

## 5. 验证证据（本交接轮只读重跑最终状态）

- PASS：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`；`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`（无输出）。
- PASS：`node node_modules/vitest/vitest.mjs run` → **Test Files 21 passed (21)，Tests 180 passed (180)**，约 5.7s。
- PASS：`$env:PYTHONDONTWRITEBYTECODE='1'; python -B -m unittest discover -s tests/python -p 'test_*.py'` → **Ran 66 tests，OK (skipped=1)**（1 项可选 Office COM skipped；task_5–7 未改 Python）。
- PASS：最近生产构建（task_7 后）`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → `assets/index-OAJtWYPz.js`（400.30 kB）+ `assets/index-CCuyKgXt.css`；线上二者 SHA-256 与本地一致（见 §2）。
- PASS（本机真实无头 Edge，localhost Wrangler 开发库，非线上/非正式）：task_5 上传页紧凑布局与预览看图层截图；task_6 简介输入框 872px 测量；task_7 仅填无效测试 Key 直接搜索 → loading 后“AI 筛选暂不可用”，网络捕获 ai-candidates + api.deepseek.com/chat/completions。本机测试账号仅用于 localhost 开发库自动创建/提权，未写演示/正式库。
- PASS（线上只读）：`/api/health` 200 demo/D1/KV ok；`/api/public/summary` 200 no-store total=34；首页 `index-OAJtWYPz.js`/`index-CCuyKgXt.css`；线上 JS 含自动保存提示/“保存并启用”/`queryAliases`，不含已删“全部学院”；CSS 含 `minmax(0,1fr) 220px`；`/api/uploader` 默认链接未变。task_6 时另核对线上 SW 为 `chuandeng-v8`。

## 6. 未验证 / 风险 / 待决定

- **真实有效 DeepSeek Key 的线上完整 AI 筛选尚未验证**：task_6 只验证请求消息带别名提示与 ref 映射（假 transport/单测）；task_7 只用无效测试 Key 验证 UI 会进入 loading、发外部请求、错误提示可见。有效 Key 是否让模型按“计网→计算机网络”命中目标、是否超时/账单问题需用户实测或经明确授权后验证；切勿读取/回显用户 Key 或提交密钥。
- 若用户仍反馈没有 AI 区域：先确认加载到新入口 `index-OAJtWYPz.js`（刷新/关页重开让 SW 更新；Cloudflare 边缘 HTML 有短暂缓存）；再确认 AI 设置里已填 Key（旧页面需重新填，内存 Key 刷新即清空）并看到“已填写；点击搜索会自动保存并启用 AI 筛选”或已勾选“启用 AI 筛选”；看 Network 是否有 `/api/materials/ai-candidates` 与 `api.deepseek.com/chat/completions`；若出现“AI 筛选暂不可用”按提示检查 Key/余额/模型网络。不要重新引入把 Key 写 localStorage 或经 Worker 转发 Key。
- 正式站发布未做、未授权；正式 D1/KV/R2 未核对；发布前仍需备份/迁移确认/生产 URL/签名/部署验收，不要自动触碰。
- 演示 D1 已被外部导入为 34 条 published 的资料集，会继续变化；其中数据仅演示。演示库重置备份只在本机归档，勿提交。R_and_Q 自动改名/解压目录为 dirty 外部变动，勿回退；新结果实际带前缀。
- AI 搜索边界不变：候选池最多 400、送审最多 60、最多采纳 20；无 embedding/FTS/向量语义召回，AI 可能漏选/误判；候选超上限可能漏召回。官方 DeepSeek 一手 BYOK、Key 只在页面内存；首选网关上传助手与网页 AI 分离。
- OCR 仅 ZIP 内有限图片/扫描 PDF；Office COM 可选 skipped；上传助手 exe 未签名/SmartScreen 可能存在；上传助手本机配置/DPAPI Key 与演示数据不要提交。
- 工具环境：pnpm 不在 PATH，用 `node node_modules/...`；Wrangler 用 `node node_modules/wrangler/bin/wrangler.js`，演示只带 `-c wrangler.demo.jsonc`；Python 3.14.7。`.tmp`/`.wrangler` gitignored。`scripts/seed.mjs --remote` 写死正式库不可用于演示。

## 7. 推荐下一步

1. 新线程先读本文件 + `docs/AI_ASSIST_DESIGN.md` v0.11，执行 `git status --short --branch`、`git log --oneline -5`、`/api/health`；接受上述外部 dirty 项，不回退、不误提交。
2. 当前无待办，先向用户确认新需求；不要重做已完成功能。若继续质量收尾，优先请用户用有效 Key 在线上验证“计网”AI 筛选并对齐用户反馈，再决定是否调提示词/错误提示；任何正式发布需单独明确授权。
3. 若继续迭代：保持 Key 仅内存/不代理、受控别名白名单、缓存 no-store/SW v8 边界、演示配置分离；改完跑 tsc 两端 + Vitest +（如改 Python）unittest + Vite build，再按需 `deploy -c wrangler.demo.jsonc` 并做线上只读核对、更新设计文档/结果与交接。

## 8. 粘贴给下一线程的提示词

```text
Workspace: D:\资料共享网站
Branch: main
Dirty worktree: yes（仅外部变动：R_and_Q 把 task_5 brief 自动重命名为带项目前缀的未跟踪文件；software/releases/chuandeng-uploader-20261220-clean-ui/ 为未跟踪的解压目录。均不要回退/误提交）
Status: in-progress
Done when: 接手当前状态并处理用户的新需求；截至交接，演示库重置、task_5、task_6、AI Key 自动启用修复均已完成并部署演示，无未完成请求。
Current date: 2026-12-21（Asia/Shanghai）

先读 docs/HANDOFF_2026-12-21_AFTER_TASK6.md 与 docs/AI_ASSIST_DESIGN.md（v0.11），以当前文件/git 为准，不依赖聊天历史。旧 HANDOFF_2026-12-20_AFTER_TASK4.md 及更早 handoff 只作历史。

已完成勿重做：
- 早前 task_1–task_4：受控别名/多学院、默认仓库 xmu-new-materials、榜单已删、ZIP 默认整包、本机 OCR/AI 缓存隔离、上传助手护眼 UI+统一设置+精简状态文案；clean-ui 上传助手包未再改。
- 经授权重置演示 D1（提交 90f0c71）：旧库已备份归档；新 D1 ID 882e5cdd-e2ec-4ccf-a557-110d93bc0426，wrangler.demo.jsonc 已更新；演示库后来外部导入为 34 条 published（本轮不再写库）。
- task_5（8e32f56）：API/公开摘要/课程页/SW 缓存修复防旧内容；Field group 修复学院多选 label 误删；AI 不确定学院候选默认未选中、手选清除候选；ZoomableImage 预览图点击放大（详情/搜索/课程/我的/审核/编辑/上传）；上传页文案精简+紧凑排版（简介预览并排）。
- task_6（869738c）：AI 筛选消息带 queryAliases（计网→计算机网络）与系统提示简称说明；搜索页删除学院下拉及 college 请求参数并删 CollegePicker.tsx（后端学院过滤保留）；上传页简介框加宽（.upload-extra-row 1fr 220px，本地实测 872px）。
- 后续修复（9d66ac6）：填 Key 后直接搜索/回车自动保存并启用 AI，旧按钮改“保存并启用”，草稿提示“已填写；点击搜索会自动保存并启用 AI 筛选”。Key 仍只存页面内存，不写存储不发 Worker。

当前演示：
- 仅演示站 https://chuangdeng.xyz（wrangler.demo.jsonc，Worker chuangdeng-demo / D1 chuwang-demo-db / KV d703d4c767804ca3bf35d7624b986d2a / R2 chuangdeng-demo-downloads / environment demo）。
- 当前演示 Worker 版本 5a6256fb-ef36-4081-acb0-a80e76e239fa；前端 assets/index-OAJtWYPz.js（SHA-256 F0761E6B296170CD8E74495FFE5E19DB739C7D5D034CD5646C45BA5990719457）+ assets/index-CCuyKgXt.css；SW chuandeng-v8；默认上传助手链接 ?v=20261220-clean-ui。线上与本地构建哈希已核对一致；/api/health 200 demo/D1/KV ok；/api/public/summary no-store total=34。
- 正式站 chuandeng.xyz、正式 D1 chuandeng/KV/R2 从未由本线程部署/写入；未经明确授权不得 deploy 正式配置、写正式数据或改回生产 SUBMIT_URL。敏感文件（.dev.vars、账号/、R_and_Q/tasks、R_and_Q/.rq、.tmp 等）永不提交/回显。pnpm 不在 PATH，用 node node_modules/...；演示只用 -c wrangler.demo.jsonc。

最终验证（交接轮只读重跑）：
- PASS：node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit 与 -p web/tsconfig.json --noEmit。
- PASS：node node_modules/vitest/vitest.mjs run → 21 文件 180 项全通过。
- PASS：python -B -m unittest discover -s tests/python -p 'test_*.py' → 66 运行 OK（1 可选 Office skipped）。
- PASS：task_7 后 Vite build → assets/index-OAJtWYPz.js + index-CCuyKgXt.css；线上哈希一致。
- PASS（本机无头 Edge + localhost Wrangler 开发库）：task_5 上传紧凑/预览看层截图；task_6 简介框 872px；task_7 仅填无效测试 Key 直接搜索出现“正在用 AI 筛选资料…”→发 /api/materials/ai-candidates 与 https://api.deepseek.com/chat/completions →约 250ms 后因测试 Key 无效显示“AI 筛选暂不可用”。

未验证/边界：
- 未用真实有效 DeepSeek Key 做线上付费筛选实测（未读用户 Key）；计网别名提示/自动启用流程用单测+无效测试 Key 真实请求验证，有效 Key 是否命中目标需用户确认或授权后验证。
- 若用户说仍无 AI 区：核对新 bundle index-OAJtWYPz.js 是否加载、是否重新填 Key（刷新即清内存）、是否见“已填写…”/启用勾选、Network 是否发上述两请求；不要改回持久化 Key 或 Worker 代转。
- Cloudflare 边缘 HTML 部署后短暂旧缓存，数秒~数十秒自动更新。
- 无 embedding/FTS；AI 池≤400/送审≤60/采纳≤20可能漏召回；OCR 仅 ZIP 内有限图片/扫描 PDF；Office COM 可选 skipped；上传助手 exe 未签名。
- 无待办时先向用户确认新需求，不重做已完成功能，不伪造验证/不擅自正式发布。结果实际文件名带项目前缀（如 资料共享网站-精简版 资料共享网站-result_5_brief.md），目录中未提交的 task_5 改名属外部 R_and_Q 行为。
```
