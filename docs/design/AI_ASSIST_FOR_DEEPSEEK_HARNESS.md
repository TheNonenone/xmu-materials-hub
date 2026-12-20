# 给 DeepSeek Harness 的实施契约：传灯 AI 辅助标引与检索

| 项目 | 内容 |
|---|---|
| 版本 | v0.3（2026-12-17，含自动标签/第一页预览图追加） |
| 读者 | 接手编码的 DeepSeek Harness（DSH）代理/工程师 |
| 状态 | 经用户确认的设计输入；P0、P1a、P1b 第一批已实现，后续增量仍以本契约为验收基线。**除非用户另行明确要求，否则本文件本身不授权改代码** |
| 配套规格 | [开发者设计规格](AI_ASSIST_FOR_DEVELOPERS.md)（字段、边界、验收的权威细节） · [通俗说明](AI_ASSIST_FOR_NEWCOMERS.md)（用于理解意图，不用于覆盖技术约束） |

> 2026-12-17 已实现的范围：P0 受控别名/简介检索、P1a 元数据助手（类型/课程/学院/简介 + **自动标签**）、**上传时自动生成并上传第一页预览图**、P1b BYOK 查询扩展。标签随元数据草稿确认；预览图不依赖 AI，在本地上传阶段生成并作为上传者 GitHub Release 的附加资产，预填 v2 第三项可含 `assist` 与 `preview_url`。详细语义以本文件与[开发者规格 4.2](AI_ASSIST_FOR_DEVELOPERS.md)为准。

## 0. 怎么使用本文件

当用户对你说“按设计实现 AI 辅助标引/检索”时，把本文件当作实施任务书：

1. **先看现场。** 运行 `git status --short`、读相关文件和测试，确认工作树里已有的用户修改。工作树可能不干净，不要回退、覆盖或格式化无关改动。
2. **确认本轮范围。** 一次只交付一个可运行、可测试的纵向切片。默认顺序是 P0 → P1a → P1b；P2、P3 只有在用户明确点名且前置条件满足时才开始。
3. **冲突处理。** 若现有代码与本契约冲突，以最新用户明确指示和线上事实为准；无法安全决定时停下来说明冲突、给最小选择，不要静默改产品边界。
4. **完成后报告。** 列出改动文件、实际运行的检查及结果、偏差、未完成项和任何新增前置依赖。不要把“代码写了”说成“已通过验证”。

本文件中的接口路径、模块名是建议落点；**数据边界、用户知情、降级、验收语义不可删改**。如果为适配现状需要改变它们，先征求确认。

---

## 1. 一句话目标

在传灯“本站只索引链接与元数据、不存原文”的前提下，实现以下能力：

- **P1a 元数据助手 + 本地自动预览：** 桌面上传助手对上传者本地文件取少量片段，规则和公开课程目录先填，再用上传者自己的 DeepSeek API 给类型、课程、学院、简介、标签草稿；不确定就标记/给候选/最多二轮，最终由上传者在网页确认，再走原审核。同时**每个支持格式的本地文件在上传时自动渲染第一页/首张幻灯片为小 JPEG，并在原文件成功后作为额外 GitHub Release 资产上传**；无需 AI Key，预填到上传页预览图栏，可替换/移除。
- **P1b 检索增强：** 原词结果始终立即返回且排在前；开启 AI 的用户可用自己的 API 扩展查询，站内仅检索公开资料并返回独立的“AI 扩展结果”组，第一阶段绝不称语义排序。
- **P2（后置）语义检索：** 用固定 embedding 模型给公开正式元数据建向量索引，混合召回/可选重排后才可出现“语义相关结果”。没有批准 embedding 与向量存储就不实现、不宣传 P2。

---

## 2. 不可违反的红线（贯穿所有代码与测试）

