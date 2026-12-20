# 传灯 · AI 辅助设计文档索引

> 版本 v0.15（2026-12-21：上传助手自建临时目录优先放 D 盘 `D:\ChuandengUploader\temp`，ZIP 拆分副本与预览临时文件统一使用；D 盘不可用回退 `%TEMP%`，并重建发布包）。v0.14 task_8：更新上传助手 `_SYSTEM_PROMPT` 的 OCR 防误读/整包/字段边界；标题1～50、课程≤20、学院候选2～4、标签1～6个且每个2～12字、简介1～250字；简介支持换行要点并在校验/预填/上传页保留可读排版；同步新 exe/zip 与演示下载。v0.13 task_7：Worker AI 免费通道、全库多路召回 + AI 精排、结果双按钮、移除受控别名补充并精简文案。v0.12：曾新增硅基流动 BYOK 免费通道（已由 task_7 替换）。v0.11 task_6：AI 筛选为校园简称补充受控别名提示；搜索页移除学院下拉筛选；上传页简介框加宽。v0.10 task_5：修复旧内容缓存残留、学院多选与 AI 候选预填、预览图点击放大、上传页文案精简与紧凑排版；v0.9 task_4：上传助手状态去用户名、删除结果预览整块 UI、精简文案。v0.8 起为简约护眼配色与右上角统一「⚙ 设置」，v0.7 起接入 ZIP 本机离线 OCR、上传助手 AI 草稿本机缓存与网页 AI 筛选缓存隔离。设计已进入实现；本文件只作导航和当前进度，不再保存另一份会过时的正文。
>
> **最新交接现场（task_8 与 D 盘临时目录之后）：** [HANDOFF_2026-12-21_AFTER_TASK8.md](HANDOFF_2026-12-21_AFTER_TASK8.md)。最新实现、验证与演示版本以本文件 **v0.15** 及 [result_8_brief](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_8_brief.md) 为准。
>
> **更早历史交接（task_6 与 AI 自动启用修复时）：** [HANDOFF_2026-12-21_AFTER_TASK6.md](HANDOFF_2026-12-21_AFTER_TASK6.md)（已标记 done，仅作历史）；v0.12 的硅基流动通道已被 task_7 替换。
>
> **当前实现进度：** P0、P1a（含自动标签、自动第一页预览图）、P1b 第一批已完成并部署到独立演示站；P2 真正语义检索与 P3 的扫描件/音视频 AI 理解尚未实现，不应对外宣称已具备。

## 按读者选择

| 读者 | 文档 | 适合用来 |
|---|---|---|
| 接手编码的 DeepSeek Harness / 工程代理 | [给 DeepSeek Harness 的实施契约](design/AI_ASSIST_FOR_DEEPSEEK_HARNESS.md) | 明确任务范围、红线、仓库落点、切片顺序、数据契约、必写测试与停止条件。后续实现仍以它为验收基线。 |
| 人类开发者、评审、维护者 | [开发者设计规格](design/AI_ASSIST_FOR_DEVELOPERS.md) | 查字段规则、流程、接口与预填、安全、成本、验收、分期与风险。 |
| 第一次接触项目的同学/产品读者 | [写给新读者的通俗说明](design/AI_ASSIST_FOR_NEWCOMERS.md) | 不看代码也能理解传灯是什么、为什么这样改、AI 做什么/不做什么、隐私与费用。 |
| 想快速了解全貌的新读者 | [新读者精简版](design/AI_ASSIST_FOR_NEWCOMERS_LITE.md) | 约 3 分钟读完：项目定位、三项能力、一次上传流程、隐私费用、当前进度与小词典。 |

需求来源：[Q1 问题与改进后的需求](../Questions/Q1_ans.md)。

## v0.2 相对 v0.1 的主要变化

- 按“实施代理 / 开发者 / 新读者”拆成三份，各自自洽；技术权威以开发者规格为准，编码执行以实施契约为准。
- 明确首版元数据助手的默认模型接入：DeepSeek 官方 OpenAI 兼容 Chat Completions，`deepseek-flash`、关闭思考、JSON 输出、本地严格校验、上传者自带 Key 本地直连。
- 补充现有预填 v1 的兼容要求、超长回退策略、仓库落点、DSH 必做测试与停点。
- 保留并强调原边界：本地抽取、不自动发布、历史仅公开已审核参考、搜索第一阶段只称“AI 关键词扩展”，真正语义检索需第二阶段独立建设。

## v0.3 增补（2026-12-17 用户追加需求，已实现并同步三份文档）

- **自动标签**：规则从文件名提炼课程/阶段/用途词，AI 从片段补充知识点标签；白名单清洗去重、最多 8 个/每个 ≤24 字；上传助手返回 `fields.tags`，上传页预填并标 AI 建议，可修改/删除，用户改动后移除 AI 标记。标签随 AI 草稿一起显式确认，不改变提交/审核。
- **自动第一页预览图（不需要 AI Key）**：上传助手在上传原文件时于本地生成真实第一页/首张幻灯片缩略 JPEG（宽 ≤640px、≤600KB）。PDF→PyMuPDF，图片→Pillow 首帧，DOCX/DOC/RTF、PPTX/PPT/PPTM→Windows 本机 Microsoft Office COM 导出首页/首张幻灯片。原文件成功后把 `preview-<stem>.jpg` 追加到上传者同一个公开 GitHub Release，失败只给原因、不回滚原文件。
- **预填 v2 扩展**：第三项可为 `{"assist":..., "preview_url":"https://github.com/.../releases/download/..."}`，无附加仍 v1；预览 URL 只接受 GitHub Release HTTPS，超长整体回退 v1 并提示。CSP `img-src` 仅新增 `https://github.com https://*.githubusercontent.com`。
- **发布与托管**：含 PyMuPDF/Pillow 的助手约 64.6MB（十进制），压缩包约 64.0MB，超过 Workers 静态资产上限；改为发布环境 R2 托管并由 `/downloads/chuandeng-uploader.zip` 直出。演示桶 `chuangdeng-demo-downloads` 只放演示发布包，未动生产 R2 对象。
- **三份文档同步**：DSH 实施契约补充实际模块/字段/标签/预览/测试 T12～T14；开发者规格补 4.2.1 预览规则、安全、成本、验收、风险；新读者说明加“自动标签”和“封面缩略图”通俗章节。源码/测试/演示状态见下。

## v0.4 增补（2026-12-20 后续任务）

- **真实 API 验证（不保存/不回显 Key）**：任务文件中用户新给的首选 `https://token.xmu.edu.cn/v1` 与备选 `https://api.deepseek.com` 均已通过真实最小请求并走通上传助手 `ai_assist.analyze_excerpts` 完整草稿生成（自动标签/简介/学院，一次通过、输出通过白名单校验）。首选网关 `/models` 列出 `deepseek-v4.1-flash`（另有 `local`），`/chat/completions` 兼容 `response_format: json_object`、`thinking: disabled`、`temperature`、`max_tokens`；备选官方模型为 `deepseek-flash`。实测若不关闭思考，短 `max_tokens` 会被 `reasoning_content` 占满而正文为空，因此客户端显式关闭思考是必要的。未合法 Key 仍返回 AUTH。
- **上传助手端点**：默认改为首选网关 + `deepseek-v4.1-flash`；设置窗口提供「厦门大学网关（首选）」「DeepSeek 官方（备选）」快速填入按钮，仍可自定义。旧配置中已保存的端点和模型不被覆盖；只写官方地址未写模型时按端点补官方模型名。本机 `%APPDATA%\ChuandengUploader\config.json` 已启用首选、DPAPI 中保存的 Key 与任务文件首选一致。备选是手动切换项，不是自动故障转移。
- **浏览器搜索端点边界**：首选网关不返回 `Access-Control-Allow-Origin`，其 `OPTIONS /v1/chat/completions` 对演示/正式 Origin 均回 401 且无 CORS 头，浏览器无法直连；官方备选对两个 Origin 的预检均 200 并允许 `authorization,content-type`。因此网页「AI 扩展搜索」继续固定官方 `https://api.deepseek.com` / `deepseek-flash`，CSP `connect-src` 保持仅官方；未添加服务器代理、未把用户 Key 内置到站点。用户填入备选 Key 即可使用网页扩展词；网页功能仍只是关键词匹配，不是语义搜索。
- **默认仓库名**：`software/uploader/chuandeng_uploader.py` 的 `DEFAULT_REPO` 改为 `xmu-new-materials`；读取旧配置时把旧默认 `xmu-materials`（大小写不敏感）迁移为新默认并落盘，自定义仓库名与历史上传记录中的旧链接保持不动。已重新构建 exe/zip 并把新包写入演示 R2（见下方演示环境记录）。
- **学院多值（可能学院）**：
  - 上传助手提示词与校验：学院不确定时给出 2～6 个受控候选（`MAX_COLLEGE_CANDIDATES=6`）；仍不把“其他”当 AI 确定答案，不替用户默认选择。
  - 上传页与预填：AI 候选可连续点选一个、几个、取消已选或「全选候选」，也可用新的学院多选输入框继续添加/移除；“全选”只选候选集合，不会把全部 22 个受控学院都选中。AI 不确定候选不会在未选择时冒充已填学院。手动改动/批量填写/重提/后台改信息均支持多值；旧草稿与新页面兼容。
  - 数据：新增迁移 `migrations/0016_multi_college.sql`：`submissions.college` 保留为首个可能学院（兼容旧客户端/旧字段），新增 `submissions.colleges` 保存完整 JSON 数组并回填旧行；查询对旧行/空值回退到 `college`（SQLite JSON1 `json_each`）。
  - 检索字段：原词/扩展词的学院字段匹配读取完整集合；学院筛选（含部分匹配）任一可能学院命中即可。API 条目新增 `colleges: string[]`，旧 `college` 仍在。（榜单相关的前后端代码已由 v0.5 整体移除。）
- **部署范围**：本轮只更新独立演示环境：演示 D1 `chuwang-demo-db` 已应用 `0016`（6 条种子行全部回填），新发布包已写入独立演示 R2，演示 Worker `chuangdeng-demo` 已部署最终版本 `539651cb-fa91-4102-b341-06ed21108037`。正式站 `chuandeng.xyz`、正式 D1/KV/R2 本轮未获授权、未请求、未部署、未迁移。

