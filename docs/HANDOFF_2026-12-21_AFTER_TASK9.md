# Handoff：task_9（共享 AI 智筛缓存、找资料页精简、结果按钮整行）之后

> 交接时间：2026-12-21（Asia/Shanghai）；**最后更新：2026-12-22 20:36（Asia/Shanghai，只读复核，不重跑测试）**
> **Status：in-progress**（项目继续在独立演示环境迭代）
> **Done when：** 下一线程只读当前文件与 git 即可接手；task_9 已完成并部署演示，无待修代码任务；唯一开放决策是用户是否明确授权“演示内容最终迁移到正式站”以及选保留合并还是整体替换（目前未授权、正式资源未动）。
> **最新设计索引：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.16**。本文件为最新交接；[AFTER_TASK8](HANDOFF_2026-12-21_AFTER_TASK8.md) 及更早文件均只作历史。

## 1. Git 与工作区

- Workspace `D:\资料共享网站`；Branch `main`。
- **HEAD `06bcfce`**（`docs: 添加 task_9 精简结果与交接`）；**task_9 功能提交 `7988791`**（`feat: task_9 AI智筛共享缓存与找资料页精简`，含代码/测试/迁移/帮助与设计 v0.16）；再向前是 `9a934bf`、`fb43dd1`、`188fc88`、`93dc69b`。代码自 task_9 提交后无新改动。
- **2026-12-22 20:34 只读 `git status`：工作区有外部改动，均不是本线程所为，勿回退、勿误暂存/提交：**
  - `R_and_Q/results/` 自动加项目前缀现已覆盖 task_5 与 task_9：`精简版 资料共享网站-result_5_brief.md`、`精简版 资料共享网站-result_9_brief.md` 两个**已跟踪旧路径显示删除**；新增未跟踪 `资料共享网站-精简版 资料共享网站-result_5_brief.md`、`资料共享网站-精简版 资料共享网站-result_9_brief.md`。**task_9 结果实际在工作区根下 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_9_brief.md`**；HEAD 仍跟踪旧文件名，文档里未加前缀的旧链接在工作区会失效。
  - `software/releases/` 的 7 个已跟踪旧 zip 在工作区显示删除：`chuandeng-uploader-20261217-ai-preview.zip`、`...20261220-ai-archive-digest.zip`、`...20261220-ai-multicollege.zip`、`...20261220-ai-split-search.zip`、`...20261220-clean-ui.zip`、`...20261220-eye-care-settings.zip`、`...20261220-ocr-cache.zip`。当前文件系统仅保留已跟踪的 `...20261221-d-temp.zip`、`...20261221-friendly-desc.zip` 和未跟踪解压目录 `software/releases/chuandeng-uploader-20261221-d-temp/`；上一版未跟踪旧 clean-ui 目录已不在。不要据此重打包、恢复或暂存，除非用户明确要求。
- `.tmp/` 被忽略。12-21 验证用的 `.tmp/d1-task9/`、`.tmp/wrangler-task9-local.jsonc`、`.tmp/check-task9-ui.mjs`、`.tmp/edge-task9-profile/`、`.tmp/task9-local-*.png`、`.tmp/seed.sql` 是临时物，可清理；当时确认无残留 task9 workerd/headless Edge。敏感文件 `.dev.vars`、`账号/`、`R_and_Q/tasks/`（任务明确要求时除外）、`.rq`、`.tmp` 永不提交/回显。`pnpm` 不在 PATH，用 `node node_modules/...`；演示命令只带 `-c wrangler.demo.jsonc`。

## 2. task_9 已完成内容

1. **找资料页不再显示资料分类（全部/笔记/试卷/课件…）和链接形式（全部/Release/仓库/其他链接）按钮**。关键词/排序/最近搜索/结果卡片徽标保留；旧 URL 与后端的 `type`/`form` 硬筛选仍兼容，并参与 AI 缓存键，防止隐藏筛选串结果。
2. **AI 智筛共享缓存（D1）**：
   - 新迁移 `migrations/0018_ai_screen_cache.sql` 建 `ai_screen_cache`（`cache_key` 主键等）；模块 `shared/ai-screen-cache.ts` 负责规范化与键、`src/ai/screen-cache.ts` 负责读写/清洗/回填。键=查询规范化（NFKC、全半角、大小写、空白）+ 硬筛选；不含用户、Key、通道、排序/页码。
   - **每个同键只保留最近一次成功结果**（upsert 一行，不存历史）；合法 0 条也缓存。只存命中资料 `id + 清洗后理由`（≤20，理由≤80）与计数，不存资料快照/原文/Key/原始回答。`provider/model/generated_at` 服务端记录；读时只回填当前 `published`，下架不露出；原文有命中但全部下架按未命中。读写失败只降级，不阻断原词或本次 AI。
   - 新接口：`GET /api/materials/ai-screen/cache` 登录只读、不耗额度；`POST /api/materials/ai-screen/cache` 仅供 DeepSeek BYOK 成功后回存，服务端丢弃未知/未发布项、清洗理由、固定 provider/model/mode/时间，不接受客户端伪造快照或 Key（结构/上限/无有效命中等 400；表不可用 503）。
   - Worker `POST /api/materials/ai-screen` 默认缓存优先：命中直接返回 `cached:true`，在读每日次数/Neurons 预算之前，不调用模型；只有 `refresh:true` 才重新召回/精排并在成功后覆盖，失败不覆盖旧缓存；空候选也保存合法空结果。
   - **前端行为**：登录且有 q 就查缓存，与 AI 是否启用/通道无关。命中时自动切到 AI 视图，显示「此前结果」、产生日期（固定北京时间 `YYYY-MM-DD HH:mm`）、原通道、可重筛；B 未启用时重筛只展开设置提示（若已有 Key 草稿/可用 Key/已选通道则直接启用重筛）。启用 AI 且命中不自动运行；未命中且 AI 就绪沿用自动流程，DeepSeek 成功后回存。主动重筛：Worker 带 `refresh:true`；DeepSeek 传 `bypassCache:true` 绕过本页 10 分钟内存缓存真实重试。重筛失败旧缓存仍显示并告警。切通道/清 Key/停用/退出只清本页 Key 和本次运行态，不清共享此前结果；迟到响应仍按查询/账号/令牌作废。
3. **结果双按钮整行**：`web/src/styles.css` `.ai-result-tabs` 宽 100%、`display:flex`；按钮 `flex:1 1 0`、最小高 44px、内边距 10×16px、15px/600；「原词搜索」「AI智筛」等分一行并适配窄屏。旧 `type-tabs`/`form-tabs` CSS 可留作历史，JSX 已不渲染。

## 3. 关键文件

- 缓存/API：`migrations/0018_ai_screen_cache.sql`、`shared/ai-screen-cache.ts`、`shared/ai-screening.ts`（新增 `normalizeAiSearchQuery`、`sanitizeAiReason`、`AiScreenResult` 等）、`src/ai/screen-cache.ts`、`src/api/materials.ts`、`src/index.ts`。
- 前端：`web/src/pages/Search.tsx`、`web/src/lib/ai-search.ts`（`bypassCache`）、`web/src/styles.css`。
- 测试：`tests/ai-screen-cache.test.ts`（7）、`tests/search-layout.test.ts`（1）、`tests/frontend.test.tsx`（57，净增 3 个新场景，另更新旧断言以符合缓存保留/按钮移除）。
- 文档：`docs/AI_ASSIST_DESIGN.md` v0.16、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md`（只改仓库帮助文档，未重建上传助手包）。
- 结果：12-21 只新增一份精简版 task_9 brief；外部 R_and_Q 现已把工作区实际文件改名为 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_9_brief.md`（未跟踪），Git HEAD 仍记录原路径 `精简版 资料共享网站-result_9_brief.md`。不要另写第二份结果，不要在未经要求时提交外部改名。

## 4. 验证（本线程实际执行）

- **PASS**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`、`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`。
- **PASS**：`node node_modules/vitest/vitest.mjs run` → **25 文件 204 项全部通过**。全部模型为假 transport/假 rerank；不含真实 DeepSeek/Workers AI 调用。新测试覆盖键规范化/硬筛选区分、结果清洗与上限、同键覆盖一行/空结果/下架过滤/D1 故障降级、Worker 缓存优先不扣次数与显式 refresh、BYOK 回存忽略伪造快照/未发布与非法请求拒绝；前端覆盖 B 未启用看缓存及提示、已启用 Worker/DeepSeek 命中不自动调用、主动重筛带 refresh/绕过内存缓存、失败保留旧结果、回存只 id/理由不含 Key、布局 CSS。
- **PASS**：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → JS `assets/index-4TgustwO.js` 402,398B SHA-256 `34B8760C686AE4589666DB849CC1D9BD460FCEDB5D3692F100C7D49B6457BE03`；CSS `assets/index-B8RvBvRc.css` 57,439B SHA-256 `74433F66BFA96BB45A79AD2F1BEEA0CAE9840254E9923137C88D988630437EC5`。
- **PASS 隔离本地真实 SQLite/Worker**：`.tmp/d1-task9` 应用全部 18 迁移并导入 dev seed；用 dev auth 两个会话走真实 HTTP+SQL：未登录 401；B 未命中→A 回存→B 全角空白归一命中同结果/同日期；非法/未知 id 处理；B 覆盖后 A 读到新理由且 `COUNT(*)=1`；不同硬筛选不复用；`POST /api/materials/ai-screen` 命中已存 BYOK 结果返回 `cached:true`，未进入模型/额度路径（临时本地配置无 AI binding）。临时配置/种子/数据均只在 `.tmp`，未改远程。
- **PASS 隔离本地 Headless Edge**：本地渲染真实页面，桌面视口 1414px 时 tabs x=127/w=1160/h=46，两按钮各 w=579/h=44，font15/weight600/flexGrow1；390px 时 tabs w=358，两按钮各 w=178/h=44；分类/链接形式元素不渲染；未启用 AI 的缓存结果、「此前结果」、北京时间日期、重筛按钮可见；页面选择 Worker AI 且命中缓存时无自动加载、旧结果与日期保留。临时 Edge 已退出，无残留。
- **PASS 演示部署/只读**：仅 `d1 migrations apply DB --remote -c wrangler.demo.jsonc -y` 把 0018 应用到演示 D1（ID `882e5cdd-e2ec-4ccf-a557-110d93bc0426`），无待迁移，`ai_screen_cache` 初始 0 行、未写资料；仅 `deploy -c wrangler.demo.jsonc`，**Worker 最终版本 `afcaaa54-fb29-4157-b7b3-2979e0726e52`**。线上 `/api/health` ok/demo/D1/KV ok；`/api/public/summary` 200/no-store/total=34；首页引用新 JS/CSS，线上下载逐字节与本机一致；`/api/uploader` 仍 `?v=20261221-d-temp`；未登录 GET/POST 新缓存接口及 Worker ai-screen 均 401、no-store。正式站/正式 D1/KV/R2/上传助手/R2 未触碰。
- **只读复核（2026-12-22 20:34–20:36，仅 HTTP/配置/部署列表，不重跑自动化、不查远程 D1 表）**：`git log` 仍到 `06bcfce`；工作区仅上列外部变动。演示站 `GET https://chuangdeng.xyz/api/health` → 200、ok=true/environment=demo/D1 ok/KV ok；`/api/public/summary` → 200、`cache-control:no-store`、**`total=82`**（旧交接部署时为 34；当前公开类型计数 collection 75、textbook 2、teacher_slides 2、exam_notes 2、other 1），说明交接后演示内容已被外部新增，不是本线程写入，也不代表正式数据；`/api/uploader` 仍 `?v=20261221-d-temp`；首页仍引用 `assets/index-4TgustwO.js` / `assets/index-B8RvBvRc.css`；`wrangler deployments list -c wrangler.demo.jsonc` 最新 100% 仍为 `afcaaa54-fb29-4157-b7b3-2979e0726e52`。本轮未重测正式站，也未验证 task_9 新缓存线上真实写入。