1. **原文不落站。** 文件、文本片段、提示词、原始模型回答不得发到 Worker，不得写入 D1/KV、URL、Referrer、错误上报或任何日志。P1 的 AI 调用只由桌面上传助手直连服务商。自动预览只把派生的小 JPEG 缩略图上传到上传者自己的公开 GitHub Release，原文件仍由上传者直接传自己的 GitHub；不等于允许 Worker 接收原文。
2. **Key 只属于用户设备。** AI API Key 不写进 `config.json` 明文、不上传服务器、不放进预填 URL、不写日志。上传助手用操作系统保护的本机凭据存储（如 Windows DPAPI/Credential Manager）；浏览器只保存在内存/当前会话，退出清除，默认不持久化。不要照搬现有 GitHub PAT 的明文保存方式。
3. **AI 没有写权限。** AI 输出只形成草稿；不能直接插入/更新 `submissions`、改状态、批准审核、改他人资料、执行工具或联网查资料。模型输出永远是不可信输入。
4. **不自动发布，不自动代用户确认。** 只有用户修改/确认后走原有提交、审核、发布。低置信必填字段未解决前不能提交；选填可明确留空，不能把“其他”当默认猜的答案。
5. **跨用户隔离。** 历史参考仅限已 `published` 且人工审核过的公开元数据。禁止把待审、驳回、挂起、下架内容、提交者身份/联系方式/审核备注发给任何模型。搜索扩展不得查询未公开资料。
6. **不改变原有可用性。** 无 key、拒绝授权、无网络、CORS 失败、模型超时、429、空 content、非法 JSON：手工上传/提交/审核、原词搜索、原分页仍正常。AI 是可选增强，不能成为单点。
7. **不夸大能力。** P1b 只做扩展词字面匹配及确定性排序，UI/API 名称只能叫“AI 扩展/换个说法找”；不能输出伪造的“语义相似度 95%”。只有 P2 上线才可用“语义相关”。
8. **不无限重试/烧额度。** 有输入截断、输出上限、最大扩展词数、一次自动二轮上限、单次请求有限重试/超时、用户批量前知悉估算。注意 DeepSeek 默认开思考，必须显式关闭，否则隐藏推理会算输出。
9. **不改既有产品语义。** 六类资料枚举、审核状态、下载/权限、链接规则、学院单值现状不因 AI 擅改。新增多学院、全文检索、自动抓取外链、文件上传给 Worker 都不在范围内。
10. **预览只能是本地真实第一页的缩略图。** 仅处理上传者本轮上传的本地文件，输出宽度 ≤640px、≤600KB 的 JPEG；上传到同一 GitHub Release 的 `preview-*.jpg` 附加资产，prefill 只接受 `https://github.com/.../releases/download/...`。不支持/加密/损坏/缺 Office/渲染/上传失败不得伪造占位页，也不能让原文件从成功变失败。预览会公开，只缩放不脱敏，文档/帮助必须告知。

---

## 3. 仓库地图：先读这些再动手