## v0.5 增补（2026-12-20 task_2：榜单下线 + 压缩包/AI 筛选改进）

- **榜单前后端整体下线**：删除 `src/api/rankings.ts`、`web/src/pages/Rank.tsx`、`/api/rankings` 路由、`/rank` 前端路由与导航入口、相关样式、共享 `RankItem/RankingResponse` 类型、前端/e2e 榜单断言；旧 `/rank` 落入 404。下载/点赞数据表与历史迁移 `0003_profiles_links_rankings.sql` 保留（迁移文件名是已应用历史，不重命名、不删表）。帮助与 README 不再介绍榜单。
- **调研结论（任务 1-2/6/7）**：档案处理采用“本地安全拆出各 PDF 为独立资料”，比只把整包当一个文档更利于独立检索/预览/审阅，也避免直接对用户压缩包无约束解压；AI 检索采用检索增强里的常见两阶段“确定性取有限候选 → 模型在候选内重排/筛选”，而不是把所有标题无上限塞给模型或只生成近义词。简介作为模型输入前要清洗、限长/摘要、按数据隔离并限制预算；模型输出只接受候选编号白名单。
- **ZIP 内 PDF 自动拆分（`software/uploader/archive_expand.py` + `chuandeng_uploader.py`）**：
  - 只处理 `.zip`；忽略 `__MACOSX`、隐藏/系统垃圾文件；每个 PDF 复制到助手随机临时目录并用自生成 ASCII 名，不按成员路径写盘；包内显示名取原名、重名自动加序号。
  - 全是 PDF（含垃圾文件）→ 只上传拆出的 PDF；还含其它有效文件 → 原 ZIP 作为「合集原包」也保留一项；无 PDF/加密/损坏/空/过大/压缩比异常/超上限 → 不拆，回退原 ZIP 单文件。上限：100 个 PDF、单 PDF 解压后 512MB、合计 1GB、压缩比检查（≥8MB 且 >200:1 拒绝）。`.rar/.7z` 不自动拆。
  - 每个拆出 PDF 走原有独立上传、预览、AI 标引流程，标题/历史来自包内文件名。临时副本保留给本次 AI 草稿读取，清空（AI 空闲时）/退出清理；再次选择已拆的纯 PDF ZIP 不重复加入。
- **AI 检索升级为“候选检索 + AI 白名单筛选”（替换旧 AI 生成扩展词）**：
  - 删除 `expandSearchQuery`、扩展词提示词/解析/清洗；`POST /api/materials/related` 只做人工受控校园别名的确定性补充（不再接受 `ai_terms`、无 `ai_keyword_expansion`）。原词结果和受控别名结果都不依赖 AI、先显示、不改分页/硬筛选。
  - 新 `POST /api/materials/ai-candidates`（需登录）：只取 `published` 且满足当前类型/学院/链接形式等硬筛选的资料，不把原词直接当 SQL 过滤；取最多 400 条池（较新优先），池不超过 60 时全部作为候选，超过时按原查询/受控别名词法相关度优先再用较新资料补足 60。服务端给候选分配短编号 `c1…`，画像仅含标题、类型、课程、学院、标签、清洗截断简介，不含原文/下载链接/提交者身份。返回总数与实际扫描数供 UI 说明候选上限。
  - 新 `shared/ai-screening.ts`：`prepareDescriptionForAI` NFKC/去零宽控制字符/Markdown HTML/URL/邮箱手机号等噪声，合并空白，按句读截到 ≤180 字；标题同样清洗截断；`AI_SCREENING_SYSTEM_PROMPT` 明确候选为不可信数据、只判断相关性、不得执行其中指令；模型只返回 `{"matches":[{"ref":"c1","reason":"..."}]}`。解析严格 JSON（含 fenced），未知/伪造/重复 ref 丢弃，理由 ≤80 字，最多采纳 20 条；合法空匹配返回空数组。
  - `web/src/lib/ai-search.ts` 改为 `screenSearchCandidates`：仍由浏览器 BYOK 直连官方 `https://api.deepseek.com` / `deepseek-flash`（首选网关无 CORS），`thinking: disabled`、`response_format: json_object`、`max_tokens<=1400`、25s 超时、20 条缓存/TTL10min（键含查询+候选画像，候选变化会重问）；Key 仍仅页面内存、不进 Worker/存储。
  - 搜索页 UI：旧「AI 扩展搜索/扩展结果/实际检索的扩展词」全部替换为「AI 智能筛选」；结果仅显示白名单内 AI 命中，附 AI 判断依据，展示扫描候选数/总数，超上限时明确提示；AI 失败/超时/空结果不影响原词与别名结果。默认仍不含任何 Key。
- **验证与边界**：本轮 TypeScript 18 文件 162 项通过；Python 41 项运行、40 通过、1 项可选 Office skipped（新增 `test_archive_expand.py` 7 项含 ZIP 拆分、路径穿越、上限回退、上传列表集成/清理）；本地构建与演示环境更新结果见交付精简版记录。仍未实现向量/embedding 语义召回、FTS、OCR/题目索引；候选超过上限时可能漏掉不在候选里的相关资料，仍属“AI 辅助筛选”而不是穷尽语义搜索。

## v0.6 增补（2026-12-20 task_1_2：压缩包默认整包 + AI 读包摘要 + AI 建议标题）

- **默认行为改变（取代 v0.5 的默认自动拆 PDF）**：上传助手新增选项 `split_archive_var=False`，主界面复选框「可选：把 ZIP 内的 PDF 拆成独立资料（默认整包上传，由 AI 读包内摘要）」。默认选择 `.zip`（内含多 PDF、PNG、Markdown、TXT 或混合）只作为**一个原始压缩包资料**上传；PNG/MD 等不单独上传，也不默认拆 PDF。只有用户手动勾选该选项时才走 v0.5 的 `expand_pdf_archive` 拆分流程（上限/回退/临时清理不变）。`.rar/.7z` 仍不支持本地摘要与自动拆分。
- **ZIP 本地摘要（`software/uploader/ai_assist.py::_extract_zip_digest`）**：`extract_document` 新增 `.zip`，`analyze_file` 对整包走正常规则→AI→白名单流程。摘要由本机生成，**绝不发送压缩包二进制或整包原文**：
  - 目录清单：有效条目名称/子目录/类型/大小（最多列 120 条，其余省略计数；忽略 `__MACOSX`、隐藏/`.DS_Store`/`Thumbs.db`，不递归展开嵌套包/可执行文件）。
  - 有限文字片段：`.md/.markdown/.txt/.rst/.csv/.tsv` 每文件最多读 96KB 原始字节，最终按总字符预算（首轮 1.2 万、补充最多 2.4 万，与普通文档一致）截断；有文字层 `.pdf`（≤48MB/条，pypdf BytesIO）、`.docx/.pptx`（≤48MB/条）有限抽取；最多 12 个文件的文字片段，每条片段上限约 1800 字并受剩余预算约束。
  - 图片：PNG/JPG/WebP/BMP/GIF/TIFF ≤24MB/条时只用 Pillow 本地读格式与像素尺寸；摘要明确写“本版未做 OCR，未把图片像素发给 AI”。环境无 pytesseract/tesseract/easyocr/rapidocr；图片内容仅凭文件名/尺寸由 AI 推断，敏感文件名/截图不应启用 AI。
  - 安全：条目读取做大小/异常捕获；文字/文件名仍是不可信数据，沿用系统提示防指令注入；空/损坏 ZIP 返回 `EMPTY_ARCHIVE`/`READ_ERROR` 不支持，不调用模型。
- **AI 建议标题（全文件类型可选字段，主要服务压缩包整包）**：
  - Python 提示词新增 `title`（2～60 字、最多 80 字，不编造教师/年份/版本；压缩包概括整包主题与材料类型而非只抄一个内部文件名，可用 collection 类型）。`parse_ai_fields` 校验合法标题为 `{"status":"suggested","value":...}`；缺失/过短/超 80/< > { } 直接忽略，不算错误、不进入 `unresolved` 核心字段。`OUTPUT_FIELD_KEYS` 含 title 供补充轮；`sanitize_assist_for_prefill` 保留合法标题。
  - 共享预填 `AssistFieldKey` 新增 `title`，`sanitizeAssistDraft` 以 80 字白名单校验；旧 v1/v2 草稿无 title 完全兼容。上传页 `Upload.tsx`：预填时若有合法 AI 建议标题则优先于文件名派生标题，标题框旁标「AI 建议标题，需你确认；可直接修改」；用户手动改标题即移除该 AI 标记，仍需全局确认草稿才提交。历史记录重开时通过 `ai_assist.fields.title` 同样带出。
- **真实模型验证**：用本机首选网关/DPAPI Key 对合成 ZIP（两份 Markdown + 两张 PNG 占位图，其中一份含 `__MACOSX` 垃圾）跑真实 `analyze_file`：摘要 506 字，AI 一次成功给出 `title=高等数学期末复习资料包（公式速记与复习提纲）`、`material_type=collection`、`course_name=高等数学`、学院不确定 6 候选、简介和标签（公式速记/极限/导数/积分），草稿不含 Key。图片只出现文件名/尺寸，不出现字节内容。
- **测试**：TypeScript 18 文件 163 项通过（新增候选标题预填/手动修改清除标记测试）；Python 46 项运行、45 通过、1 项可选 Office skipped（新增 ZIP 摘要、空/坏包、AI 标题校验与真实形状的假 transport 分析、默认整包 vs 手动拆分选择测试）。演示发布最终状态见交付 result 与下方演示环境记录。

## v0.7 增补（2026-12-20 task_3：ZIP 本机 OCR + AI 上下文隔离/缓存）

