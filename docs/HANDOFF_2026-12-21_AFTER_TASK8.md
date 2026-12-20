# Handoff：task_7、task_8 与上传助手 D 盘临时目录之后的最新现场

> 交接时间：2026-12-21 02:20（Asia/Shanghai）
> **Status：in-progress**（项目继续在独立演示环境迭代）
> **Done when：** 下一线程只读当前文件与 git 即可重建现场并接手后续需求；截至本交接，task_7、task_8、上传助手临时目录改存 D 盘均已完成并部署演示，无未完成的用户请求。
> **最新权威索引：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.15**（含 task_7、task_8、D 盘临时目录记录）。本文件为最新交接；[HANDOFF_2026-12-21_AFTER_TASK6.md](HANDOFF_2026-12-21_AFTER_TASK6.md) 已标 done，更早 handoff 仅历史。

## 1. 工作区与 Git（Verified 2026-12-21 02:20）

- Workspace `D:\资料共享网站`；Branch `main`；HEAD **`fb43dd1`**（`feat: 上传助手临时文件优先存 D 盘`）。
- 本轮提交链：`e0dbc2b` 曾新增硅基流动免费 BYOK 通道（已被 task_7 替换）→ `93dc69b` task_7 → `188fc88` task_8 → `fb43dd1` D 盘临时目录（含更新后的默认发布包）。
- **工作区除以下外部既有变动外干净，勿回退/误提交**：
  - `D R_and_Q/results/精简版 资料共享网站-result_5_brief.md` 与 `?? R_and_Q/results/资料共享网站-精简版 资料共享网站-result_5_brief.md`：R_and_Q 自动改名前缀。
  - `?? software/releases/chuandeng-uploader-20261220-clean-ui/`：外部旧 clean-ui 解压目录，未跟踪。
- `.tmp/`、`.wrangler/`、`web/dist/` 等 gitignored；`.tmp/uploader-build-task8*`、`.tmp/uploader-dist-task8*` 是本次构建/验证中间物，可按需清理。`D:\ChuandengUploader\temp` 已创建且验证后为空。
- 本轮未留下 workerd 或上传助手进程；系统仍有 msedge/msedgewebview2（非本线程启动，勿擅杀）。`.dev.vars`、`账号/`、`R_and_Q/tasks/`、`R_and_Q/.rq/`、`.tmp/` 敏感/临时，永不提交/回显；`R_and_Q/tasks` 只在用户明确要求时读取。`pnpm` 不在 PATH，用 `node node_modules/...`。

## 2. 演示环境（只读复核于交接时）

- 唯一演示站 **https://chuangdeng.xyz**，配置 `wrangler.demo.jsonc`：Worker `chuangdeng-demo`、D1 `chuwang-demo-db`（ID `882e5cdd-e2ec-4ccf-a557-110d93bc0426`）、KV `d703d4c767804ca3bf35d7624b986d2a`、R2 `chuangdeng-demo-downloads`、`ENVIRONMENT=demo`、`env.AI` binding 已启用。
- **演示 Worker 最终版本 `1ace2f15-dc7f-4b1c-b67a-5f3c523a91d5`**；线上 `/api/health` ok=true/environment=demo/D1 ok/KV ok；`/api/public/summary` 200、`Cache-Control:no-store`、`total=34`。
- 前端入口 **`assets/index-CV25vVfQ.js`**（398,831B，SHA-256 `C2BAC8399D87CEF362938F185598A3541CC597FBF9E5CEDEF7F1EF181BABBC95`）、**`assets/index-Bakn09D7.css`**（57,084B，SHA-256 `DD7290273B7BC3D66C0DF0A9181B738747BEA18DC82AEEB6844A02FEC9F2583D`），线上与本地 `web/dist` 一致；SW 仍 `chuandeng-v8`。
- 默认上传助手：`/api/uploader` 返回 **`/downloads/chuandeng-uploader.zip?v=20261221-d-temp`**；R2 key `uploader/chuandeng-uploader-20261221-d-temp.zip`；HEAD 200、length 130232308、ETag/MD5 `17a1a64437b08345c512c35badee491a` 与本地一致、Range 首 32 字节为 ZIP 头。旧 `friendly-desc.zip`、`clean-ui.zip` 等历史包仍在 releases，不覆盖不回退。
- 演示 D1 仅应用新增量迁移 `0017_ai_recall.sql`（新表 `material_embeddings`、`ai_usage_daily`），published 仍 34、未改资料数据；新表在交接时无运行写入（完整 AI 筛未经真实登录触发，见 §6）。演示数据由外部导入、仅演示，不要擅自重置/写库。
- **正式站 `https://chuandeng.xyz`、正式 D1 `chuandeng`、正式 KV/R2 从未由本线程部署/写入**；`wrangler.jsonc` 源码仅同步增加 `ai.binding=AI`，未部署生产配置。未获明确授权不得 deploy 正式配置/改回生产 SUBMIT_URL/触碰正式资源。

