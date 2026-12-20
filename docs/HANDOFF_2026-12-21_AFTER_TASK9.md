# Handoff：task_9（共享 AI 智筛缓存、找资料页精简、结果按钮整行）之后

> 交接时间：2026-12-21（Asia/Shanghai）
> **Status：in-progress**（项目继续在独立演示环境迭代）
> **Done when：** 下一线程只读当前文件与 git 即可接手后续需求；截至本交接 task_9 已完成并部署演示、无未完成的用户请求。
> **最新设计索引：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.16**。本文件为最新交接；[AFTER_TASK8](HANDOFF_2026-12-21_AFTER_TASK8.md) 及更早文件均只作历史。

## 1. Git 与工作区

- Workspace `D:\资料共享网站`；Branch `main`。
- **task_9 功能提交 `7988791`**（`feat: task_9 AI智筛共享缓存与找资料页精简`，含代码/测试/迁移/帮助与设计 v0.16）；其上是本交接、result_9 精简版与索引链接的文档提交（`git log -1` 为 HEAD）。
- 外部既有改动勿回退/误提交：`R_and_Q/results/` 中 task_5 旧 brief 改名产生的删除+未跟踪带项目前缀新文件；`software/releases/chuandeng-uploader-20261220-clean-ui/` 未跟踪旧解压目录。R_and_Q 会自动加项目前缀，task_9 结果实际文件名以 `R_and_Q/results/` 当前为准。
- `.tmp/` 被忽略。本轮 `.tmp/d1-task9/`、`.tmp/wrangler-task9-local.jsonc`、`.tmp/check-task9-ui.mjs`、`.tmp/edge-task9-profile/`、`.tmp/task9-local-*.png`、`.tmp/seed.sql` 都只是本地验证临时物，可清理；未发现残留 task9 workerd/headless Edge。敏感文件 `.dev.vars`、`账号/`、`R_and_Q/tasks/`（任务明确要求时除外）、`.rq`、`.tmp` 永不提交/回显。`pnpm` 不在 PATH，用 `node node_modules/...`。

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
- 结果：`R_and_Q/results/` 下唯一新增的精简版 task_9 brief（文件名以实际为准）。

## 4. 验证（本线程实际执行）