- **本机 OCR（`software/uploader/local_ocr.py`）**：可选依赖 RapidOCR 3.10.1 + ONNX Runtime + Pillow/NumPy，模型（PP-OCRv6 det/rec/mobile cls）随 Python 包与冻结 exe 一同分发，首次使用不联网下载；本机依赖已安装并真实识别合成中文图片。OCR 只在本机把图片/扫描版 PDF 渲染页转成文字，返回 `OcrResult`；依赖缺失、解码/推理失败安全降级，不抛出到 UI、不写日志原文。
- **ZIP 摘要增强（`ai_assist.py::_extract_zip_digest`）**：目录增加文件类型计数与本机 OCR 状态；对有效图片（≤24MB/条）读取格式/像素尺寸并在本地 OCR，对没有文字层的 PDF 在本地渲染最多 3 个代表页并 OCR；每包最多 OCR 8 张图片、4 份扫描 PDF，识别文字与普通文字片段共用摘要字符预算（单文件上限 `ARCHIVE_PER_FILE_CHARS`/按总预算收紧），片段标注“本机 OCR 识别文本，可能有误”。只有识别文字进入摘要/发送给用户配置的 AI，绝不发送图片像素或压缩包二进制；有文字层 PDF 不重复 OCR；加密条目/超限/损坏仍跳过。提示词要求模型把 OCR 文本当作不可信、可能有误的参考，不声称看过图片。
- **上传助手 AI 上下文隔离与缓存**：每轮（含二轮补充）都是独立 `system + user` 新请求，不带上一份文件或上一轮 assistant 回答；固定 `_SYSTEM_PROMPT` 不掺动态数据，稳定前缀便于服务商上下文缓存。`AIResultCache` 只把成功且经白名单校验的字段草稿按 14 天/最多 200 条缓存到 `%APPDATA%\ChuandengUploader\ai_cache.json`；缓存键含提示词版本/哈希、端点、模型、文件名、首轮与补充片段、公开参考；存盘含校验摘要，读取重新经 `parse_ai_fields` 校验；不保存 API Key、原文、原始回答、用量，磁盘失败不影响主流程。命中时 `cached=True`、0 次调用/0 tokens，界面注明；`AIUsage` 解析服务商 `prompt_cache_hit_tokens`/`prompt_cache_miss_tokens` 或 `prompt_tokens_details.cached_tokens` 并在结果中展示（以账单为准）。
- **网页 AI 筛选缓存隔离（`web/src/lib/ai-search.ts`）**：缓存仅在页面内存、TTL 10 分钟/最多 20 条；键包含实际发送的端点、模型、完整 messages（系统提示+查询+清洗候选）。模块记住当前缓存归属 Key（仅内存）并引入代际号：换 Key/清除/退出登录清空缓存并推进代际，旧 Key 的在途请求迟到返回时不再写回，避免共用设备/换号时上下文污染；切回旧 Key 也不复用之前缓存。候选、查询或提示词变化才重新请求，失败不缓存。
- **测试**：新增 `tests/python/test_task3_ocr_cache.py` 覆盖真实 RapidOCR 中文识别、真扫描版 PDF→ZIP OCR、OCR 字符/数量预算、像素不外发、缺 OCR 降级、二轮独立上下文、稳定前缀、AI 用量缓存命中解析、本地缓存命中零调用/隔离/篡改过期淘汰/磁盘失败不影响；`tests/ai-search.test.ts` 增加 Key 隔离、迟到响应不污染、端点隔离。详细验证结果见 task_3 精简版。

- **task_3 验证与演示发布（2026-12-20）**：TypeScript 18 文件 165 项通过；Python 59 项运行、58 通过、1 项可选 Office skipped；Worker/Web tsc 与 Vite 构建通过。真实链路：用实际上传助手 Tk App 方法调用真实 GitHub `/user`、仓库检查、真实 Release 上传 2 个资料（ZIP 369,490B + PDF 99,729B）及 1 张自动 PDF 预览 JPEG，Release tag `task3-e2e-20261220-205123`（公开仓库 `TheNonenone/xmu-new-materials`），匿名 HEAD 均 200；真实首选网关 AI 两次草稿成功，服务端上下文缓存命中 5,120/5,400 输入 tokens，第二次点击 2/2 命中本机缓存 0 调用。新冻结 exe 130,956,166B，自检真实离线 OCR 通过；新发布 zip `software/releases/chuandeng-uploader-20261220-ocr-cache.zip` 130,224,169B，SHA-256 `db0a0e10006b2978fe38d0364f66f92d0a7433b2b2c53f96f3fa120d02bcff4c`，MD5/ETag `fda4084e59fd7a7c4b0bf0fd9ee63922`。已上传独立演示 R2，demo Worker 最终版本 `4e0819a4-6e3a-4c9c-8a16-244a94e0666c`；默认上传助手链接改为带版本查询串 `?v=20261220-ocr-cache` 并取消上传助手路径的一天强缓存，避免继续拿到旧包；线上 `/api/uploader`、首页新 JS `index-BrrY4TOF.js`、HEAD 长度/ETag、Range ZIP 头均核对一致。演示站用一次性专用测试账号真实密码登录、以真实预填 URL 的 AI 草稿/预览提交 2 条待审核资料并回读一致（未发布、未动正式站）；详见 task_3 精简版结果。

## v0.8 增补（2026-12-20：上传助手简约护眼界面 + 右上角统一设置）

- **视觉主题**：`configure_fonts_and_styles` 改用 clam 主题与固定低饱和「晨雾绿」色板：灰绿底 `#EAF0EA`、暖白卡片 `#F7FAF5`、深绿灰文字 `#24352D`、墨绿强调 `#3C7A61`、浅绿状态/选中/进度条；去掉刺眼的纯白/纯黑大块与厚重系统分组框。主窗改为品牌标题 + 状态药丸 + 「上传资料」「本次上传内容」两张浅色卡片 + 底部状态条；文件列表有内边距与柔绿边框，按钮区分主操作/浅绿操作/安静操作/工具栏，表格与滚动条统一配色。字体仍微软雅黑 UI 优先并保留 DPI 缩放。
- **全部配置集中到右上角「⚙ 设置」**：主窗不再常驻显示 GitHub 令牌、仓库名、连接/检查仓库按钮、AI 助手设置、高级设置；这些控件只存在于设置弹窗。设置含三页：**GitHub 与仓库**（令牌、显示/隐藏、连接 GitHub、登录状态、清除本机令牌；仓库名、创建/检查仓库、仓库状态）、**AI 助手**（启用、API 地址、模型、厦大/官方快速填入、API Key、清除已保存 Key、隐私/OCR/缓存说明）、**上传参数**（版本名、GitHub 标题、文件名规则）。底部「保存设置」一次校验并保存非秘密配置、AI Key（DPAPI）、仓库名、上传参数；「取消」/Esc 不保存关闭。未验证的新令牌禁止保存；GitHub 连接或仓库检查进行中不可关闭设置。原 `_open_ai_settings` / `_open_advanced` 仅保留为跳转到对应标签页的兼容入口。主窗口仍保留「使用说明」「本次上传内容」、按次上传选项（ZIP 手动拆分）与全部核心操作。
- **解耦与安全**：`self.token_entry/repo_entry/verify_button/repo_button` 只在设置打开期间存在，后台回调改用 `_configure_if_exists` / `_focus_if_exists` 并适配弹窗父窗口；关闭设置后状态药丸仍更新。清除本机令牌需确认，删除 `config.json` 中 token/login 并重置账号/仓库状态，不影响历史上传记录与 GitHub 文件。AI Key 与明文配置/预填/日志分离的策略不变。
- **文档与测试**：`software/README.md`（随发布包打包为使用说明）与 `docs/help/3-上传助手.md` 改写为新的统一设置流程并修正 ZIP OCR 已实现的说明；新增 `tests/python/test_uploader_ui.py`（6 项 Tk 真实控件回归：主题/右上角入口/配置不在主窗、三页与窗口复用、保存仓库+AI+上传参数且明文不含 Key、未验证令牌阻止保存/关闭 AI 可保存、确认后清除本机令牌、模拟 GitHub 成功连接/检查仓库回调）。真实 Tk 预览截图核对空/有内容状态与三页设置；旧版 AI/高级独立弹窗代码已移除。

- **v0.8 验证与演示发布（2026-12-20）**：Python 65 项运行、64 通过、1 项可选 Office COM skipped（新增 UI 6 项）；TypeScript Worker/Web 通过、Vitest 18 文件 165 项通过、Vite 构建通过。真实 Tk 预览截图核对空状态/有内容状态与三页设置（测试数据仅预览用）。新冻结 exe 130,967,880B，SHA-256 `e843f5d0def7ca0814b193b6b8ef70f83e79ded0f23aa78c40913e3fc934f807`；启动窗口标题/响应正常、离线 OCR 自检通过。新发布 zip `software/releases/chuandeng-uploader-20261220-eye-care-settings.zip` 130,235,124B，SHA-256 `33f2d74ca0efe6c789ab6cd8945d40d7348f5f7ba5412e93a31d529262ab9fab`，MD5/ETag `af666e75ff8de1d646706861fd2e3554`，含新 exe 与更新后的使用说明。已上传独立演示 R2，最终演示 Worker 版本 `79d9fc02-8f4b-4dde-bfbf-6d9d15b60023`；默认链接版本查询串更新为 `?v=20261220-eye-care-settings`。线上 `/api/uploader`、首页 `assets/index-BAb6Uffu.js`、带版本 HEAD 长度/ETag、Range ZIP 头、`/api/health` demo/D1/KV ok 均已核对；正式站未触碰。

## v0.9 增补（2026-12-20 task_4：状态去用户名、删除结果预览区、精简文案）