## 3. 已完成，勿重做

- **更早 task_1–task_6**：受控别名/多学院/默认仓库 `xmu-new-materials`、榜单下线、ZIP 默认整包、本机 OCR/AI 缓存隔离、上传助手晨雾绿 UI/统一设置、演示 D1 重置、缓存 no-store/SW v8、ZoomableImage、AI 简称提示、Key 自动启用等，详见历史文档/结果；task_5/6 的“自定义学院下拉/别名补充独立结果/60条旧候选”等已被后续替换。
- **task_7（`93dc69b`，结果 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_7_brief.md`）**
  - 删除硅基流动全部代码/配置/文案/测试和 CSP 来源；搜索页通道改为 `DeepSeek 官方`（默认、自带 Key、仅本页内存）与 `Worker AI`（免费、无需 Key、自动启用）。DeepSeek 主通道请求参数 `thinking:{type:'disabled'}`/白名单/别名提示不变。
  - Worker AI：`env.AI` 绑定；`@cf/zai-org/glm-4.7-flash` 精排（`chat_template_kwargs.enable_thinking:false`、JSON、temperature0.1、max_tokens1400），`@cf/qwen/qwen3-embedding-0.6b` 1024维向量。新同源 `POST /api/materials/ai-screen`（需登录，KV 每用户 30次/24h），不接收用户 AI Key，不调用需付费计划的模型/不自动充值。
  - 零超额花费：D1 `ai_usage_daily` 原子预留+usage结算，硬日预算 **7,500 Neurons < 10,000 免费/天**；预算不可用/耗尽不调用 Worker AI。只对 **Workers Free** 才是绝对无账单；若账号已 Paid/有预付费额度须账号所有者确认计划。
  - 多路召回：`src/ai/recall.ts` + `shared/ai-recall.ts` 对**全部**符合硬筛选的已发布资料做字面/受控别名/语义向量三路召回（不再先取最新400/旧 `pickAiCandidateRows`）；加权 RRF K=60（1.0/0.9/1.15），每路保底靠前8，最终最多 **80** 条送 AI，最多采纳20。资料≤80 全部送审；>80 时才启用语义路，缺失 embedding 按批48最多64批懒补算，缓存 D1 `material_embeddings`（Float32 base64+清洗文本）。语义不可用退化为字面/别名，仍非穷尽。
  - 前端：启用 AI 并搜索后显示 **「原词搜索」「AI智筛」** 两按钮，默认原词，AI 后台运行，点击切换结果/加载/错误/空态互不混排；Key/切通道/退出停用清旧结果。已删除受控别名补充结果 UI/effect/API、`src/db/related-search.ts`、路由 handler 与旧选候选代码；`curatedAliasTerms` 仅留内部召回/模型提示。文案精简。
- **task_8（`188fc88`，结果 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_8_brief.md`，含 D 盘补记）**
  - `software/uploader/ai_assist.py::_SYSTEM_PROMPT` 按任务给定正文替换（OCR 本机文本防误读/不可信数据/整包概括/六类型/学院白名单），末尾追加 **简介排版补充**：同条简介可用 `\n` 分 2～4 条要点/短段，不空行堆叠/Markdown。字段上限：title 1～50、course_name≤20、college 候选2～4、description 1～250、tags 1～6 且每个2～12；`AI_PROMPT_VERSION="2026-12-21-task8-friendly-description-v1"` 旧缓存失效。
  - Python 常量校验同步（`MAX_TITLE_CHARS=50`、`MAX_COURSE_CHARS=20`、`MAX_COLLEGE_CANDIDATES=4`、`MAX_DESCRIPTION_CHARS=250`、`MAX_TAGS=6`、`MAX_TAG_CHARS=12`）；`_clean_plain` 单行折叠换行；`_clean_description` 保留换行、统一 CRLF、去控制/压缩空白、最多一个空行、截250；课程超长不再截断后误接受；候选超长降级。
  - `shared/ai-metadata.ts` 同步上限/清洗；`web/src/pages/Upload.tsx` 单字标题允许、简介 textarea rows 按换行1～6自动增高；CSS 紧凑简介 `height:auto;min-height:40;max-height:180`；Detail/Review/Admin 仍 `pre-wrap`。API 标题最小长度四处同步 2→1（`src/api/links.ts`、`metadata.ts`、`submission-edit.ts`、`submissions.ts`）。`software/README.md`/帮助/设计 v0.14 已更新。