## 5. 未验证 / 风险 / 待决定

- **未用真实有效 DeepSeek Key 或真实登录会话在演示站触发真实模型的 AI 智筛/重筛**：新流程的真实模型输出、真实回存、实际 Workers AI 调用/预算消耗/延迟未线上端到端验收；不要宣称真实模型效果已验收。12-21 自动化/本地验证的模型请求均为假 transport/假 rerank，真实本地 D1/API/浏览器只覆盖缓存、存储与 UI 状态。
- **演示现状应以 12-22 只读探测为准**：公开 `summary.total=82`，不再是最初部署时的 34；本线程没有写演示数据，也未直接查询演示 D1 `ai_screen_cache`/`ai_usage_daily` 当前行数，缓存与预算现状未知；迁移前须另行只读盘点实际业务表，不能只凭公开 summary 下结论。
- 缓存无 TTL、按设计可能过时，靠产生日期与用户主动重筛；同键仅最新一版，不存历史。规范化把 ASCII 大小写等价，其他 Unicode 大小写/极其罕见空白可能多分键但不会错配硬筛选。
- **BYOK 共享缓存信任边界**：DeepSeek 结果由浏览器自己的模型产生后回存，服务端仅校验结构、清洗、条数/仍已发布，无法验证确为模型真实输出；登录用户理论上可手工构造合法格式的公开资料摘要污染共享缓存。若后续要求更强防污染，可评估仅服务端 Worker 结果入共享缓存或额外签名/限流，但需用户确认产品取舍；勿误称已具备服务端真实性验证。
- 本轮未重跑 Python/未重建上传助手或发布包（未改其代码/README）。旧 task_7/8 边界仍有效。