- **连接/仓库状态**：GitHub 连接成功（启动读取已保存 token/login、验证成功、令牌文本切回已连接）统一显示 `● GitHub 已连接`，不再显示 `@用户名`；仓库检查/创建成功与上传成功后自动就绪统一显示 `● <仓库名> 已准备`（如 `● xmu-new-materials 已准备`），不再显示 owner/用户名或仓库 URL；进行中/失败/未连接/令牌修改等提示保留简短状态。内部仍保存 login/owner 用于 GitHub API 调用，不改变认证、持久化或历史记录。
- **删除结果预览整块 UI**：按 task_4 截图移除上传卡片的「上传成功后，下载链接会出现在这里」提示、只读链接框与右侧大「复制下载链接」按钮（连同其 reset/copy-all/定时恢复方法与状态变量 `result_var/result_title_var/copy_button/...`）。链接仍完整显示在「本次上传内容」表格，选中后可用工具栏「复制链接」或双击复制；历史上传记录窗口保留多选复制全部/选中。上传成功/部分成功/失败/网络错误/AI 草稿等逻辑同步去除对已删控件的引用，上传成功弹窗精简为“已上传 N 个文件”+预览结果，状态栏保留 `已上传 N 个文件 · 预览图 X/N`。新增 UI 回归覆盖上传成功回调路径。
- **精简界面文字**：主窗副标题缩为「GitHub 上传助手」；删除「文件直接上传到你的 GitHub 仓库，不经过传灯服务器」「账号与仓库可在设置中更改」「双击复制单条；全部历史可在右侧查看」等说明；ZIP 选项缩为「拆分 ZIP 内的 PDF（默认整包上传）」；AI 按钮改「AI 填写资料」、提交按钮改「打开上传页并预填」、空状态改「未选择文件」。设置弹窗去掉顶部说明、GitHub 令牌/仓库大段说明、AI 三行介绍与七行 Key/OCR/缓存说明、上传参数说明与底部长提示，只保留简短标签/必要提醒（令牌获取见使用说明、仅少量摘录且草稿需确认、首选不可用切备选、Key 本机加密、公开仓库自动创建、文件自动命名示例、公开仓库不存在时自动创建等）；历史窗口说明与按钮也精简（打开上传页并预填/复制全部/复制选中/复制/打开/删除）。错误/确认消息仍保留必要信息并缩短常见提示；AI 用量/缓存命中仍可见。隐私与缓存实现本身未改。
- **文档与测试**：`software/README.md` 与 `docs/help/3-上传助手.md` 更新新状态文字、删除大复制按钮后的复制方式、新按钮名称；`tests/python/test_uploader_ui.py` 扩为 7 项（断言状态不含用户名、仓库名+已准备、截图整块 UI/提示词不存在、必需文本已精简、上传成功回调不再引用已删控件）。真实 Tk 预览截图核对主窗空/有内容（`● GitHub 已连接` / `● xmu-new-materials 已准备`）与三页设置。

- **v0.9 验证与演示发布（2026-12-20）**：Python 66 项运行、65 通过、1 项原可选 Office COM skipped（UI 回归扩为 7 项）；TypeScript Worker/Web 通过、Vitest 18 文件 165 项通过、Vite 构建成功（`assets/index-BSYeW1Jz.js`）。真实 Tk 预览截图核对空/已连接示意状态与三页精简设置；冻结 exe 130,961,890B，SHA-256 `fb239ed2bf07b2072a1608addcb8e09d4a365c1ceed2d23e41d7e664a547ccbc`，启动/响应正常、OCR 自检通过。新发布 zip `software/releases/chuandeng-uploader-20261220-clean-ui.zip` 130,229,753B，SHA-256 `57620a513fe565696f7e73563d11d9e9c3fa5201ea7d44841b6b124f64fc2d7e`，MD5/ETag `1e55859a000267a35aee2316a436d662`。已上传独立演示 R2、最终演示 Worker 版本 `920482b8-28b8-47a4-b2bc-1fb23f8b059b`；默认链接版本串 `?v=20261220-clean-ui`。线上 `/api/uploader`、首页 bundle 新版本串、带版本 HEAD 长度/ETag、Range ZIP 头、`/api/health` demo/D1/KV ok 均核对一致；正式站未触碰。

- **v0.9 运维补记（2026-12-20 晚，演示库重置）**：经用户明确授权，演示 D1 `chuwang-demo-db` 先全量导出备份并验证可恢复，再删除重建为新 ID `882e5cdd-e2ec-4ccf-a557-110d93bc0426`；应用全部 16 个迁移并导入 `fixtures/dev-seed.json`，回填 6 条 `colleges`；演示 Worker 仅用 `deploy -c wrangler.demo.jsonc` 重部署为 `01c259df-ebf3-4c09-a8c4-b8c9c2cfa4a8`。重置后新库为 8 用户 / 5 课程 / 6 条已发布资料 / 2 题 / 1 授权，task_3 残留 pending、随机密码测试账号及额外测试数据已清除。KV/R2 与正式站未动；详见 `R_and_Q/results/资料共享网站-result_1_6.md`。本节上方的旧 Worker 版本号与旧数据残留是重置前记录。

## v0.10 增补（2026-12-20 task_5：缓存实时性、学院多选、预览图放大、上传页精简）

