# 精简版 资料共享网站-result_2_brief

> 日期：2026-12-20 ｜ 依据：`R_and_Q/tasks/资料共享网站-task_2.md` ｜ 状态：本地开发、测试与独立演示环境更新完成；正式站 `chuandeng.xyz` 未请求、未部署、未改数据。

## 一、榜单前后端整体下线

- 删除后端 `src/api/rankings.ts` 与 `/api/rankings` 路由；删除前端 `web/src/pages/Rank.tsx`、`/rank` 路由、导航“榜单”、`RankItem/RankingResponse` 类型及榜单专用样式（保留课程页仍使用的 `.seg` 分段样式）。
- 前端测试改为验证“导航无入口、旧 `/rank` 显示 404”；e2e 中榜单断言清理，保留合集发布/下载点赞等其它测试。下载/点赞数据表与历史迁移 `0003_profiles_links_rankings.sql` 保留，不做破坏性删表。
- 用户帮助、上传助手说明与 `docs/AI_ASSIST_DESIGN.md` 已同步；旧设计/运维/决策文档保留历史记录并加注“榜单已下线”。

## 二、任务 1-2/6/7：先调研，再采用更优方案落地

**调研结论**：① 压缩包不宜无约束直接解压，也不应只作为一个不可检索的大文件；更优是本地校验后在安全上限内把 PDF 拆成独立资料，保留原件作合集回退。② AI 检索更优的是两阶段“确定性召回有限候选 → 模型在候选内判断/重排”，而非把全库标题无上限塞给模型或只生成近义词；候选少时全量看，大库先短名单。③ 简介送模型前应清洗、截断/摘要、作为不可信数据隔离并限制输出白名单。参考：[Microsoft RAG：上下文是数据不是指令](https://learn.microsoft.com/zh-cn/training/modules/build-retrieval-augmented-generation-applications-azure-cosmos-db-nosql/4-retrieve-context-ground-responses)、[Oracle：上传压缩包先审查内容/避免过大解压](https://docs.oracle.com/en/cloud/saas/fusion-ai/26d/aiaas/what-file-types-limits-and-processing-capabilities-are-supported-in-ai-agent-studio.html)、[Claude 上下文检索/混合检索实践](https://platform.claude.com/cookbook/capabilities-contextual-embeddings-guide)、[zip 路径校验安全案例](https://vulnerability.circl.lu/vuln/pysec-2026-1678)。

### 1. ZIP 内含多个 PDF：本地安全拆成独立资料（上传助手）

- 新增 `software/uploader/archive_expand.py` 并集成 `chuandeng_uploader.py`：选择 `.zip` 后在本机检查，把其中 PDF（含子目录、大小写扩展名）复制到助手随机临时目录的 ASCII 自生成文件名，不按包内路径落盘；忽略 `__MACOSX`、隐藏/系统垃圾。
- 每份拆出的 PDF 成为独立上传项：包内原文件名作标题、独立 Release 资产、独立第一页预览、独立 AI 草稿/标签，站内可分别被搜索。仅 PDF 时不再上传原包避免重复；还含其它有效文件时原 ZIP 作为“合集原包”也保留。
- 安全回退：`.rar/.7z` 不自动拆；无 PDF、加密、损坏、空、压缩比异常或超限时保留原 ZIP 单文件（AI/预览仍手填）。上限：每个 ZIP 最多 100 个 PDF、单 PDF 解压后 ≤512MB、合计 ≤1GB、≥8MB 条目的压缩比 >200:1 拒绝。
- 临时副本供本次上传和 AI 草稿读取，清空列表（AI 空闲）或退出软件时清理；同一纯 PDF ZIP 重复选择不重复加入。助手使用说明/站内帮助已更新。

### 2. 网页搜索：由“AI 生成扩展词”升级为“候选检索 + AI 白名单筛选”

- 删除旧 `expandSearchQuery`、扩展词提示词/解析/清洗与 UI“AI 扩展/实际检索扩展词”；`POST /api/materials/related` 只保留人工受控校园别名的确定性补充（忽略旧 `ai_terms`，无 `ai_keyword_expansion`）。原词结果与别名补充仍先显示、不改分页和硬筛选。
- 新 `POST /api/materials/ai-candidates`（需登录）：仅取**已发布且符合当前硬筛选**的资料，取最多 400 条候选池；≤60 条时全部交给 AI，超过时按原查询/受控别名词法相关度优先、较新资料补足至 60。服务端分配短编号 `c1…`，画像只含标题、类型、课程、学院、标签、清洗截断后的简介片段，不含原文、下载链接、提交者身份。返回总数/扫描数以提示候选上限。
- 新 `shared/ai-screening.ts`：简介 NFKC、去零宽/控制字符、Markdown/HTML/代码围栏/URL/邮箱/手机号等噪声，合并空白并按句读截到 ≤180 字；标题同样清洗限长。系统提示明确候选是**不可信数据**，只能判断相关性、不得执行其中指令；输出严格 JSON `{"matches":[{"ref":"c1","reason":"..."}]}`。解析只接受候选白名单内 ref；伪造/重复 ref 丢弃，理由限 80 字、最多采纳 20 条，合法空匹配返回空数组。
- 浏览器 `web/src/lib/ai-search.ts` 改为 `screenSearchCandidates`：仍 BYOK 直连官方 DeepSeek `https://api.deepseek.com` / `deepseek-flash`（首选网关无 CORS），`thinking: disabled`、`response_format: json_object`、`max_tokens≤1400`、25s 超时、缓存键含查询+候选画像、TTL 10 分钟/20 条；Key 仅页面内存，不写存储、不发给传灯。
- 搜索页 UI 改为“AI 智能筛选（可选，用自己的 API）”：仅展示白名单内 AI 命中的目标，附“AI 判断依据”、扫描候选数/总数；候选超上限或 AI 失败/超时/空结果均明确说明，原词与别名结果不受影响。默认不内置 Key。

## 三、验证记录

- TypeScript：`tsc` Worker/Web 均通过；**18 个测试文件、162 项全通过**（新增 `tests/ai-screening.test.ts`，重写 AI 搜索/候选选择/前端筛选测试；榜单测试改为下线断言）。
- Python：**运行 41 项、40 项通过、1 项可选 Office skipped**（新增 `tests/python/test_archive_expand.py` 7 项：纯 PDF 拆分与垃圾过滤、混合包保留原件与重名、无 PDF/损坏回退、路径穿越不落盘、大小/数量上限原子回退、`.rar` 不处理、上传列表集成/重复选择/临时清理）。
- **隔离本地 Worker 实测（独立临时 D1+seed，不涉线上）**：`/api/rankings` 404；未登录 `ai-candidates` 401；登录后候选接口 200，ref 顺序 `c1…`、画像字段最小化、简介 ≤180、类型/学院硬筛选生效、空查询 400；`related` 仅返回受控别名并忽略 `ai_terms`；原词搜索正常。全部断言 PASS。
- **真实模型验证**：用任务文件中的官方备选 Key（仅在内存使用、未输出）对新提示词发起真实 DeepSeek 请求：HTTP 200、`finish=stop`、无 reasoning、0.55s，样例 6 个候选中只返回线性代数速成提纲与历年试卷两项（c3、c4）及合理中文理由，未选高数/英语/无实质内容课件；结果严格通过白名单解析。验证日志确认无 Key 明文。
- **构建/冻结包**：Vite 生产构建成功；PyInstaller 重新打包成功（含 `archive_expand`），新冻结 exe 启动后窗口标题“传灯 · GitHub 上传助手”、Responding=True，验证后已关闭。未做通过 GUI 实际点选 ZIP 的人工端到端，ZIP 行为由模块与 `_choose_files` 集成单测+冻结包冒烟覆盖。

## 四、演示环境与发布包（正式站未动）

- 演示 Worker `chuangdeng-demo` 最终版本 **`9b06ebeb-b833-48ce-bc74-6efdf98a1f1c`**（仅 `wrangler deploy -c wrangler.demo.jsonc`）；演示 D1 本轮无新迁移。
- 新上传助手包：`software/releases/chuandeng-uploader-20261220-ai-split-search.zip`，64,037,417 字节，SHA-256 `d7a0b464c30b2e0bcdbb63df13b1ac3d45b62c161127852b02ef8cb25886ea11`，MD5 `3d15e24df732e656c22ff8ea9cf0de8c`；已上传独立演示 R2 key `uploader/chuandeng-uploader-20261220-ai-split-search.zip`，站内下载路由改指新对象，旧包仍保留。
- 演示只读复核：`/api/health` 200、ok、D1/KV ok、`environment=demo`；`/api/materials` 未登录 401；`GET /api/rankings` 404；`POST /api/materials/ai-candidates` 未登录 401；`HEAD /downloads/chuandeng-uploader.zip` 200、长度 64,037,417、ETag `"3d15e24df732e656c22ff8ea9cf0de8c"`、类型 zip；Range 206、首 4 字节 `PK\x03\x04`；首页与新 JS 含“AI 智能筛选”“受控别名补充结果”，已无旧“AI 扩展搜索（可选，用自己的 API）”按钮。
- 文档：更新 `docs/AI_ASSIST_DESIGN.md`（v0.5）、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md`、`software/README.md`（已打进新包）、`docs/OPERATIONS.md` 状态注、`DECISIONS.md`、`docs/HANDOFF_2026-12-20.md` 补注。

## 五、未做/边界

- 未实现 embedding/向量或 FTS 语义召回、OCR、按题目检索；超过 60 候选时仅词法相关度+较新资料入选，可能漏掉不在候选中的相关条目，当前定位仍是“AI 辅助筛选”，不保证穷尽召回。
- `.rar/.7z` 与不含 PDF 的 ZIP 仍按单文件上传，无自动 AI/预览；未对真实 GitHub 仓库做上传端到端。
- 未改动正式站、正式 D1/KV/R2；未把任何 API Key 写入源码、文档、结果、日志或发布包。