## 6. 会话末尾问答结论（无代码、配置或数据变更）

- **为什么 DeepSeek 主动重筛绕过本页内存缓存？** 是刻意设计。浏览器 `screenSearchCandidates` 对同一模型/端点/提示词/查询/候选画像有 10 分钟内存命中；若不跳过，点「重新 AI 智筛」只会拿回旧匹配，却可能刷新日期/共享缓存，名不副实。`Search.tsx` 仅对用户主动重筛传 `bypassCache: refresh`，自动筛选仍用本页缓存，成功后仍写回；主动 DeepSeek 调用会按官方规则消耗用户自己的额度。共享缓存命中时不会自动调用。
- **Worker AI 主动重筛绕过本页缓存吗？** 浏览器 10 分钟 `screeningCache` 只用于 DeepSeek 直连，Worker AI 没有“本页结果缓存”；其结果缓存在服务端 D1。Worker 自动请求默认缓存优先；主动重筛在请求体带 `refresh:true`，服务端跳过 `ai_screen_cache` 的旧结果返回并重新召回/GLM 精排，成功后覆盖。已算好的 D1 文档 embedding 缓存仍可复用；重筛仍消耗每用户次数与 Neurons；失败保留旧结果。
- **能否最终把演示站全部开发和上传内容迁到正式 chuandeng.xyz？** 已向用户回答：技术上可以，同一套代码，但建议作为独立受控上线迁移，不能把 demo 配置直接切正式。已说明需迁 D1 业务数据（先备份、迁移、按正式现状选择合并/替换，不带测试账号/会话/临时缓存）、R2 上传助手与预览等对象、正式自己的 secrets/bindings、正式上传助手（当前 [software/README.md](../software/README.md) 明示仍是指向演示站的测试包）及上线验收。学术文件本体主要在外部 GitHub Release，不在站内；迁移索引后外链必须长期可用。**用户只是询问可行性，尚未下达迁移指令，也未选择保留合并或整体替换；正式环境未做任何读写。**