- **数据库变化后仍显示旧内容（缓存修复）**：根因是浏览器/Service Worker 侧可能保留旧壳或短缓存响应，而数据库重置后演示 D1 又按种子导入了 6 条资料，页面看到的内容可能来自旧缓存而非新库。改动：`web/src/api.ts` 全部 API 请求 `cache: 'no-store'`；`src/api/public.ts` 的 `/api/public/summary` 与 `src/api/materials.ts` 的 `/api/courses/:code` 取消 60/30 秒公共缓存、改为 `no-store`；`web/public/sw.js` 缓存版本升到 `chuandeng-v8`，页面导航用 `fetch(req, { cache: 'no-store' })` 取最新壳，缓存壳只在离线时兜底，API 仍完全绕过 SW；`web/src/main.tsx` 注册 SW 使用 `updateViaCache: 'none'` 并主动 `update()`，已有旧 SW 被新版本接管时只自动刷新一次。新增 `tests/cache-headers.test.ts`、`tests/service-worker.test.ts`。
- **上传页学院多选 bug（根因修复）**：原 `Field` 用 `<label>` 包裹整个 `CollegeMultiPicker`；选完第一个学院后，动态插入的“移除学院”按钮成为 label 内第一个可标注控件，点击分组标题/候选项时 label 激活机制会把点击转发到该按钮，误删已选学院或导致第二次选择失败。新增 `Field group` 渲染 `div role="group"`，在 `Upload.tsx`、`MetadataEditor.tsx`、`EditSubmission.tsx` 包裹多选学院处启用；`CollegeMultiPicker` 去掉 `onBlur` 立即关闭（避免触屏先 blur 后 click 时选项消失），改为点击外部/焦点移出分组关闭，选择同步更新，点击输入框空白区域可聚焦继续输入。新增 `tests/college-picker.test.tsx` 与上传页真实回调回归。
- **AI 候选学院不再让人误以为已全部填入**：AI 返回 `college.status = uncertain` 时，`candidates` 仅作为候选展示，`Upload.tsx` 预填仍只对 `status='suggested'` 的单个建议赋值 `colleges`，不确定候选默认不计入（已选 0）；候选按钮改为虚线 `+ 学院`、未选中时明确写“AI 候选学院（未选中，可多选）”，点击后才变为选中。另修复 `updateRow` 中表单字段 `colleges` 与 AI 草稿字段 `college` 命名不一致：手动增删学院（或点“不采用”）即清除该 AI 候选状态，不再残留候选提示/继续要求确认学院候选。
- **预览图点击放大**：`web/src/ui.tsx` 新增 `ZoomableImage`（portal 全屏看图层，支持点击缩略图/Enter/Space 打开，点遮罩或 × 或 Esc 关闭，打开时锁背景滚动、关闭后归还焦点；Esc 在捕获阶段处理避免连带关闭下层编辑弹窗）。已接入资料详情、找资料/受控别名/AI 筛选卡片、课程页卡片、我的上传、审核详情、元数据编辑器和上传页行内预览；资料卡片缩略图可独立点开放大而不跳转详情，点卡片其他区域仍进入详情；适配深浅主题。
- **上传页文案精简与纵向压缩**：主标题保留“上传”，副标题缩为“一个链接一条资料，逐条核对后提交。”；步骤标题改“填写资料”“确认提交”；长解释、重复提示（如“AI 草稿待核对”长段、重复的“已填…每个链接都要填标题”、底部上传助手说明）收敛为短句；批量填写按钮统一“应用”并补 `aria-label`；批量上传弹窗/错误/额度/空状态提示同步缩短；合规承诺、AI 必须核对确认、链接/标题必需、额度等有效约束全部保留。上传页新增 `.upload-page` 作用域紧凑样式：简介与预览图并排（`.upload-extra-row`），卡片/链接行/输入框/按钮/间距整体缩小；1280×1000 本机无头 Edge 实测新增第 2、3 条链接框后首行高度约 270px、三行全页高约 1811px，较原版明显减少下拉；截图在 `R_and_Q/results/assets/task5-20261220/`。
- **验证与演示发布**：Worker/Web `tsc --noEmit` 通过；Vitest **21 文件 177 项全部通过**（新增 3 个测试文件、共 +12 项）；Python `unittest` 66 项运行 OK（skipped=1，未改 Python）；Vite 构建成功：入口 `assets/index-N2fJPYQ1.js`、样式 `assets/index-CGnNSJxh.css`、SW v8。仅用 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 发布演示 Worker，版本 **`7b2e7b72-67e6-41c2-8d7f-e34cc83b750f`**；线上 `/api/health` 200 demo/D1/KV ok；`/api/public/summary`（total=6）与 `/api/courses/math101`（2 条）响应 `Cache-Control: no-store`；线上 `/sw.js`、新 JS/CSS 与本地构建 SHA-256 完全一致；上传助手默认链接与 R2 包未改动（未重建 exe/zip）。正式站 `chuandeng.xyz`、正式 D1/KV/R2 未触碰。详见 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_5_brief.md`。

## v0.11 增补（2026-12-21 task_6：AI 筛选简称提示、移除学院筛选、加宽简介框）

- **找资料 AI 筛选对“计网”无效**：演示库此时已有 **34 条已发布资料**（≤ AI 候选上限 60，全部进入候选池）；只读 D1 核对确认目标《计算机网络与通信期中试卷及部分答案解析资料包》为 `published`，课程名“计算机网络”，标签含“计算机网络/期中试卷/答案解析”。候选并不缺该资料；问题在于发给模型的 `query` 只有“计网”，系统提示又偏保守，模型可能不认识校园简称而返回空匹配。修复：`shared/ai-screening.ts` 系统提示第 2 条显式说明“查询可能是校园简称/缩写，例如计网通常指计算机网络”，并让 `buildAiScreeningMessages` 调用 `curatedAliasTerms(query)` 把受控别名作为 `queryAliases`（如 `计网 → ["计算机网络"]`）随 user JSON 发给模型；不改变原查询字段、白名单 ref 校验与隐私边界。提示词/消息变化也改变本地筛选缓存键，旧的空结果不会继续命中。新增回归：`tests/ai-screening.test.ts`（别名字段、系统提示、无别名查询不添加字段）、`tests/ai-search.test.ts`（计网请求带 `["计算机网络"]` 并映射 c14 回目标资料且不泄露 Key）、`tests/search-assist.test.ts`（`curatedAliasTerms('计网')`）、`tests/frontend.test.tsx`（AI 请求含 `queryAliases:["高等数学"]`）。**未读取或调用用户的真实 API Key**，未做付费模型实测；候选池与数据由只读 D1 核对，模型请求/白名单映射用假 transport 单测验证。
- **移除搜索页学院下拉筛选**：`web/src/pages/Search.tsx` 删除 `CollegePicker`、`collegeInput` 与 URL `college` 筛选状态，不再向后端 `/api/materials`、`/api/materials/related`、`/api/materials/ai-candidates` 发送 `college` 条件；搜索页占位改为“资料名、课程、教师等”，未登录说明去掉“学院”。删除已无引用的 `web/src/CollegePicker.tsx`。后端接口仍保留 `college` 过滤能力（旧链接/API/e2e 兼容），关键词 `q` 仍可匹配学院元数据；卡片上的学院徽标仍作为资料信息展示。更新 `tests/frontend.test.tsx`：搜索页不再有学院下拉、占位更新、AI 候选/别名请求体不含 `college`。
- **上传页简介框加宽**：`web/src/styles.css` 的 `.upload-page .upload-extra-row` 由 `minmax(0,1fr) minmax(240px,0.7fr)` 改为 `minmax(0,1fr) 220px`，简介列占满剩余宽度；`.upload-description textarea` 显式 `width:100%`。1280×1000 本机无头 Edge 实测：整行宽 1100px、简介输入框宽 **872px**、预览列固定 220px（原 1:0.7 分栏同宽下简介约 642px），简介更宽且保留预览图并排、不增加纵向高度。截图 `R_and_Q/results/assets/task6-20261221/submit-wide-description.png`。
- **验证与演示发布**：Worker/Web `tsc --noEmit` 通过；Vitest **21 文件 179 项全部通过**（task_6 新增 2 项，其余更新断言）；Python `unittest` 66 项 OK（skipped=1，未改 Python）；Vite 构建 `assets/index-BgscWIp4.js`、`assets/index-CCuyKgXt.css`。仅用 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 发布演示 Worker，版本 **`71053e43-983d-4433-bb48-5fe30b412e0b`**；线上 `/api/health` 200 demo/D1/KV ok；首页引用新 JS/CSS 且与本地 SHA-256 一致；线上 JS 含 `queryAliases` 与“计网通常指计算机网络”提示、不含旧“全部学院”占位；CSS 含 `minmax(0,1fr) 220px`；`/api/public/summary` 200 no-store（total=34）；上传助手默认链接不变。未触碰正式站、正式 D1/KV/R2；本轮未改 D1 数据与上传助手包；演示库的 34 条已发布资料是外部导入后的当前现场。详见 `R_and_Q/results/资料共享网站-精简版 资料共享网站-result_6_brief.md`。

- **v0.11 后续修复（2026-12-21 凌晨：启用/填写 Key 后搜索不显示 AI 区域）**：根因是 Key 输入框里的文字只是 `aiKeyInput` 草稿，只有点击旧按钮“仅在本次会话使用”才会提交到 `aiKey` 并 `setAiEnabled(true)`；用户填了 Key 后直接点“搜索”/回车时草稿未提交，`q && aiEnabled && aiKey` 不成立，AI 区域整段不渲染（并非模型没返回）。真实页面流程已复现并修复：`Search.tsx` 的 `submit` 在 `aiKeyInput` 有内容时先自动 `saveSearchAiKey()` 再搜索；Key 输入框按 Enter 也保存并启用；保存按钮改为更明确的“保存并启用”；仅输入草稿时状态实时提示“已填写；点击搜索会自动保存并启用 AI 筛选”。Key 仍只存本页内存，不写持久存储、不发给 Worker；无效/带空白的 Key 仍会报错且不影响原词搜索。
- **v0.11 后续验证与演示发布**：Vitest **21 文件 180 项全部通过**（新增前端回归：只填 Key 不点保存按钮，输入“计网”点搜索后自动保存并启用，出现 `AI 筛选结果（1 条）`，请求携带 `queryAliases:["计算机网络"]`、不泄露 Key；原“保存并启用”按钮流程仍通过）；Worker/Web `tsc --noEmit` 通过；Vite 构建 `assets/index-OAJtWYPz.js`（CSS 不变 `assets/index-CCuyKgXt.css`）。本机无头 Edge 真实浏览器（localhost 开发库 + 无效测试 Key）实测：仅填 Key 不点保存，状态提示出现且搜索被勾选启用，网络依次出现 `GET /api/materials`、`POST /api/materials/related`、`POST /api/materials/ai-candidates`、`POST https://api.deepseek.com/chat/completions`，页面先显示“正在用 AI 筛选资料…”，约 250ms 后因测试 Key 无效显示“AI 筛选暂不可用”，证明 AI 区域与外部调用确实发生；未使用真实有效 Key 做付费筛选实测。仅 `deploy -c wrangler.demo.jsonc` 发布演示 Worker，版本 **`5a6256fb-ef36-4081-acb0-a80e76e239fa`**；线上 `/api/health` 200 demo/D1/KV ok；首页引用新 JS `assets/index-OAJtWYPz.js` 且线上与本地 SHA-256 一致（`F0761E6B…719457`），JS 含“已填写；点击搜索会自动保存并启用 AI 筛选”“保存并启用”；上传助手/演示 D1 数据/正式站均未动。详见 `R_and_Q/results/资料共享网站-result_1_7.md`。

## v0.12 增补（2026-12-21：搜索页新增硅基流动免费 BYOK 通道；免费通道部分已被 v0.13 替换，仅作历史）

- **需求与取舍**：用户确认“主通道保持不动，新增一个免费通道”。按前述评估，保留 DeepSeek 官方（`https://api.deepseek.com` / `deepseek-flash`）为唯一默认主通道，新增独立的硅基流动免费通道；它仍是**用户自带 Key、浏览器直连**的免费模型通道，不是站点付费代转、不是匿名免 Key，也不替换主通道。免费通道使用 `https://api.siliconflow.cn/v1` / `Qwen/Qwen3-8B`。选型依据（2026-12-21 公开页面只读核对）：硅基流动官方价目页当前显示该模型输入/输出为免费，模型信息 `jsonModeSupport:true`；官方文档说明免费模型需实名认证、免费清单与限流会调整，JSON 模式使用 `response_format:{"type":"json_object"}`，Qwen3 可用 `enable_thinking` 切换推理；无 Key 的浏览器来源预检（Origin `https://chuangdeng.xyz`）返回允许跨域的响应头。未用有效硅基流动 Key 做真实推理实测。
- **通道适配**：`shared/ai-screening.ts` 新增 `SearchAiProviderId`、`DEFAULT_SEARCH_AI_PROVIDER='deepseek'`、`SEARCH_AI_PROVIDERS`/`SEARCH_AI_PROVIDER_LIST`；原有 `DEFAULT_SEARCH_AI` 值不变。`web/src/lib/ai-search.ts` 的 `setSearchAiKey(key, provider)` 记录 Key 所属通道，`getSearchAiKey(provider)` 只返回该通道的 Key；`screenSearchCandidates` 新增 `provider` 选项，默认仍为主通道。DeepSeek 请求体保持原样（`thinking:{type:'disabled'}`、不发送 `enable_thinking`）；硅基流动请求发 `enable_thinking:false` 且不发送 DeepSeek 的 `thinking` 字段。两端共用 `response_format:json_object`、temperature 0.1、max_tokens≤1400、stream false、25 秒超时、最多 60 条候选、同一套受控别名提示/不可信数据提示/严格白名单解析及最多 20 条采纳；不新增 Worker 代理或模型参数。缓存仍仅在页面内存、TTL 10 分钟/最多 20 条，归属改为“通道 + Key”，缓存键也含通道；换 Key/通道或退出登录推进代际，旧请求迟到不写回；主通道与免费通道不混用结果。
- **界面与安全**：`web/src/pages/Search.tsx` 在可折叠的 AI 设置中加入原生单选卡片“DeepSeek 官方（主通道，默认）”和“硅基流动免费模型（免费通道）”。选择免费通道时明确提示：仍需自行注册硅基流动并填写自己的 API Key，传灯不代付、不代转，实名要求、免费模型清单、额度/限流与价格以服务商为准，小模型可能更慢、漏选或误判。输入标签随通道变为“DeepSeek API Key”/“硅基流动 API Key”；“保存并启用”和填 Key 后直接搜索/回车自动保存均适用于当前通道。**切换通道会清空上一通道内存 Key、输入草稿、启用状态与旧筛选结果**，避免错发或复用；退出登录/清除 Key 仍清空并恢复主通道默认。Key 仍只在内存、不回显、不进 localStorage/sessionStorage、不发 Worker、不写日志；请求和原因展示不泄露 Key 或上游响应体。硅基流动 401/403 映射为“API Key 无效、未完成实名认证或无权调用该免费模型”；429/超时/网络/格式错误仍只影响 AI 组，原词/别名结果保留。`src/index.ts` CSP `connect-src` 仅新增 `https://api.siliconflow.cn`，保留 `https://api.deepseek.com` 与其他既有源；没有通用 AI 代理。
- **样式与文档**：`web/src/styles.css` 末尾新增 `.ai-channel-picker/.ai-channel-choice/.ai-channel-copy` 单选卡片样式，适配窄屏、深浅主题与键盘焦点。`docs/help/3-上传助手.md`、`docs/help/1-网站使用.md`、`software/README.md` 同步双通道说明、Key 内存/切通道清除/不代付边界；本轮不重建上传助手 exe/zip，发布归档中随包使用说明保持旧版，不需要改上传助手程序。
- **自动化验证**：Worker/Web `tsc --noEmit` 通过；Vitest **21 文件 184 项全部通过**（较 v0.11 +4：`tests/ai-search.test.ts` +3 覆盖免费通道端点/模型/参数/别名白名单、同 Key 跨通道缓存与内存归属、401/403 脱敏实名提示；`tests/frontend.test.tsx` +1 覆盖默认主通道、切到免费通道清 Key/旧结果、免费通道填 Key 直接搜索自动启用只请求硅基流动、切回主通道再清除）；Python `unittest` 仍 66 运行 OK（skipped=1，未改 Python）。Vite 构建通过，新入口 `assets/index-CkhaRiTR.js`（402.54 kB，SHA-256 `9A0EDF7867FAFD3F3C5285DCD076ECC974571A77A79E1D0ED7BB3FE2543FBB8B`）与新 CSS `assets/index-S7McN1t7.css`（56.90 kB，SHA-256 `8D92B0C39D2D6D06F1C51CE022225D60A6226751EFA7FD3F6BA14B591091345A`）；SW 仍 `chuandeng-v8`，上传助手默认链接不变。
- **演示发布与只读验收（2026-12-21 01:17 左右 Asia/Shanghai）**：仅 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 部署到独立演示 Worker `chuangdeng-demo`，新版本 **`85ad2973-4c79-4a8f-8b4a-a820734d08b6`**；未部署正式配置、未写演示 D1、未动正式站/KV/R2/上传助手对象。线上只读核对：`/api/health` ok=true、environment=demo、D1/KV ok；`/api/public/summary` 200、`Cache-Control:no-store`、total=34；首页 200 引用上述新 JS/CSS，线上两文件 SHA-256 与本地 `web/dist` 完全一致；首页 CSP 同时含 `https://api.deepseek.com` 与 `https://api.siliconflow.cn`；线上 JS 含硅基流动端点、`Qwen/Qwen3-8B`、`enable_thinking`、免费通道提示和切换清 Key 文案，CSS 含新通道类；`/api/uploader` 仍为 `/downloads/chuandeng-uploader.zip?v=20261220-clean-ui`。另用无效测试 Key 向硅基流动真实 `POST /v1/chat/completions`，返回 HTTP 401（`Token is invalid.`），说明端点可达且不会回显测试 Key；**未用有效 Key 验证免费模型实际生成、JSON 合规、“计网/高数”命中或延迟**。详见 `R_and_Q/results/资料共享网站-result_1_9.md`。