- **上传助手临时目录改存 D 盘（`fb43dd1`，task_8 同日追加，已并入 result_8 精简版）**
  - 新 `software/uploader/app_temp.py::app_temp_root()`：优先 **`D:\ChuandengUploader\temp`**，每次创建并 mkdtemp 做真实可写探测，失败回退系统 `%TEMP%`；环境变量 `CHUANDENG_TEMP_DIR` 可覆盖。`chuandeng_uploader.py` 拆分 ZIP 调 `expand_pdf_archive(path,temp_parent=app_temp.app_temp_root())`，副本 `D:\ChuandengUploader\temp\chuandeng-archive-<随机>\001-<哈希>.pdf`；批量预览 `chuandeng-preview-<随机>` 同根。默认整包上传仍不落盘解压。清理沿用登记目录，清空（AI空闲）/退出删除。
  - **范围**：单文件 exe 引导器自身运行时 `%TEMP%\_MEI...` 未迁移（应用代码启动前由 PyInstaller 管理，移植性考虑），不与 ZIP 内容混淆。
  - 最新默认包 `software/releases/chuandeng-uploader-20261221-d-temp.zip`（130,232,308B，SHA-256 `3D2884E9190A163C5B3B5DD5947FD353D12B2DE38151C951BB05A22296DAE9AD`，MD5 `17a1a64437b08345c512c35badee491a`）；内含 exe 130,963,806B（SHA-256 `CF0E063F37C6DBCEF4E43C2D44FCB02471875CB08FC0FA05364437A8B36A8B6E`）。`src/downloads.ts::UPLOADER_ARCHIVE_KEY` 与 `src/api/uploader.ts::DEFAULT_UPLOADER_URL` 已切到 d-temp；旧 friendly-desc/clean-ui 等保留。文档 v0.15 已记。

## 4. 关键文件地图

- 权威索引：[docs/AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) v0.15；最新交接本文件；结果在 `R_and_Q/results/`（R_and_Q 会自动加项目前缀，以目录为准）。
- task_7 搜索：`shared/ai-screening.ts`（通道/上限80/Worker类型）、`shared/ai-recall.ts`（召回/RRF/向量编码）、`shared/search-assist.ts`（别名/词法）、`src/ai/recall.ts`、`src/ai/workers-ai.ts`（预算/embedding/GLM）、`src/api/materials.ts`（ai-candidates/ai-screen）、`src/index.ts`（routes/CSP）、`src/env.ts`、`migrations/0017_ai_recall.sql`、`wrangler.demo.jsonc`/`wrangler.jsonc`、`web/src/pages/Search.tsx`、`web/src/lib/ai-search.ts`（仅 DeepSeek BYOK）、`web/src/styles.css`。
- task_8/D 盘：`software/uploader/ai_assist.py`、`app_temp.py`、`chuandeng_uploader.py`、`archive_expand.py`、`shared/ai-metadata.ts`、`web/src/pages/Upload.tsx`、`web/src/styles.css`、四个标题校验 API、`src/downloads.ts`、`src/api/uploader.ts`、`software/README.md`、`docs/help/3-上传助手.md`。
- 构建/测试：`tools/uploader-build/{README.md,build_uploader.py,uploader.spec,hooks/}`（tracked，PyInstaller 6.22.3 可用）；`tests/ai-recall.test.ts`、`tests/workers-ai.test.ts`、`tests/python/test_app_temp.py`、`tests/python/test_archive_expand.py` 等。

## 5. 验证证据（本线程最终实际执行；测试在对应代码提交前，交接时另做只读复核见 §2）