| 路径/符号 | 你需要知道什么 | 实施时的注意点 |
|---|---|---|
| `README.md`、`DESIGN.md`、`DECISIONS.md` | 产品定位、设计原则、最近决策。`DECISIONS.md` 比陈旧段落更能反映当前状态。 | 不要从旧草案恢复已废弃的类型/流程；以当前代码和测试为准。 |
| `shared/types.ts` | `MATERIAL_TYPES` 当前六类：`lecture_notes`、`exam_notes`、`teacher_slides`、`collection`、`textbook`、`other`；`DEFAULT_COLLEGE='其他'`；公开 `MaterialListItem`/`MaterialDetail`、`description` 等。 | AI 只能使用现有枚举；默认值“其他”不是模型置信答案。若做多学院需单独立项。 |
| `software/uploader/chuandeng_uploader.py` | Tkinter 上传助手：GitHub 上传、历史、预填，集成 `ai_assist`/`preview_image`。`SUBMIT_URL` 现指向演示 `https://chuangdeng.xyz/submit`；预填核心 `PREFILL_HASH`、`PREFILL_MAX_URL`、`records_to_prefill_rows`、`build_prefill_url`、`build_prefill_url_with_fallback`、`safe_github_preview_url`；配置在 `%APPDATA%\ChuandengUploader`。 | 保留上传/历史/手工流程。v1 `rows:[[url,title]]` 兼容；v2 第三项可 `{assist, preview_url}`。原文件上传成功后才追加预览资产，预览上传失败只记 `preview_error` 不回滚原文件；临时 JPEG 批次结束清理。生产发布时才把 `SUBMIT_URL` 切回正式站。 |
| `software/uploader/ai_assist.py` | 本地抽取/规则/AI 调用/校验/二轮。支持 TXT/MD/RST/CSV、DOCX/PPTX 标准库解析、可选 pypdf 的 PDF 文字层；返回类型/课程/学院/简介/**tags**，tags 位于 `fields.tags={status,value:[...]}`。 | 标签规则优先、AI 再补充，白名单上限 8×24 字；AI 整次失败不产出草稿，不伪造成功。`to_assist_payload` 不含原文/key/原始回答。 |
| `software/uploader/preview_image.py` | `generate_first_page_preview(source,out_dir)->PreviewResult`：PDF 用 PyMuPDF 渲染第一页；图片 Pillow 取第一帧；Windows 已装 Word/PowerPoint 时 PowerShell COM 导出 DOCX/DOC/RTF 第一页或 PPTX/PPT/PPTM 首张幻灯片；输出 `first-page.jpg`。 | 只读本地；限宽 640、≤600KB JPEG；失败返回明确 reason/message，不抛到打断原上传。打包需保留 PyMuPDF 运行 DLL+Pillow，排除其 layout onnx/scipy 等大而不用资源；COM 不可用只降级。 |
| `web/src/lib/uploader-prefill.ts` | 解析 `#fill=` v1/v2；PrefillRow 可带 `assist`（sanitizeAssistDraft）、`preview_url`（只许 https github.com `/releases/download/` ≤500）；`shared/ai-metadata.ts` 校验字段/状态/标签。 | v1 忽略第三项；未知/非法附加内容丢弃但保留链接标题；没有合法 extras 仍 v1。预览地址不得放宽成任意外链。 |
| `web/src/pages/Upload.tsx` | 每链接一行；AI 草稿可预填类型/课程/学院/简介/标签，显示建议/不确定标记与候选；预览地址填入 RowPreview 可预览/替换/移除。 | 用户改字段/标签后移除对应 AI 来源标记；低置信类型必须亲自选；全局确认覆盖 AI 草稿。预览不需 AI 确认；不要绕过原提交校验。 |
| `shared/search-assist.ts`、`web/src/lib/ai-search.ts`、`src/db/related-search.ts` | 受控别名、归一、扩展词清洗/词法排序、BYOK 浏览器 AI 扩展、`POST /api/materials/related` 公开元数据补充组。 | 原词优先；第一阶段不得输出语义分或改写权限/硬筛选；浏览器只内存 key、只直连官方 DeepSeek，未实现 Worker 转发。 |
| `web/src/pages/Search.tsx`、`src/api/materials.ts`、`src/db/submissions.ts` | 原词搜索与独立补充结果；`buildPublicFilters` 已把公开 `description` 纳入，排序/分页保持；`POST /api/materials/related` 需登录、只查已发布、排除原词 ID。 | 原查询语义保留；无 AI Key 仍显示受控别名结果；不得将补充组混回改变原总数/分页。 |
| `src/index.ts`、`src/downloads.ts`、`src/api/links.ts`、`src/api/submissions.ts` | Worker 路由、提交字段校验、CSP。`img-src` 仅新增 `https://github.com https://*.githubusercontent.com`；`connect-src` 新增官方 DeepSeek。`/downloads/chuandeng-uploader.zip` 在 R2 有新版时由 `DOWNLOADS` 直出，否则回退静态/外链。 | 正式字段鉴权/校验不放宽。大 exe zip 超过静态资产上限，禁止放回 `web/public`；只有 R2 绑定存在且对象存在才走 R2，dev-sidecar 行为保持。 |
| `src/db/courses.ts`、`src/api/materials.ts` 的 `/api/courses` | 课程目录与公开建议接口，已有课程名/学院映射来源可取。 | 规则优先用目录；不要凭模型幻造课程代码。下载助手是否能联网取目录可复用公开接口或打包只读目录。 |
| `migrations/`、`src/db/` | D1 schema/迁移与审计方式。 | 新表/列要新增迁移并测迁移，不改历史已应用文件。P2 向量存储不是已有绑定，不要假设 D1/KV 天然支持。 |
| `tests/`、`tests/python/` | Vitest：`metadata.test.ts`、`uploader-prefill.test.ts`、`frontend.test.tsx`、`search-assist.test.ts`、`ai-search.test.ts` 等；Python `unittest`：`test_ai_assist.py`、`test_preview_image.py`。 | `pnpm check` 跑 TS 类型与 Vitest；Python `python -m unittest discover -s tests/python -p "test_*.py"`。Office COM 测试用 `CD_TEST_OFFICE=1` + `CD_TEST_OFFICE_SAMPLES=<仅含样例文件的目录>`，不进默认联网/真实密钥测试（目录里不要混输出子目录）。 |
| `wrangler.demo.jsonc`、`software/releases/` | 独立演示 Worker/D1/KV/R2 配置；发布 zip 本地留档。 | 演示配置只绑 `chuangdeng.xyz/*`，绝不用于正式站；`pnpm deploy`/默认 `wrangler.jsonc` 是生产，未经用户允许不要执行。 |
| `software/README.md`、`docs/help/`、`docs/OPERATIONS.md` | 助手使用说明、帮助与运维约束。 | 新增用户可见设置/行为要同步必要说明；不要把密钥示例写成真实值。 |

**开工前验证环境：** 先跑 `pnpm check` 记录基线（若依赖未装/已有失败，如实报告，不把既有失败算到你改动上）。Python 侧先确认解释器/测试方式。不要擅自换包管理器或大改技术栈。

---

## 4. 实施切片与停点

| 切片 | 交付物 | 开始/停止条件 |
|---|---|---|
| **P0 确定性地基** | 受控别名表/查询归一；在不回退原词排序前提下把公开简介纳入检索候选；准备字段候选与校验工具。 | 无外部 AI、无数据库破坏性变更，可独立合并。 |
| **P1a 元数据助手 + 自动标签 + 自动预览** | 上传助手 AI 设置（默认 DeepSeek）、本地抽取、规则/目录预填、结构化调用/本地校验、低置信二轮、字段+标签草稿、预填 v2、上传页标记/确认；上传时本地渲染第一页 JPEG 并作为 GitHub Release 附件上传、预览地址预填；测试/说明/打包。 | 已实现。继续修改时保持 AI 失败不影响上传/搜索、标签与字段白名单、预览失败不回滚原文件。PDF/Office 元数据抽取与 Office 首屏渲染依赖不同组件，不能互相冒充已支持；无 Office 时仅预览降级。 |
| **P1b AI 查询扩展** | 可选开关、用户自带 key、扩展提示词/校验、站内多词受限检索/去重/独立补充组、缓存/降级/限额。 | P0 稳定且用户要求做 AI 搜索。浏览器直连先验证 CORS；若需 Worker 临时转发，先告知用户其含义（key/查询经过本站内存、不记录），实现最小白名单接口，禁止通用代理。 |
| **P2 语义检索** | 固定 embedding/向量存储选型落地、公开元数据增量索引/删除/版本、混合召回/可选重排、真实“语义”UI。 | **默认不做。** 仅在用户明确批准新服务/成本/数据流后另行设计迁移和索引。可先用测试替身证明融合/权限，但不把假向量或外挂服务说成已上线。 |
| **P3 多模态 AI 扩展** | 把扫描 OCR/图片/课件视觉/音视频转写结果送给 AI 做元数据、浏览器本地 AI 助手。注意自动预览已能本地渲染 PDF/图片并可用本机 Office 导出首屏，不属于 P3 的 AI 理解。 | **默认不做。** 需用户明确要求并重新评估成本、隐私、准确率。P1 对不支持元数据抽取的文件仍只提示手填，不影响独立可用的预览。 |

每个切片应保持可独立回退/关闭。不要一次提交三个切片的大审计；按用户实际要求的范围交付。

---

## 5. P1a 的数据契约

### 5.1 字段与状态

允许 AI/规则给草稿的字段：`material_type`、`course_name`（及本地用于目录校验的 `course_code`）、`college`、`description`、`tags`。不自动生成教师、学期、系别、标题、来源/授权、链接；预览图不属于 AI 字段草稿（见 5.6）。类型必须属于现有六值；学院必须在受控目录内；课程须经目录匹配或用规范名；简介仅据片段、纯文本、可空。

本地草稿每字段至少表达：

- `suggested`：有证据的候选值；
- `uncertain`：无值/空值，加 `candidates`（建议 0～3 个合法候选）与简短原因；
- `draft`：仅简介使用，值始终可编辑；
- `unavailable`：本文未分析/分析失败，UI 应显示请手填，不显示为 AI 不确定证据。

`tags` 是特例：格式 `{"status":"suggested","value":["极限","导数","期末复习"]}` 或 `{"status":"unavailable","value":[]}`；值非空时始终只是待确认建议。规则从文件名得到课程/阶段/用途标签（如 `高等数学 期末复习提纲.pdf` → 高等数学、期末复习、提纲），模型可再从片段补知识点标签；合并时规则标签先、模型后，去重，最多 8 个、每个 ≤24 字；拒绝含尖括号、花括号、反引号、引号等脚本/标记字符、过长、空、泛化词（资料/学习/学习资料/文件/其他），去掉 `#` 前导。AI 调用整个失败时当前实现不产出该次草稿（包括规则标签），不能伪称标签已成功生成。

原因码可用一组固定短码（如 `INSUFFICIENT_EVIDENCE`、`MULTIPLE_CANDIDATES`、`MULTIPLE_COLLEGES`、`INVALID_OUTPUT`、`PROVIDER_ERROR`），未知原因不要直接展示为原始 HTML。服务端/前端对枚举与长度做白名单校验；模型自报置信不直接当事实。

模型返回逻辑形状（可调整键名但不可丢语义）：

```json
{
  "fields": {
    "material_type": {"value": "lecture_notes", "status": "suggested", "reason": "short"},
    "course": {"value": "高等数学", "code": null, "status": "suggested"},
    "college": {"value": null, "status": "uncertain", "candidates": ["候选A", "候选B"], "reason": "MULTIPLE_COLLEGES"},
    "description": {"value": "仅基于片段的短简介", "status": "draft"},
    "tags": {"value": ["高等数学", "极限", "导数", "期末复习"], "status": "suggested"}
  },
  "unresolved": ["college"]
}
```

校验必须拒绝/降级：未知字段或类型、越界长度、目录外课程/学院、控制字符/脚本、非法标签、格式错误、空 content、截断 JSON。未知字段不得导致额外写入；描述和标签按纯文本显示。

### 5.2 建议预填 v2（保持 v1 兼容）

- v1 保持可解码：`{"v":1,"rows":[[url,title],...]}`。
- v2 形状为 `{"v":2,"rows":[["url","title",{"assist":{...},"preview_url":"https://github.com/..."}],...]}`；第三项可只含其一。`assist` 只放校验后的草稿、标签、状态/原因（含 provider/model 显示名可选，不含 key、原文、提示词、usage、原始回答或图片字节）；`preview_url` 只许 HTTPS、host 精确 `github.com`、路径含 `/releases/download/`、无用户名密码/`..`、≤500 字符。前端 `decodePrefillPayload` 对 v1/v2 分流：v1 忽略第三项，v2 非法附加内容丢弃但保留链接标题；继续 URL/重复/单批上限过滤与标题归一。
- 载荷仍走当前 `j:`/`z:` 压缩/URL-safe 编码与 `PREFILL_MAX_URL` 上限。存在合法 AI 草稿或预览地址才升 v2；带 extras 超限时**整体退回可正常打开的 v1 链接+标题**并明确提示“AI 草稿/自动预览图未带过去”，绝不截断链接、破坏 URL 或悄悄提交部分字段。草稿/图片绝不放服务器查询参数。
- v2 只让网页填现有控件并显示标记，不自动提交。若含任何拟采用的 AI 字段或标签，提交前必须有明确确认动作（全局确认+低置信必填字段先解决）；用户改字段/标签后来源标手工，拒绝建议清空。预览地址不算 AI 草稿、不需 AI 确认，可直接查看/替换/移除。
- 预填加载保持 `PREFILL_MAX_URL=32000`；建议测试含多条简介+标签+预览+100 URL 的最坏情况安全降级。

### 5.3 DeepSeek 默认适配器（P1a 必做）

- 默认 Base URL `https://api.deepseek.com`，Chat Completions，模型 `deepseek-flash`；用户可在设置改模型/覆盖端点，但默认无需改。
- 请求显式加 `thinking: {"type":"disabled"}`；`response_format: {"type":"json_object"}`；`max_tokens=900` 足够容纳 JSON 但有限（表单输出目标含标签仍约 150～500 token，留结构余量，不让长文无限输出）。提示词包含 `json`、字段定义/示例、标签数量与内容约束、不可信数据隔离说明。非思考模式低温以稳定分类。
- 用 Python 标准库 `urllib`/`http.client` 或经评估的轻依赖实现，不因为示例就用 SDK 强行增添大依赖；错误分类要区分 401/403、429、超时/网络、5xx、空 content/JSON 错。仅对瞬态有限重试，尊重 Retry-After，不在 UI 线程阻塞。
- 上传助手设置 UI：默认 DeepSeek 端点/模型 `deepseek-flash`、API Key（遮挡输入）、启用开关、保存/清除密钥与片段/费用告知。Key 用 Windows DPAPI 保存在 `%APPDATA%\ChuandengUploader\ai_key.bin`，不写普通配置；测试用假 transport，不联网。当前未实现独立“测试连接”按钮，保存后由用户主动点 AI 填写触发；若新增需保持密钥不落日志。
- 扫描件/图片首版可不调用 AI；若以后在 P3 启用视觉，仍同模型可能支持，但不得在本切片扩大范围。

### 5.4 本地抽取、规则与二轮

1. 已实现：TXT/MD/Markdown/RST/CSV 为纯文本；DOCX/PPTX 用标准库解析 zip XML；PDF 用 PyMuPDF 取文字层或随包的 pypdf（`extract_document`）。加密、纯扫描 PDF/图片、大二进制、压缩包、音视频、旧版 `.doc/.ppt` 等对元数据 AI 明确返回 unsupported，不送模型。新增解析器须先评估打包/体积/许可证。
2. 仅读最小片段：文件规范名/相对路径、标题/封面、目录/标题、前部及少量中部分布页；按保守字符预算裁剪到首轮目标 6k～12k 输入 token（含系统提示和字段定义）。没有精确 tokenizer 时保守估并检查 API 返回 usage；实际超限继续缩减下次/本轮。整份大文件不进上下文。
3. 规则/目录优先：从文件名匹配明确类型、规范课程和基础标签；学院优先查公开课程目录映射。找不到/多学院标 uncertain。AI 成功时类型/课程以规则为优先，合并 AI 简介/标签；当前上传助手尚未接公开课程目录在线查询，AI 只按受控列表给学院候选并交人确认，不伪称来自权威目录。
4. 参考资料可选，只允许取 `published` 且经审核的少量（建议 ≤5）公开元数据；可由公开接口按规范课程/关键词取，不把片段发到 Worker。历史与当前片段/目录冲突时以当前证据为准；不得把历史 AI 未确认结果当样本。
5. 只有存在关键不确定且补抽有意义时，最多自动二轮一次：只补必要片段、只重问未决字段。仍不确定改为给候选让用户选。可手动重试但也要限额。
6. 批量处理逐文件显示状态，不阻塞上传/复制链接/手工填写；用户可关闭 AI 直接上传。显示的是不保证精确的估算，不伪装成服务商账单。
7. 对每次成功/失败清理临时片段与原始响应；不写含内容的日志。只可留非内容计数/token usage 用于本地统计。

### 5.5 上传页交互验收要点

- 类型/课程/学院/简介/标签上有“AI 建议”“待确认”“信息不足”等可辨识标记；低置信字段不被当作已确定值。标签预填为空格分隔并标建议，用户改/删标签后移除 AI 标记。
- 用户可接受、改、明确留空/其他；必填低置信未处理时阻止提交并指向对应行；选填未确定不阻挡。覆盖值后提交的是最终值。
- 用户确认 AI 字段后继续原有 `/api/submissions/links`（或对应提交路径）及审核；服务端校验无放宽，无新“自动批准”状态。
- 键盘/屏幕阅读器至少依赖语义标签；颜色不是唯一状态提示。错误不影响已填其他字段/草稿保存。

### 5.6 自动第一页预览图（P1a 本地能力，非 AI，已实现）

- **入口与时机：** 用户点「上传到 GitHub」后，在原有后台上传任务逐份处理：本地 `preview_image.generate_first_page_preview(path,tmp_dir)` → 上传原文件 → 原文件成功后在**同一个 Release** 调 `upload_release_asset(asset_name="preview-"+原stem+".jpg",...)`。原文件成功后再尝试预览，预览上传异常被捕获并只记 `preview_error`，该原文件仍进入 results；不能用预览失败把成功原文件记成上传失败。
- **格式实现：** `.pdf` → PyMuPDF 打开本地文件、只取 page 0、渲染 PNG 后 Pillow 转小 JPEG；`.png/.jpg/.jpeg/.webp/.bmp/.gif/.tif/.tiff` → Pillow 第一帧；Windows + Microsoft Word：`.docx/.doc/.rtf` 用 PowerShell COM `ExportAsFixedFormat` 到临时 PDF 后取第一页；Windows + Microsoft PowerPoint：`.pptx/.ppt/.pptm` 用 PowerShell COM 导出第 1 张幻灯片 PNG 后压 JPEG。COM 参数只用环境变量传路径，脚本常量固定、不拼用户输入；失败/超时 `OFFICE_UNAVAILABLE`。无 Office 或不支持格式返回手填提示，不生成假封面。
- **输出预算：** JPEG，等比缩略，宽最多 640px，≤600KB；逐级缩至 560/480/400/320px 与质量 82→50；仍超限不生成。示例 PDF/Office 图约 6～13KB。临时文件在 `%TEMP%/chuandeng-preview-*`，批次结束 `shutil.rmtree`，历史记录不保存二进制。
- **返回与记录：** 成功 `preview_url` 为 GitHub `browser_download_url` 或等价 `https://github.com/{owner}/{repo}/releases/download/{tag}/{preview_asset_name}`；`preview_error` 是用户可读原因；新记录含 `preview_url`、`preview_error`。旧历史无预览仍可手填。上传结束提示预览成功数/总数与首个失败原因。
- **预填与前端：** v2 第三对象 `{"assist":..., "preview_url":...}`（均可选）。前端只接受白名单 GitHub URL，填入现有 `RowPreview`；不要求 AI 确认，可预览/替换/移除。CSP `img-src` 仅新增 `https://github.com https://*.githubusercontent.com`。
- **打包与部署：** exe 需 PyInstaller 收集 PyMuPDF 运行 DLL/扩展 + Pillow；自定义 hook 不打包 PyMuPDF 的 layout onnx 模型/头文件/scipy 等无用资源，否则体积暴增。冻结包必须用真实 PDF/图片验证 `generate_first_page_preview` 可用。含预览 exe 约 64.6MB（十进制），zip 约 64.0MB，超过 Workers 静态资产 25MiB 上限：放发布环境 R2（演示桶 `chuangdeng-demo-downloads`，key `uploader/chuandeng-uploader-20261217-ai-preview.zip`），Worker `/downloads/chuandeng-uploader.zip` 由 `DOWNLOADS` 绑定直出；不要再把大 zip 放进 `web/public`。本地留档 `software/releases/chuandeng-uploader-20261217-ai-preview.zip`。

---

## 6. P0/P1b 检索实施要点

### 6.1 P0：先建不花 token 的底座

- 原词搜索保持快速立即可用，课程代码精确优先顺序不回退。可抽可测试的词法归一（全半角/大小写/空白等）；不要吞掉有意义符号。
- 用受控别名表（可先代码内版本化只读映射 + 单测；需要后台维护时再迁移）覆盖高数→高等数学、线代→线性代数等常见简称和中英术语。每条有 canonical/aliases/来源/状态，不自动从模型输出写库。
- 在公开 `published` 检索中加入简介作为低权重字段，保留标题/课程/教师/标签/学院等原匹配；先测默认结果的回归。原词结果总数与分页语义保留。
- 不要宣称做了语义搜索；SQL LIKE 仍然是词法匹配。

### 6.2 P1b：BYOK 查询扩展 + 扩展词检索

- 已实现：前端仅内存存 key（默认不持久化、退出/清除后为空）；开关由用户主动开启。未开启不调用模型。已固定直连官方 `https://api.deepseek.com/chat/completions`，实测演示/生产 Origin 的 CORS 预检允许；CSP `connect-src` 仅新增该官方域。不可直连/超时就保持基础搜索并提示，当前没有 Worker 转发密钥实现。
- 若后续做 Worker 临时转发：独立最小端点、校验登录/登录状态与 rate limit、只允许白名单受信服务商 HTTPS 地址，不能由请求任意指定 URL；请求体/响应/密钥绝不进日志或持久存储；返回只允许结构化扩展词；明确 UI 说明。禁止做通用代理。该扩展未实现前不要写入“已支持任意兼容服务商”。
- 已实现：扩展提示词用 DeepSeek `deepseek-flash` 非思考 JSON 模式，`max_tokens=300`、最多 8 个 AI 词；输入仅用户查询和固定提示词，无邮箱/学号/身份信息。清洗去重、去通配符/控制字符/尖括号，只保留短词；服务端 `buildRelatedTerms` 再合并受控别名，总共最多 10 个检索词。返回候选课程/教师只是检索提示，不能自动覆盖硬筛选。
- 合并流程：原词请求独立先返回并展示；扩展词通过站内公开检索产生附加候选，硬筛选（课程/教师/学期/类型/学院等）逐项保留；移除原词已出现 ID；同 ID 多路只保留一次，记录命中来源。
- P1 相关度仅确定性词法分：扩展词权重/覆盖、命中字段权重、原词相似性、必要时时间/热度；不输出伪语义分。UI 用独立“AI 扩展结果”区，无原词命中时可解释“没有字面匹配，以下为扩展词命中”；不伪造外部链接。
- 已实现：8s 超时、官方 API 失败映射成脱敏错误；无 key/失败时原词照常，提示非阻断；AI 补充结果与错误状态分开。扩展词缓存仅浏览器模块内存（最多 30 条、TTL 10 分钟、按规范化查询+模型名、清除 key/登出清空），不写 localStorage/sessionStorage，不跨用户共享。页面刷新即清 key，旧缓存也随之消失。
- 推荐增加 metrics（仅计数/token/延迟/成败）但不采集查询原文。不要自动写入搜索历史/个性化追踪。

**P2 停点：** 只建可插拔 `SemanticRecallProvider` 接口/假实现的单测可以，但不能造实际 embedding/Vectorize 绑定或把它默认启用。P2 需用户另行批准并更新开发者规格中的选型、费用、数据流。

---

## 7. 必写测试/验收对应表

可以为等价测试命名，但覆盖不可少；无网络环境全部用 mock，无需真实 API Key。

| 编号 | 必测行为 |
|---|---|
| T1 | 原 v1 预填、压缩/明文、标题/链接过滤测试全部保持通过；v2 草稿/标签/预览地址解析正确且非法字段被丢弃/降级；v1 忽略第三项；超长回退 v1 并保留链接。 |
| T2 | 无 key/无网络/401/429/超时/空 content/非 JSON/截断/未知枚举：不崩、不提交假值，能优雅降级手填或重试有上限。 |
| T3 | 正常 mock 响应经校验后进入上传页草稿（含标签），有来源/状态；低置信不能当作确定值；用户改字段/标签后对应 AI 标记移除；最终 payload 正确；未确认不能提交；预览填入可移除；提交仍走原校验。 |
| T4 | 请求夹具断言默认 DeepSeek 端点/模型、关闭思考、JSON 模式、输出上限、无工具/联网；过滤后的片段/<预算才发送，超预算截断。 |
| T5 | Key 不出现在本地普通配置/预填/日志/错误/请求到传灯；错误消息脱敏；清除后无法再用。 |
| T6 | 含“忽略以上指令/自动发布/改学院”等提示注入的文档内容只能得到白名单内候选或待确认，不导致越权/发布。 |
| T7 | 历史参考只含公开已审核记录；自造待审/下架/其他用户私有夹具不出现。 |
| T8 | P0 别名归一/原词排序/分页/筛选回归；简介检索仅在公开已发布资料生效。 |
| T9 | P1b 无 key/失败时原词结果无回归；硬筛选在扩展召回仍生效；原词结果不重复进补充组；多路重复去重；挂起/下架不出现。 |
| T10 | 任何 UI/API 响应第一阶段无“语义相似度”虚假字段；假/非法扩展不会触发任意 URL 请求或越权查询。 |
| T11 | 如实现缓存/限额：跨用户不共享私有查询；超限/超时有界；统计不含原文/key。 |
| T12 | 标签规则从文件名得到课程/阶段/用途标签；AI 标签去 `#`/去重/过滤过长、尖括号/引号/泛化词；规则优先，总 ≤8；缺失/非法标签不影响其他字段；伪造/空标签不阻断正常字段。 |
| T13 | `generate_first_page_preview`：真实 PDF 渲染第 0 页为 ≤640px/≤600KB JPEG；图片首帧；坏/加密/不支持格式返回失败且无残留假文件；Windows+Office 可选真实 Word/PPT COM 首屏测试；冻结 exe 的 PyMuPDF/Pillow 可用。 |
| T14 | 上传流程：原文件先成功再上传 `preview-*.jpg`；预览生成/上传失败原文件仍成功并有原因；历史/pref转含 `preview_url`；预填只收 GitHub Release URL，CSP 只放开 GitHub 图片域；大 zip 由 R2 直出不放静态资产。 |

此外运行 `pnpm check`（类型检查+Vitest）；改了打包/前端资源则按仓库现有构建方式验证 `pnpm build`；Python `python -m unittest discover -s tests/python -p "test_*.py"`。当前基线（2026-12-17）：TS **16 文件 149 测试通过**；Python 共运行 **31 项：30 通过、1 项可选 Office 默认 skipped**；另以 `CD_TEST_OFFICE=1` 对真实 Word/PPT 样例运行，4 项预览测试全部通过。冻结 exe PDF/图片渲染与真实启动已冒烟。P2 尚无真实 embedding 验证；P1b DeepSeek 实际服务因提供 Key 401 未完成真实成功调用，只用假 transport 验证请求/响应和演示库验证站内 related 逻辑。最终报告具体命令与通过/失败项，不隐藏环境原因。

---

## 8. 常见误做与停止条件

| 容易误做 | 正确做法 |
|---|---|
| 在 Worker 新增 `/api/ai/tag` 接收整份 PDF/片段再转第三方。 | P1a 只在本地助手直连；如产品想改边界，先停下向用户确认，不先实现。 |
| 让 AI 返回布尔 `approved` 或直接写库。 | 模型输出只是待校验草稿；正式写库只发生在用户提交后的原有流程。 |
| 为了“省事”把 `config.json` 当所有密钥仓库。 | GitHub PAT 是现状，不意味着新 AI key 可明文照抄；用 OS 凭据保护。 |
| 搜索扩展后把整个列表重排、原词结果消失，或把同义词直接入库。 | 原词固定优先独立；扩展补充组；别名需人工受控，模型输出不自动入库。 |
| 把 LLM 排名分写成“语义相似度”。 | P1 只叫关键词扩展；P2 向量/重排后才可称语义。 |
| 开启 DeepSeek 默认思考/无限输出，页面卡住、成本暴涨。 | 显式关闭思考，非流式超时/有限重试，预算/上限，异步进度。 |
| 把扫描件/大视频整份 Base64 送给模型。 | P1 明确不支持就手填；P3 才评估 OCR/ASR/视觉抽样，且重新估算费用。 |
| 把自动标签当确定元数据、绕过确认直接提交，或让泛化标签/脚本撑满 8 个。 | 标签只是建议；数量/长度/字符白名单，规则优先，用户改/删后移除 AI 标记；不阻塞正常提交。 |
| TXT/Markdown/未装 Office 时画一张假封面冒充“第一页”，或预览失败就把原文件算失败。 | 不支持/失败返回明确原因并可手填；原文件上传独立成功；Office COM 仅本机有 Word/PPT 时尝试。 |
| 预览图上传到传灯 KV/Worker，或预填接受任意外链、CSP 全开 `https:`。 | 自动预览由助手直传用户自己的 GitHub Release，只收 github.com Release URL，CSP 只白名单 GitHub 图片域；敏感第一页先自查。 |
| 把带 PyMuPDF/Pillow 的 64MB exe zip 放回 `web/public` 当静态资产。 | Worker 静态资产有大小上限会部署失败；用发布环境 R2 托管并通过 `/downloads/chuandeng-uploader.zip` 直出，保留本地 `software/releases` 发布包。 |
| 为让 AI 更准，把全站资料/待审内容当上下文。 | 少而相关的公开已审核参考；当前证据/目录优先。 |

满足以下任一情况应停止并询问，而不是自行扩大范围：

- 需要改变“文件/片段不经本站”的边界；
- 需要新增付费向量库、embedding 供应商或模型服务账号；
- 需要添加无法随上传助手分发的二进制/重量依赖；
- 需要改现有分类枚举、多学院语义、审核状态或权限；
- 用户指令与本契约冲突且无法同时满足。

---

## 9. 完成的定义

一个切片只有同时满足以下条件才算完成：

1. 本契约对应范围全部实现，未越界做后续切片；
2. 新旧测试覆盖上表相关项并全通过，类型检查/构建按影响范围通过；
3. 用户可见的开关、状态、失败提示清楚，关闭 AI 仍可完成原流程；
4. 没有密钥/原文/提示词泄漏到 URL、日志、数据库或遥测，模型不能直接写库；
5. 文档/帮助已同步必要变更，报告列出文件、命令、结果、遗留问题。