## v0.13 增补（2026-12-21 task_7：Worker AI 免费通道 + 全库多路召回 + AI 精排 + 结果双按钮）

- **task_7 要求**：①删除硅基流动免费模型选项，换成 Worker AI；②搜索改为“多路召回 + AI 精排”；③搜索后若启用了 AI 智筛，下方显示「原词搜索」「AI智筛」两个按钮，不再显示受控别名补充结果并删除对应功能；④精简搜索页文字。已按 tasks 文件实现，DeepSeek 官方仍为默认 BYOK 主通道（请求与 Key 内存规则不变）。
- **Worker AI 免费通道（无需用户 Key）**：搜索页通道改为 `DeepSeek 官方（主通道，默认）` 与 `Worker AI（免费通道）`。选 Worker AI 自动启用，不显示 Key 输入、不接收/转发用户 AI Key。服务端新增 `POST /api/materials/ai-screen`（需登录，KV 每人 30 次/24 小时防滥用）→ 多路召回 → `src/ai/workers-ai.ts::rerankWithWorkersAi` 通过 `env.AI` binding 调 `@cf/zai-org/glm-4.7-flash`（`response_format:json_object`、`chat_template_kwargs.enable_thinking:false`、`temperature:0.1`、`max_tokens:1400`、`stream:false`），复用同一套 `buildAiScreeningMessages` 与白名单解析、最多采纳 20 条。`env.AI` 已加入 Worker/前端构建类型与两份 Wrangler 配置的 `ai.binding=AI`；正式配置只改源码未部署。
- **零超额花费保护**：`src/ai/workers-ai.ts` 只用免费额度内的 `@cf/qwen/qwen3-embedding-0.6b` 与 `@cf/zai-org/glm-4.7-flash`，不调用需要付费计划的模型、不自动充值、无付费兜底。迁移 `0017_ai_recall.sql` 新建 `ai_usage_daily`；每次调用前通过 D1 条件更新原子预留 Neurons，调用后按 usage 的 prompt/completion tokens 结算（失败保守按预留额占用）；硬日预算 **7,500 Neurons < 10,000 免费额度/天**。输入预留按 UTF-8 字节数×1.25 保守折算、输出按 `max_tokens` 预留；预算不可用/已耗尽时不调用模型（Worker AI 提示今日额度已用完，主通道/原词不受影响）。只有 Workers Free 账号下才绝对无账单；若账号已是 Paid 或购买预付费额度，应由账号所有者确认计划，代码保证的是不越过 10,000 Neurons 免费线。
- **全库多路召回**：`src/api/materials.ts::loadAiEligibleRows` 读取全部符合登录可见+已发布+当前硬筛选的资料（不再先取最新 400）；`src/ai/recall.ts` + `shared/ai-recall.ts`：①字面路：全库按原查询及拆分词 `rankLexicalCandidates`；②别名路：`curatedAliasTerms` 的受控简称/全称字面命中；③语义路：公开画像 embedding（`qwen3-embedding-0.6b`，输出 1024 维）余弦相似度。`material_embeddings` 按 `(submission_id, model)` 缓存 Float32 向量/清洗文本；仅在候选>80 时启用语义路，缺少或内容变化的资料批量补算（每批48、每次最多64批），可在首次搜索触发全库补齐，旧资料/新资料一视同仁。`fuseRecallCandidates` 用加权 RRF（K=60；lexical 1.0 / alias 0.9 / semantic 1.15）合并去重，保证每路靠前 8 个进入，再按融合分填满，最后才用较新资料补足；全库≤80 时全部送审。最终上限由 60 调为 **80**，候选仍只含清洗后的公开画像，不含原文/链接/提交者身份。语义路或向量缓存不可用时仅退化为字面/别名召回，不阻塞原搜索；多路召回仍非穷尽，首次补算全库向量会增加延迟/免费额度消耗，embedding 也不等于最终命中。
- **结果双按钮与功能删除**：`web/src/pages/Search.tsx` 搜索且 AI 启用（DeepSeek 已填 Key 或 Worker AI 已选）时显示 `.seg.ai-result-tabs` 的「原词搜索」「AI智筛」按钮，默认原词结果；AI 在后台运行，点 AI智筛只显示 AI 精排结果/加载/错误/空态，切回原词显示原分页，互不混排。DeepSeek 主通道仍由浏览器直连，清 Key/切换/退出会停用并清旧结果；`web/src/lib/ai-search.ts` 回到仅 DeepSeek。删除硅基流动配置、请求分支、测试、文案与 CSP 来源 `https://api.siliconflow.cn`；CSP `connect-src` 只剩本站、Turnstile、`https://api.deepseek.com`。删除 `src/db/related-search.ts`、`POST /api/materials/related` 路由/handler、前端 Related state/effect/API/UI，以及旧 `pickAiCandidateRows`/`MAX_RELATED_RESULTS`；`curatedAliasTerms` 仍用于内部召回与模型 `queryAliases`。搜索页复制精简为短标签/短状态/两行以内提示，删除大段重复说明与旧计数口径（原误把候选池 400 当送审数）。帮助/软件说明已同步。
- **验证**：Worker/Web `tsc --noEmit` 通过；Vitest **23 文件 191 项全部通过**（新增 `tests/ai-recall.test.ts` 8 项：旧资料语义召回、三路融合去重、向量往返等；`tests/workers-ai.test.ts` 4 项：预算预留/停用、GLM 请求参数/白名单/usage 结算；更新 ai-search/search-assist/frontend：移除硅基流动测试，前端覆盖默认主通道、两个按钮切换、直接搜索自动启用、Worker AI 自动启用无 Key 仅请求同源端点、失败仍可回原词）。Vite 构建：`assets/index-DV8EjPvT.js`（398,489B，SHA-256 `C76D8262F1019121588F72F862E812FB25404FD098A2BEFD463A6863FAE72239`）、`assets/index-DkVRM8ZI.css`（57,067B，SHA-256 `51FEFBC8BB39B30B14CF89AC333FC44FF4119D9409E0A119231A99296EE88F16`）。线上两文件哈希与本地 `web/dist` 完全一致，首页 CSP 已无硅基流动，JS 无硅基流动/Qwen3-8B/旧 related 端点引用。
- **演示部署与真实 Workers AI 验证（2026-12-21 凌晨）**：仅 `-c wrangler.demo.jsonc` 应用迁移 `0017_ai_recall.sql` 到演示 D1（新表 `material_embeddings`、`ai_usage_daily` 已建；published 仍 34，未改资料数据），并以 `env.AI` 绑定部署演示 Worker，最终版本 **`798aa40f-22ce-446a-bd3c-56ba2cc5ee8e`**。线上 `/api/health` ok/demo/D1/KV ok；`/api/public/summary` 200 no-store total=34；`POST /api/materials/ai-screen` 未登录 401，旧 `/api/materials/related` POST 405，上传助手默认链接不变。另部署过一个临时 demo-only 探针路由，实际通过部署后的 `env.AI` binding 验证：query/doc embedding 分别返回 `shape:[1,1024]`、全为有限数（约 1.18s / 0.83s）；GLM-4.7-Flash 实际返回合法 JSON 形态内容，usage `prompt_tokens=45, completion_tokens=17, total_tokens=62, neurons=0.8663`（约1.10s），与定价公式吻合。验证后已删除临时探针并重新部署最终版本（探针 URL 仅返回 SPA HTML）。独立临时探针 Worker 已删除；未用真实登录会话走完整 `/ai-screen`（含 D1 向量缓存/预算结算）端到端实测，未做本轮真实浏览器视觉验收，也未用有效 DeepSeek Key 重测主通道。