- **PASS**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 与 `... -p web/tsconfig.json --noEmit`（最终代码无输出）。
- **PASS**：`node node_modules/vitest/vitest.mjs run` → **23 文件 193 项全部通过**（task_7 新增召回/Worker AI 测试；task_8 更新预填/标题/元数据边界；无真实网络 AI 调用；`workers-ai.test` 预期 stderr 是故意失败分支日志）。
- **PASS**：`$env:PYTHONDONTWRITEBYTECODE='1'; python -B -m unittest discover -s tests/python -p 'test_*.py'` → **72 项运行 OK，skipped=1**（可选 Office COM）；含 task_8 提示词/上限/多行简介、D-temp 根创建/覆盖/回退/拆分副本落在注入根。全部假 transport；未真实调模型。
- **PASS**：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts` → JS/CSS 见 §2（此轮仅 Worker 下载常量变更，前端哈希稳定）。
- **PASS 冻结包**：`.tmp/uploader-dist-task8-dtemp/传灯上传助手.exe` 启动响应正常；zip `testzip` 无坏、内嵌 exe 哈希=dist、使用说明=`software/README.md`、递归归档清单含 `app_temp`；隔离 APPDATA 下 `--ocr-self-test` 合成中文图 RapidOCR·ONNX 成功 1 行；GUI 标题「传灯 · GitHub 上传助手」、Responding=True，关闭后无残留。
- **PASS D 路径实测（源码）**：`app_temp.app_temp_root()`→`D:\ChuandengUploader\temp`；拆分样本落 `D:\ChuandengUploader\temp\chuandeng-archive-5m2rwnz_\001-651a4fcdba.pdf`，验证后删除随机目录；交接时 D 根存在且空。
- **PASS 真实 Workers AI binding（task_7，临时 demo-only 探针，后已删除并重部署最终版）**：部署后 `env.AI` 实际调用 `qwen3-embedding-0.6b` 查询/文档各返回 `shape:[1,1024]`、有限向量（约1.18s/0.83s）；`GLM-4.7-Flash` 返回合法 JSON 形态内容，usage prompt45/completion17/neurons0.8663（约1.10s），与价目公式一致。独立临时 probe Worker 已删除；主线最终版不含探针。
- **PASS 演示只读**：交接时见 §2；线上未登录 `/api/materials/ai-screen` 401、旧 `/api/materials/related` POST 405（路由已移除，GET 可能落入 `/api/materials/:id` 返回资料不存在）；上传助手新包 HEAD/ETag/Range 一致。

## 6. 未验证 / 风险 / 待决定

- **task_8 新提示词未用真实有效模型实测**：只验证提示词正文/缓存失效/校验/多行清洗与预填；实际模型是否严格按新字数上限、是否主动用换行、OCR/防注入在真实请求的表现尚未验收，需用户用有效 Key 在「AI 填写资料」试跑；未在冻结 exe GUI 实际点击 AI。若模型仍单行长文，代码合法保存不伪造换行。
- **冻结 exe 实际点击拆分 ZIP 写 D 盘未人工端到端**：源码默认路径、单元测试、归档含模块、冻结启动/OCR自检已验证；没有 GUI 自动点选拆分 ZIP 的冻结包测试。异常崩溃/强杀可能遗留随机目录；清空时 AI 仍运行会跳过当次清理，正常退出会清登记目录。`_MEI` 仍在系统临时目录。
- **task_7 完整 `/api/materials/ai-screen` 未用真实登录端到端**：真实绑定直测 + 假 D1/AI 单测覆盖 GLM 参数/usage/预算 SQL；未实际经演示登录触发整套“全库 embedding 补算→D1缓存→预留/结算→返回命中”，`ai_usage_daily`/`material_embeddings` 可能仍空。多路召回仍可能漏（非穷尽、先语义 top+词法融合、首次补算有延迟/额度消耗）；真实 DeepSeek Key 付费流程亦未重测。
- **Cloudflare 费用**：7,500/日应用预算与免费内模型防超支，但仅对 Workers Free 账号绝对无账单；若账号已 Paid/预付费需自行核对。D1/KV/R2 等也有各自免费限制，本轮未超额核对。官方模型清单/额度可调整。
- **边缘缓存**：演示部署后 HTML/API 可能短时旧，重试带随机查询串；已验证最终更新。正式发布未授权，正式站/资源未动。
- **历史文档**：AI 设计文档更早章节/开发者基线仍含旧“标签最多8/24字、6候选、旧搜索方案”等历史描述，以顶部 v0.15 与 task_7/8 新章节为准；不要据此回退。

## 7. 推荐下一步

1. 当前无待办，先向用户确认新需求；不要重做 task_7/task_8/D盘临时目录。可建议用户：下载新版 `?v=20261221-d-temp` 勾选拆分 ZIP，确认副本出现在 `D:\ChuandengUploader\temp\chuandeng-archive-*`；用有效 AI Key 实测新提示词输出与多行简介，再用有效登录观察 Worker AI 搜索与预算表。
2. 若继续改上传助手：改源码→跑 Python/TS→`python tools/uploader-build/build_uploader.py --work-dir .tmp/... --dist-dir .tmp/... --zip software/releases/<新名>.zip`→隔离 APPDATA 启动/离线 OCR 自检→zip 完整/哈希/README 校验→仅上传演示 R2→更新 `UPLOADER_ARCHIVE_KEY` 与 `DEFAULT_UPLOADER_URL`（新版本查询串）→Vite build→仅 `deploy -c wrangler.demo.jsonc`→线上 HEAD/ETag/Range/首页哈希只读核对。新包大文件会进 Git（沿既有发布模式），旧包保留。
3. 若继续改 Worker AI/搜索：保持 Key 仅内存/不代理、Workers AI 只用免费内模型与 D1 预算、演示配置分离；改完两端 tsc+Vitest+必要时 Python→Vite→仅 demo deploy→只读核对；任何正式发布需单独明确授权。结果文件按 R_and_Q 自动前缀后的实际名称处理，勿误提交旧 task5 外部改名/clean-ui 解压目录。

## 8. 粘贴给下一线程的精简提示词

```text
Workspace: D:\资料共享网站
Branch: main
Dirty worktree: yes（仅外部既有：R_and_Q 自动改名的 task_5 brief 删除旧名+未跟踪带项目前缀新名；software/releases/chuandeng-uploader-20261220-clean-ui/ 为未跟踪旧解压目录。均不要回退/误提交）
Status: in-progress
Done when: 下一线程只读当前文件与 git 即可接手后续需求；截至交接无待办，task_7、task_8、上传助手临时目录改存 D 盘均已完成并部署演示
Current date: 2026-12-21（Asia/Shanghai）