## 7. 推荐下一步

1. 当前无待办代码任务；不要重做 task_9 或 task_7/8，也不要因为工作区出现外部改名/删旧 zip 就回退、重打包或误提交。
2. **等待用户明确下一步。** 若用户要求正式上线迁移，先请其明确授权正式站操作并确认“保留正式现有数据并合并”还是“允许用演示数据整体替换”，然后才可做正式环境只读盘点/备份/迁移方案；未获明确授权前，不得部署正式配置、写正式 D1/KV/R2、改生产上传 `SUBMIT_URL` 或发布正式上传助手。
3. 若仅继续演示功能迭代：改源码→两端 tsc+Vitest（涉及 UI 可本地真实 D1/浏览器）→Vite build→仅 `-c wrangler.demo.jsonc` 迁移/deploy→只读核线上哈希。仍建议用户在演示站用两个真实账号/有效 Key 做真实模型与缓存验收；未经用户操作不要伪造实测。

## 8. 粘贴给新线程的精简提示词

```text
Workspace: D:\资料共享网站；Branch: main；Status: in-progress；Current date: 2026-12-22（Asia/Shanghai）
先读 docs/HANDOFF_2026-12-21_AFTER_TASK9.md（最后更新 12-22）与 docs/AI_ASSIST_DESIGN.md v0.16，以当前文件/git 为准；AFTER_TASK8 及更早只看历史。
HEAD 06bcfce（文档/交接）；task_9 功能提交 7988791，已完成并部署演示，勿重做 task_1～task_9。
已完成 task_9：找资料页不再显示资料分类/链接形式按钮；AI智筛 D1 共享缓存按“规范化查询+硬筛选”每键只留最新成功结果（覆盖、无历史、合法空结果也存；只存 id/理由/计数，读取回填已发布资料）；登录用户即使未启用 AI 也先看此前结果+北京时间产生日期+重新 AI 智筛；已启用命中不自动调用；主动重筛 Worker 带 refresh:true，DeepSeek 带 bypassCache:true；失败保留旧结果；两按钮占满整行（高44px）。设计/帮助 v0.16 已更新。
验证（12-21，12-22 未重跑）：Worker/Web tsc PASS；Vitest 25文件204项 PASS；Vite JS assets/index-4TgustwO.js（402398B，SHA256 34B8760C…7BE03）、CSS assets/index-B8RvBvRc.css（57439B，SHA256 74433F66…37EC5）；隔离本地真实 D1/API/Headless Edge 验证缓存/布局。未用真实有效 Key/演示真实登录跑新缓存全流程，别宣称真实模型验收。
演示（仅 https://chuangdeng.xyz，wrangler.demo.jsonc）：Worker 100% 版本 afcaaa54-fb29-4157-b7b3-2979e0726e52；0018 已应用演示 D1；12-22 20:34 只读 /api/health ok/demo/D1/KV ok；/api/public/summary 200 no-store total=82（旧交接34，现为外部新增，本线程未写），/api/uploader 仍 ?v=20261221-d-temp，首页仍上述 JS/CSS。远程缓存/预算现状未查。
工作区有外部变动，勿回退/误提交：R_and_Q 已把 task5/task9 brief 改成带项目前缀新名（R_and_Q/results/资料共享网站-精简版 资料共享网站-result_9_brief.md 未跟踪；旧未加前缀跟踪路径显示删除）；software/releases 多个旧 zip 跟踪项被外部删除，现只保留 d-temp/friendly-desc zip 并出现未跟踪 d-temp 解压目录。只暂存自己的改动。敏感文件 .dev.vars、账号/、R_and_Q/tasks（除非明确要求）、.rq、.tmp 永不提交/回显；pnpm 不在 PATH，用 node node_modules/...。
用户末尾仅问了两类问题（已答，无新改动）：DeepSeek 主动重筛有意绕过本页10分钟内存缓存；Worker AI 无本页结果缓存，主动 refresh:true 绕过服务端 D1 结果缓存仍耗额度。用户还问能否最后把测试站全部开发/上传内容迁到正式 chuandeng.xyz：回答可以、需受控迁移（备份正式 D1→迁代码/迁移→按合并或替换导入业务数据→复制 R2→正式上传助手/密钥配置→验收）。正式站/正式 D1/KV/R2 从未由本线程触碰；当前没有正式迁移授权，也未决定保留合并或整体替换。
下一步：先向用户确认是否授权正式迁移及方式；未获明确授权不部署正式配置、不写正式数据、不改生产 SUBMIT_URL；若继续演示迭代沿用 tsc+Vitest+Vite+仅 demo。不得假称正式已迁移或真实模型已测。
```