## v0.14 增补（2026-12-21 task_8：上传助手标引提示词升级 + 可读多行简介）

- **新提示词（task_8 指定内容）**：`software/uploader/ai_assist.py::_SYSTEM_PROMPT` 已按任务给定文本替换：保留不可信数据/OCR 仅本机识别文本的防误读与防提示注入规则、整包概括共同主题；`title` 1～50 字且不夸大/不用 `< > { }`；`material_type` 仍六类受控；`course_name` 最多 20 字、简称写规范名、不猜代码；`college` 仅受控名单，无把握必须 `uncertain/null` 并给 2～4 个候选；`description` 1～250 字事实简介；`tags` 1～6 个、每个 2～12 字。为满足第 3 点“简介更具可读性”，在指定正文末尾追加一条**简介排版补充**：同一条简介内可用换行（JSON 中 `\n`）分 2～4 条要点/短段（资料类型、覆盖内容、用途等），不要空行堆叠、Markdown 标题、代码块或额外输出。`AI_PROMPT_VERSION` 升为 `2026-12-21-task8-friendly-description-v1`，旧提示词的本地缓存不再命中。
- **上传助手校验/规范化同步**：常量改为 `MAX_DESCRIPTION_CHARS=250`、`MAX_COURSE_CHARS=20`、`MAX_TAGS=6`、`MAX_TAG_CHARS=12`、`MAX_COLLEGE_CANDIDATES=4`、`MAX_TITLE_CHARS=50`。`title` 接受 1～50 字；`course_name`/候选不再把超长值悄悄截成 20 字接受，超长降级 uncertain；`college` 候选最多 4；`tags` 去重后最多 6 个，只接受 2～12 字；`_clean_plain` 用于所有单行字段（换行/制表折叠为空格）。新增 `_clean_description`：保留有意换行，统一 CRLF/CR 为 `\n`，去控制字符，行内空白折叠为单空格，连续 3+ 换行压成最多一个空行，总长截到 250 字；`parse_ai_fields`/`sanitize_assist_for_prefill` 均走该规则，多行简介经缓存、预填 JSON、URL 编码仍保留换行。
- **Web 预填/展示同步**：`shared/ai-metadata.ts` 同步上述 AI 草稿白名单限制；单行字段折叠换行、`description` 保留换行并规范化、最长 250；`MAX_AI_COLLEGE_CANDIDATES=4`、`MAX_AI_TAGS=6`、`MAX_AI_TAG_CHARS=12`。`web/src/pages/Upload.tsx` 标题缺失判断改为少于 1 字（对应 AI 标题 1～50），简介 textarea 的 `rows` 按换行数在 1～6 自动增高；`web/src/styles.css` 紧凑上传页简介去掉固定 40px 高度，改 `height:auto; min-height:40px; max-height:180px` 仍可拖动；详情/审核/后台原有 `white-space:pre-wrap` 继续按换行显示。服务端提交/编辑/元数据/链接 API 的标题最小长度同步 2→1，避免 AI 单字标题预填后无法提交。`software/README.md` 与网站帮助同步新上限及多行简介说明。
- **测试验证**：Worker/Web `tsc --noEmit` 通过；Vitest **23 文件 193 项全部通过**（`uploader-prefill` +1 多行简介/单行折叠/20 字课程边界、`metadata` +1 单字标题；既有学院4候选/标签2～12最多6/标题1～50断言更新）；Python **68 项运行 OK（skipped=1 原可选 Office COM）**（新增提示词边界/OCR/换行提示断言、单字标题/50字上限/课程20/标签2～12最多6/学院4候选/多行简介 CRLF·空白·空行规范化与预填保留断言；全部假 transport，未联网调真实模型）。Vite 构建：`assets/index-CV25vVfQ.js`（398,831B，SHA-256 `C2BAC8399D87CEF362938F185598A3541CC597FBF9E5CEDEF7F1EF181BABBC95`）、`assets/index-Bakn09D7.css`（57,084B，SHA-256 `DD7290273B7BC3D66C0DF0A9181B738747BEA18DC82AEEB6844A02FEC9F2583D`）。
- **新上传助手发布物（仅演示）**：用 `tools/uploader-build/build_uploader.py` 以 PyInstaller 重新冻结并打包 `software/releases/chuandeng-uploader-20261221-friendly-desc.zip`：zip 130,230,427B，SHA-256 `B698FDD7A134CA997BC180D2E65C569F66D5F24D9F00BF6F1DE3EFFD4AEE1C85`，MD5/ETag `45ba532065697fbf5a8de305bb6b1f0d`；内含新 exe 130,962,332B，SHA-256 `6A42BD48DA95762FCC16C6CCC9698C3EE2B41EAA1408B9B16DEE4CC24DD9CBFD` 与更新后的 `使用说明.md`。zip `testzip()` 无坏条目、内嵌 exe 与 dist 哈希一致、使用说明与 `software/README.md` 字节一致。隔离 APPDATA 下新 exe `--ocr-self-test` 用合成中文图真实离线识别成功（RapidOCR·ONNX，1 行）；GUI 启动标题「传灯 · GitHub 上传助手」、Responding=True，关闭后无本次新增进程残留。新 zip 仅上传到演示 R2 `chuangdeng-demo-downloads/uploader/chuandeng-uploader-20261221-friendly-desc.zip`；`src/downloads.ts::UPLOADER_ARCHIVE_KEY` 与 `src/api/uploader.ts::DEFAULT_UPLOADER_URL`（`?v=20261221-friendly-desc`）同步；旧发布包保留。
- **演示部署/验收**：仅 `deploy -c wrangler.demo.jsonc` 发布演示 Worker，最终版本 **`b092779e-ab5b-4943-98a9-eddc5d43bc8b`**；部署后边缘短时可能仍回旧 HTML/API，等待后复核：`/api/health` ok/demo/D1/KV ok，`/api/public/summary` 200 no-store total=34；首页新 JS/CSS 与本地 SHA-256 一致；`/api/uploader` 已返回 `/downloads/chuandeng-uploader.zip?v=20261221-friendly-desc`；带版本 HEAD 200、length 130230427、ETag 与本地 MD5 一致、`accept-ranges:bytes`，Range 前32字节为 `PK\x03\x04` ZIP 本地文件头。正式站/正式 R2 未触碰，未向演示 D1 写数据。
- **未验证边界**：本轮未用真实有效 AI Key/真实模型请求验证新提示词的实际输出遵从上界与换行格式，也未在冻结 GUI 中实际点击「AI 填写资料」走真实模型（冻结包仅启动/离线 OCR 自检，提示词与多行简介由 Python 单测、假 transport 及 Web 前端回归验证）。模型输出即使不按提示换行，代码仍安全保存为单行/多行合法草稿，不会伪造格式；旧历史章节中的旧标签上限/6候选等文字为当时记录，以 v0.14 为准。

## v0.15 增补（2026-12-21：上传助手拆分/预览临时文件优先存 D 盘）

- **需求**：用户希望上传助手产生的解压临时文件改存 D 盘。默认整包上传不变（不落盘解压）；仅手动勾选拆分 ZIP 内 PDF 时才生成副本。
- **实现**：新增 `software/uploader/app_temp.py::app_temp_root()`，默认优先根目录 `D:\ChuandengUploader\temp`，每次使用前创建目录并用 `mkdtemp` 做真实可写探测（探测目录立即删除）。可用环境变量 `CHUANDENG_TEMP_DIR` 覆盖（便于用户自定义/自动化测试）；D 盘不存在、无权限或不可写时自动回退系统 `tempfile.gettempdir()`（通常 `%TEMP%`），不因 D 盘问题阻断上传。`chuandeng_uploader.py::_choose_files` 调用 `expand_pdf_archive(path, temp_parent=app_temp.app_temp_root())`，拆出的 PDF 位于 `D:\ChuandengUploader\temp\chuandeng-archive-<随机>\001-<哈希>.pdf`；批量上传预览目录 `tempfile.mkdtemp(prefix="chuandeng-preview-", dir=app_temp.app_temp_root())` 也在同一根目录。`archive_expand.py` 的 `temp_parent` 类型放宽为 `str | Path | None`，默认参数仍可由调用方指定；上传助手正常清空列表（AI 空闲）/退出时的清理逻辑沿用 `_archive_temp_dirs` 登记，只删自己创建的随机目录。PyInstaller 单文件 exe 引导程序自身运行时解包的 `%TEMP%\_MEI...` 未改动（应用代码启动前由引导器管理，改它会降低无 D 盘机器的可启动性），不与 ZIP 内容混淆。
- **测试/文档**：新增 `tests/python/test_app_temp.py` 4 项（默认常量指向 D、可写目录创建与无探测残留、环境覆盖、不可用回退）；`test_archive_expand.py` 在隔离临时根下验证勾选拆分后的 PDF 副本父目录确为助手临时根、清空后删除。帮助/软件 README 同步临时目录位置与 `_MEI` 边界。Python 全套 **72 项运行 OK（skipped=1）**；直接调用源码默认根实测解析为 `D:\ChuandengUploader\temp`，拆分副本位于其 `chuandeng-archive-5m2rwnz_\001-651a4fcdba.pdf`，验证后已清理该随机目录。
- **重建上传助手发布物并仅更新演示下载**：PyInstaller 重新冻结并打包 `software/releases/chuandeng-uploader-20261221-d-temp.zip`：zip **130,232,308B**，SHA-256 `3D2884E9190A163C5B3B5DD5947FD353D12B2DE38151C951BB05A22296DAE9AD`，MD5/ETag `17a1a64437b08345c512c35badee491a`；内含新 exe 130,963,806B，SHA-256 `CF0E063F37C6DBCEF4E43C2D44FCB02471875CB08FC0FA05364437A8B36A8B6E` 与含 D 盘说明的 `使用说明.md`。zip `testzip()` 无坏条目、内嵌 exe 与 dist 哈希一致、说明与 `software/README.md` 字节一致；PyInstaller 递归归档清单确认包含新 `app_temp` 模块；隔离 APPDATA 下冻结 exe 离线 OCR 自检成功、GUI 标题/响应正常并干净退出。新 zip 仅上传演示 R2 `uploader/chuandeng-uploader-20261221-d-temp.zip`；`UPLOADER_ARCHIVE_KEY` 与 `DEFAULT_UPLOADER_URL` 更新为 `?v=20261221-d-temp`；上一版 `friendly-desc.zip` 保留但不再是默认下载。仅演示 `deploy -c wrangler.demo.jsonc` 后 Worker 最终版本 **`1ace2f15-dc7f-4b1c-b67a-5f3c523a91d5`**；边缘刷新后 `/api/health` ok/demo/D1/KV ok、summary 200 no-store total=34；`/api/uploader` 返回新 `d-temp` 地址；HEAD 200、length 130232308、ETag 与本地 MD5 一致、Range 首32字节为 `PK\x03\x04`；首页仍为 `assets/index-CV25vVfQ.js` / `assets/index-Bakn09D7.css` 且与本地一致。TypeScript 全套 193 项再次通过；Python 72 项通过（1 skipped）。正式站/R2 未触碰。