先读 docs/HANDOFF_2026-12-21_AFTER_TASK8.md 与 docs/AI_ASSIST_DESIGN.md（v0.15），以当前文件/git 为准；旧 AFTER_TASK6 已 done 仅历史。
HEAD fb43dd1；最近提交 93dc69b task_7、188fc88 task_8、fb43dd1 D 盘临时目录。
已完成勿重做：
- task_7：硅基流动已删；搜索 DeepSeek BYOK 主通道 + Worker AI 免费通道（GLM-4.7-Flash 精排 + qwen3-embedding-0.6b 语义召回；env.AI；全库多路召回/RRF/最多80送审20采纳；D1 embedding 缓存与7500 Neurons日预算；结果双按钮原词搜索/AI智筛；受控别名补充前后端代码已删）。
- task_8：上传助手 _SYSTEM_PROMPT 换新并追加多行简介排版；title1～50/course≤20/学院候选2～4/简介≤250/标签1～6每个2～12；Python/shared/Upload/后端标题最小1同步；AI缓存版本更新。
- D盘临时目录：助手自建 ZIP 拆分副本/预览临时文件优先 D:\ChuandengUploader\temp（可用 CHUANDENG_TEMP_DIR 覆盖），D不可用回退%TEMP%；_MEI 仍系统目录；最新默认发布包 chuandeng-uploader-20261221-d-temp.zip。
演示（仅 https://chuangdeng.xyz，wrangler.demo.jsonc）：Worker 1ace2f15-dc7f-4b1c-b67a-5f3c523a91d5；JS assets/index-CV25vVfQ.js（SHA C2BAC8…BBC95）、CSS assets/index-Bakn09D7.css（DD7290…2583D）；summary no-store total=34；默认上传助手 ?v=20261221-d-temp（130232308B，ETag/MD5 17a1a64437b08345c512c35badee491a）。正式站/正式 D1/KV/R2 未动，未经明确授权不得部署正式配置/写正式数据/改回生产 SUBMIT_URL。pnpm 不在 PATH，用 node node_modules/...；演示只带 -c wrangler.demo.jsonc。
验证：两端 tsc 通过；Vitest 23文件193项全通过；Python 72项 OK skipped1；新冻结 exe OCR自检/GUI启动正常；真实 env.AI 直测 embedding/GLM成功；未用真实有效Key完整跑新AI提示词或登录态 /api/materials/ai-screen 端到端，未做冻结GUI实际点拆分ZIP写D盘。
敏感文件 .dev.vars、账号/、R_and_Q/tasks、.rq、.tmp 永不提交/回显。
下一步：无待办先向用户确认新需求，不重做已完成项，不伪造验证，不擅自正式发布。结果实际文件名由 R_and_Q 自动加前缀，以目录为准。
```