- **PASS**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`、`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`。
- **PASS**：`node node_modules/vitest/vitest.mjs run` → **25 文件 204 项全部通过**。全部模型为假 transport/假 rerank；不含真实 DeepSeek/Workers AI 调用。新测试覆盖键规范化/硬筛选区分、结果清洗与上限、同键覆盖一行/空结果/下架过滤/D1 故障降级、Worker 缓存优先不扣次数与显式 refresh、BYOK 回存忽略伪造快照/未发布与非法请求拒绝；前端覆盖 B 未启用看缓存及提示、已启用 Worker/DeepSeek 命中不自动调用、主动重筛带 refresh/绕过内存缓存、失败保留旧结果、回存只 id/理由不含 Key、布局 CSS。
- **PASS**：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → JS `assets/index-4TgustwO.js` 402,398B SHA-256 `34B8760C686AE4589666DB849CC1D9BD460FCEDB5D3692F100C7D49B6457BE03`；CSS `assets/index-B8RvBvRc.css` 57,439B SHA-256 `74433F66BFA96BB45A79AD2F1BEEA0CAE9840254E9923137C88D988630437EC5`。
- **PASS 隔离本地真实 SQLite/Worker**：`.tmp/d1-task9` 应用全部 18 迁移并导入 dev seed；用 dev auth 两个会话走真实 HTTP+SQL：未登录 401；B 未命中→A 回存→B 全角空白归一命中同结果/同日期；非法/未知 id 处理；B 覆盖后 A 读到新理由且 `COUNT(*)=1`；不同硬筛选不复用；`POST /api/materials/ai-screen` 命中已存 BYOK 结果返回 `cached:true`，未进入模型/额度路径（临时本地配置无 AI binding）。临时配置/种子/数据均只在 `.tmp`，未改远程。
- **PASS 隔离本地 Headless Edge**：本地渲染真实页面，桌面视口 1414px 时 tabs x=127/w=1160/h=46，两按钮各 w=579/h=44，font15/weight600/flexGrow1；390px 时 tabs w=358，两按钮各 w=178/h=44；分类/链接形式元素不渲染；未启用 AI 的缓存结果、「此前结果」、北京时间日期、重筛按钮可见；页面选择 Worker AI 且命中缓存时无自动加载、旧结果与日期保留。临时 Edge 已退出，无残留。
- **PASS 演示部署/只读**：仅 `d1 migrations apply DB --remote -c wrangler.demo.jsonc -y` 把 0018 应用到演示 D1（ID `882e5cdd-e2ec-4ccf-a557-110d93bc0426`），无待迁移，`ai_screen_cache` 初始 0 行、未写资料；仅 `deploy -c wrangler.demo.jsonc`，**Worker 最终版本 `afcaaa54-fb29-4157-b7b3-2979e0726e52`**。线上 `/api/health` ok/demo/D1/KV ok；`/api/public/summary` 200/no-store/total=34；首页引用新 JS/CSS，线上下载逐字节与本机一致；`/api/uploader` 仍 `?v=20261221-d-temp`；未登录 GET/POST 新缓存接口及 Worker ai-screen 均 401、no-store。正式站/正式 D1/KV/R2/上传助手/R2 未触碰。

## 5. 未验证 / 风险 / 待决定

- **未用真实有效 DeepSeek Key 或真实登录会话在演示站触发真实模型的 AI 智筛/重筛**：新流程的真实模型输出、真实回存、实际 Workers AI 调用/预算消耗/延迟未线上端到端验收；不要宣称真实模型效果已验收。所有模型请求均假 transport/假 rerank，真实 D1/API/浏览器验证只覆盖缓存、存储与 UI 状态。
- 演示缓存表目前空（无真实登录触发）；首次真实使用者将按原逻辑调用模型成功后写入。演示数据 34 条未改。
- 缓存无 TTL、按设计可能过时，靠产生日期与用户主动重筛；同键仅最新一版，不存历史。规范化把 ASCII 大小写等价，其他 Unicode 大小写/极其罕见空白可能多分键但不会错配硬筛选。
- **BYOK 共享缓存信任边界**：DeepSeek 结果由浏览器自己的模型产生后回存，服务端仅校验结构、清洗、条数/仍已发布，无法验证确为模型真实输出；登录用户理论上可手工构造合法格式的公开资料摘要污染共享缓存。若后续要求更强防污染，可评估仅服务端 Worker 结果入共享缓存或额外签名/限流，但需用户确认产品取舍；勿误称已具备服务端真实性验证。
- 本轮未重跑 Python/未重建上传助手或发布包（未改其代码/README）。旧 task_7/8 边界仍有效。

## 6. 推荐下一步

1. 当前无待办，先向用户确认新需求；不要重做 task_9 或 task_7/8。
2. 可建议用户用两个真实登录账号在 https://chuangdeng.xyz 验证：A 用有效通道搜“大物”得到新结果；B（不启用 AI）搜“大物”应直接看到 A 的结果、产生日期/此前结果及重筛按钮；B 启用 AI 再搜仍先显示旧结果，点「重新 AI 智筛」后才真正请求模型并覆盖。观察演示 `ai_screen_cache` 是否只有相应查询键的最近一行；但未经用户真实操作/Key 不要伪造该实测。
3. 后续改动沿用：改源码→两端 tsc+Vitest（涉及 UI 可本地真实 D1/浏览器）→Vite build→仅 demo 迁移/deploy→只读核线上哈希。任何正式发布/写正式数据/生产 SUBMIT_URL 需明确授权。