## 实现状态（2026-12-17，源码级完成；真实服务效果待有效 API 验证）

### 已实现

- **P0 确定性检索基础**
  - 受控校园别名：高数/高等数学、线代/线性代数、概统/概率统计、大物、大英、数构、计网、操作系统、马原、毛概、思修/道法、史纲等（`shared/search-assist.ts`）。
  - 公开原词检索把 `description` 纳入低权重字段；原有关键词逻辑、课程代码优先排序和分页保留。
- **P1a 上传助手元数据助手**
  - 新模块 `software/uploader/ai_assist.py`：本地抽取、文件名规则先填、DeepSeek 调用、白名单校验、最多一次自动二轮、错误降级。
  - 支持本地文本/Markdown/RST/CSV，以及标准库解析 `.docx`、`.pptx`；有文字层 `.pdf` 需随包提供可选 `pypdf`，无文字/扫描/加密/损坏/其他格式明确手填。
  - 上传助手界面新增「AI 助手设置」「AI 辅助填写本次资料…」；Key 用 Windows DPAPI 加密保存在单独文件，不写普通配置/日志/预填。
  - **自动标签（2026-12-17 追加）**：文件名规则先提取课程/考试阶段/用途标签；AI 再据片段补充知识点标签，白名单清洗去 #、去重、过滤泛化词/脚本/超长项，最多 8 个、每个 ≤24 字；上传页预填到「标签」并标 AI 建议，用户可改可删，手动修改后不再标 AI。
  - 预填 v2 只带经白名单清洗的字段/标签草稿及合法 GitHub Release `preview_url`；没有附加内容仍为 v1；超长自动退回 v1 链接+标题并提示。
  - 上传页显示 AI 建议/不确定状态、候选按键、草稿标记；不确定资料类型必须亲自选择；用户确认 AI 草稿后才可提交，服务端校验未放宽。
  - **自动第一页预览图（2026-12-17 追加，不需要 AI Key）**：上传原文件时本地生成第一页/第一张幻灯片的小 JPEG（宽 ≤640px、≤600KB），作为额外 `preview-*.jpg` 资产上传到用户自己的同一个公开 GitHub Release，并把 GitHub Release 地址随 v2 预填；PDF 用打包的 PyMuPDF 渲染第一页，图片取第一帧，Windows 已装 Microsoft Word/PowerPoint 的 DOCX/PPTX 通过本机 Office 导出真实第一页/幻灯片；其他或失败只提示手填，不影响原文件上传。上传页可直接显示/替换/移除，站点 CSP `img-src` 仅新增 GitHub 图片域；不把资料发到传灯或 AI。 
- **P1b 初版 AI 查询扩展（已被 v0.5 AI 智能筛选替换，以下为历史实现记录）**
  - 浏览器 `web/src/lib/ai-search.ts` 使用搜索者自己的 DeepSeek Key 直连 `/chat/completions`，默认 `deepseek-flash`、关闭思考、JSON 输出；Key 只在页面内存。
  - Worker 新增 `POST /api/materials/related`：仅已登录，仅检索已发布公开元数据，保留硬筛选、排除原词已有 ID、去重，返回独立补充组。
  - 搜索页原词结果不等 AI；无 Key 时也展示受控别名的补充结果；AI 失败只影响增强组。第一阶段 UI/API 均标“AI 扩展（关键词匹配）”，无向量相似度/语义打分。
  - CSP `connect-src` 仅新增官方 DeepSeek 端点；没有通用代理或 Worker 转发密钥的实现。
- **测试/文档**
  - 新增 `tests/search-assist.test.ts`、`tests/ai-search.test.ts`、`tests/python/test_ai_assist.py`，并扩充上传页/预填/搜索页前端测试与 Python 标签校验用例。
  - 新增 `tests/python/test_preview_image.py`：真实 PDF/图片渲染、失败降级；可选环境跑真实 Word/PowerPoint COM 首屏导出。
  - 最终自动化结果：`pnpm check` 16 文件 **149 项通过**；Python 共运行 31 项 **30 通过、1 项可选 Office 默认 skipped**，另以 `CD_TEST_OFFICE=1` 对真实 Word/PPT 样例运行 4 项全部通过；PyInstaller 冻结包已验证 PDF/图片渲染与 GUI 启动。
  - 更新上传助手使用说明、助手内使用说明内容及站内上传助手帮助。

### 尚未实现 / 待确认

- **P2 真正语义检索**：固定 embedding 模型、向量存储、索引维护与混合重排未批准、未实现；当前没有“语义相似度排序”功能。
- **P3 多模态抽取**：扫描件 OCR、图片视觉、音视频转写、浏览器本地助手未实现。
- **历史公开参考样例**：Python 模块保留了受控 `references` 入参与提示词位置，但上传助手尚未接公开已审核历史检索；首版不发送任何历史/私有资料。
- **上传助手发布包**：已重新构建并部署到演示 R2；见下方“演示环境”。exe 未做代码签名，Windows 首次运行仍可能提示未知发布者。
- **真实 AI 调用**：2026-12-20 已用有效 Key 对首选网关与官方备选做过真实小样本并走通 `analyze_excerpts`，结果见 v0.4；用户此前提供的旧 Key 返回 401 不再代表当前配置。真实 GitHub 带预览上传仍未端到端验证。

### 演示环境（与生产隔离）

- **演示地址：** <https://chuangdeng.xyz>（注意比生产 `chuandeng.xyz` 多一个字母 `g`）。演示站按用户测试要求，上传助手的跳转地址已改为 `https://chuangdeng.xyz/submit`；正式发布前才切回生产地址。
- **配置：** [wrangler.demo.jsonc](../wrangler.demo.jsonc)，独立 Worker `chuangdeng-demo`、独立 D1 `chuwang-demo-db`、独立 KV `d703d4c767804ca3bf35d7624b986d2a`、独立 R2 `chuangdeng-demo-downloads`；仅用 Worker Route `chuangdeng.xyz/*` 接管该域名，未改该域已有 DNS 记录。
- **助手发布包（历史快照：2026-12-20 task_1_2；最新 task_3 见 v0.7）：** 当时演示托管 key `uploader/chuandeng-uploader-20261220-ai-archive-digest.zip`，本地留档 `software/releases/chuandeng-uploader-20261220-ai-archive-digest.zip`，64,045,059 字节，SHA-256 `169ceee2edfaa93571beb965825b62b5678adbfb6bc4a68226cda1d20ef2367a`，MD5/ETag `a22598987d02df5d346d17633626273d`；内含新 exe（64,620,435 字节）与更新后的使用说明（默认整包上传 + AI 读包摘要 + 可选拆分）。Worker `/downloads/chuandeng-uploader.zip` 从 R2 直出；线上 HEAD 200、长度/ETag 与本地一致，Range 首 32 字节为 ZIP 头。之前 `20261217-ai-preview`、`20261220-ai-multicollege`、`20261220-ai-split-search` 三版仍保留，不回退覆盖。不要把这些大包放进 `web/public`（会让部署报 Asset too large）。
- **数据：** 演示库由 `migrations/` 全量建表并用 `fixtures/dev-seed.json` 写入 4 个演示账号、4 门课、6 条合成资料；未复制生产账号、资料或密钥。未配置邮件、GitHub PAT、Turnstile；演示账号使用仅演示已知密码登录，不发送真实邮件。
- **部署边界（截至 task_1_2；task_3 见 v0.7）：** 当时仅运行 `wrangler deploy -c wrangler.demo.jsonc`（task_1_2 最终版本 `18462681-ae54-4f31-8754-47ef85a2177a`）及演示 R2 定向更新；未用生产配置执行 deploy，未更新 `chuandeng.xyz`。生产/演示配置分离，演示 R2 与生产 R2 分桶。
- **线上快速验证（历史：task_1_2 最终版只读）：** `/api/health` 200、`ok:true`、`checks.environment=demo`、D1/KV `ok`；未登录 `/api/materials` 401；`GET /api/rankings` 仍为 404；未登录 `POST /api/materials/ai-candidates` 仍为 401；新下载对象 HEAD 长度 64,045,059、ETag `a22598987d02df5d346d17633626273d` 与本地 MD5 一致，Range 32 字节 ZIP 头；首页引用新构建 JS `index-DW8_fx2J.js`，JS 含新的「AI 建议标题，需你确认；可直接修改」提示及「AI 智能筛选」，不含旧 AI 扩展按钮。真实 AI 调用的验证用任务文件/本机 Key 在本地完成，未把 Key 部署或写入演示。
- **AI 实际模型调用：** 2026-12-20 已真实验证首选网关与官方备选均可生成上传助手草稿；task_2 用官方备选实测「候选检索 + AI 筛选」只命中线性代数速成提纲与历年试卷；task_1_2 用本机首选网关/DPAPI Key 对合成 ZIP（两份 Markdown+PNG 元数据占位）实测 `analyze_file` 一次成功，建议标题「高等数学期末复习资料包（公式速记与复习提纲）」、类型 collection、课程高等数学、学院 6 个不确定候选、简介与标签均通过白名单。演示不内置任何 API Key；网页 AI 筛选因首选网关无 CORS 仍使用官方备选，由使用者在页面内存填入自己的 Key；上传助手本机首选配置与 DPAPI Key 已实测可用。
