# 资料共享网站-result_1_2：压缩包改为默认整包上传 + AI 读取本地包内摘要 + AI 建议标题

> 日期：2026-12-20 ｜ 依据：用户确认“就按这个做法修改”（压缩包默认只上传整包，AI 读包内内容给出标题、简介等信息）  
> 状态：本地开发、测试、真实模型验证与独立演示环境更新完成；正式站 `chuandeng.xyz` 未请求、未部署、未改数据。  
> 安全：任务文件 Key 只用于真实调用时在内存读取，从未写入源码/文档/结果/日志/发布包；本结果不复述 Key。

## 一、行为变化

| 场景 | 修改前（task_2） | 修改后（本次） |
|---|---|---|
| 选择含多个 PDF 的 `.zip` | 默认自动拆成多个独立上传项 | **默认整包上传一条资料**；不拆、不单独上传内部文件 |
| 含 PDF + PNG/MD 的混合 ZIP | 拆 PDF，同时保留原 ZIP 作为合集原包 | **整包上传一条资料**；PNG/MD/PDF 都留在原包里 |
| 仅含 PNG/MD 的 ZIP | 原 ZIP 单文件，无 AI 元数据 | **原 ZIP 单文件，AI 可读本地包内摘要生成整包草稿** |
| 想把多份 PDF 分别发布 | 默认自动发生 | 手动勾选「可选：把 ZIP 内的 PDF 拆成独立资料」后才拆（原 task_2 拆分逻辑/上限/回退保留） |

- `.rar/.7z` 仍不支持本地摘要、自动预览与自动拆分，按单个文件手填。
- 原 ZIP 整包上传后没有“第一页预览图”，仍可在上传页手动选一张小图；未改变预览模块。

## 二、ZIP 本地摘要（只把摘要给 AI，不发压缩包二进制）

实现：`software/uploader/ai_assist.py` 新增 `_extract_zip_digest`，`extract_document` 支持 `.zip`，`analyze_file` 走既有规则→AI→白名单校验流程。

1. **目录清单**：列出有效文件名/子目录/类型/大小，最多列 120 条，其余只给数量；忽略 `__MACOSX`、隐藏文件、`.DS_Store`、`Thumbs.db`；不递归展开嵌套压缩包、不执行/解压可执行文件。
2. **有限文字片段**：
   - `.md/.markdown/.txt/.rst/.csv/.tsv`：每文件最多读取约 96KB 原始字节并解码（UTF-8/GB18030 容错），按预算截断。
   - `.pdf`（有文字层，≤48MB/条）：用 pypdf 从内存读取少量代表页文字；`.docx/.pptx`（≤48MB/条）：读取有限段落/幻灯片文字。
   - 最多取 12 个文件的文字片段；单条约 ≤1800 字；整包摘要仍受既有总预算限制（首轮 1.2 万、必要时补充至 2.4 万字符）。
3. **图片（PNG/JPG/WebP/BMP/GIF/TIFF）**：≤24MB/条时仅由 Pillow 在本地读格式与像素尺寸，发送的是文件名/格式/尺寸；**当前环境未安装 pytesseract/tesseract/easyocr/rapidocr，本次未实现 OCR，不发送图片像素、不声称识别图片中的文字**。摘要中明确写“本版未做 OCR，未把图片像素发给 AI”。文件名可能含敏感信息，敏感资料包应关闭 AI。
4. **安全**：目录名/文本/模型输出均按不可信数据；沿用系统提示防指令注入。加密条目不读取；空/损坏 ZIP 返回不支持，不调用模型。只在本机生成摘要，不把压缩包原文上传到传灯服务器。

## 三、AI 建议标题（可选白名单字段）

- **上传助手提示词/校验**：新增 `title` 字段，要求 2～60 字、硬上限 80 字、不得含 `< > { }`、不编造教师/年份/版本；对压缩包要求概括整包主题与材料类型而非只抄某个内部文件名。`parse_ai_fields` 输出 `{"status":"suggested","value":...}`；缺失/非法/超长标题直接忽略，不算失败、不进入 `unresolved`；旧模型/旧草稿无 title 完全兼容；`sanitize_assist_for_prefill` 保留合法标题。
- **共享预填**：`shared/ai-metadata.ts` 的 `AssistFieldKey` 新增 `title`，校验 80 字上限并过滤脚本括号/控制字符；旧 v1/v2 仍兼容。
- **上传页**：带合法 AI 建议标题时优先预填该标题（否则仍用文件名派生标题），标题框旁标「AI 建议标题，需你确认；可直接修改」；用户手动改标题即移除该 AI 标记，仍需全局勾选核对草稿才可提交。历史记录重开时也会从 `ai_assist.fields.title` 带出。
- 现有简介、标签、类型、课程、学院多选/全选/候选不确定逻辑保持不变。

## 四、上传助手界面

- `software/uploader/chuandeng_uploader.py` 新增 `split_archive_var`（默认 False）及复选框「可选：把 ZIP 内的 PDF 拆成独立资料（默认整包上传，由 AI 读包内摘要）」。
- 未勾选：`.zip` 直接作为单个原始文件加入，不调用拆分、不产生临时副本、不弹出拆分提示。
- 勾选后：保留 task_2 的 `archive_expand.py` 逻辑（仅拆 PDF、纯 PDF 包不传原包、混合包保留原包、防路径穿越、上限/异常回退、临时副本清理）。
- 说明文档已同步：`software/README.md`（已打进新发布包）、`docs/help/3-上传助手.md`、`docs/AI_ASSIST_DESIGN.md` v0.6、`DECISIONS.md`、`docs/HANDOFF_2026-12-20.md`。

## 五、验证记录

- **TypeScript**：Worker/Web `tsc` 均通过；`vitest run` **18 个测试文件、163 项全通过**。新增测试覆盖：AI title 可选白名单、旧草稿兼容、非法/过长标题忽略、上传页预填 AI 建议标题、手动改标题后标记消失、仍需确认后提交。
- **Python**：`unittest discover` **Ran 46 tests, OK (skipped=1)**，即 45 通过、1 项可选 Office skipped。新增覆盖：ZIP 摘要包含 Markdown 文本、PNG 格式/尺寸、忽略 `__MACOSX`/`.DS_Store`、不泄漏二进制/图片字节；预算截断且保留目录；空/坏 ZIP 不支持；AI 标题校验；假 transport 的压缩包分析确认发给模型的是摘要而非原图字节；默认整包上传不拆、手动勾选才拆且重复选择不重复/临时目录清理。
- **真实 AI 验证（首选网关 + 本机 DPAPI Key）**：对合成 ZIP（两份 Markdown 高数笔记 + 两张 640×360 空白 PNG + `__MACOSX` 垃圾）运行真实 `analyze_file`：摘要 506 字、HTTP/流程一次成功（attempts=1, ok=true, model=`deepseek-v4.1-flash`）。输出：
  - `title = 高等数学期末复习资料包（公式速记与复习提纲）`
  - `material_type = collection`，`course_name = 高等数学`
  - `college = uncertain`，6 个候选学院（如数学科学学院、物理科学与技术学院、信息学院等）
  - 简介说明包含公式速记（等价无穷小/泰勒公式/常见积分表）、复习提纲（极限/导数/积分）及另附封面/截图两张图片；标签含高等数学、期末复习、公式速记、极限、导数、积分。
  - 草稿 payload 不含 Key，图片只出现名称/格式/尺寸，未出现 PNG 字节内容。说明整包摘要链路已真实工作。
- **密钥扫描**：对 docs/results/software/src/shared/web/tests/migrations/scripts/.tmp 等约 5412 个文件扫描任务文件中的两把 Key，`leak_hits=[]`；发布包/README/日志均无明文。
- **冻结包**：PyInstaller 重新构建成功，新 exe 内收集到 zipfile/pypdf/Pillow 等所需模块；启动新冻结 exe 后子进程窗口标题「传灯 · GitHub 上传助手」、Responding=True，随后已关闭所有本次启动实例。未通过 GUI 自动化实际点击新复选框/选择 ZIP 做人工端到端，默认整包与手动拆分由单元/集成测试覆盖。

## 六、发布包与演示环境

- **新 exe**：64,620,435 字节，SHA-256 `3abefcfa735bab9407e89aa11370a1c40a8c4726958c64072953e423baa90522`。
- **新发布包**：`software/releases/chuandeng-uploader-20261220-ai-archive-digest.zip`，64,045,059 字节，SHA-256 `169ceee2edfaa93571beb965825b62b5678adbfb6bc4a68226cda1d20ef2367a`，MD5 `a22598987d02df5d346d17633626273d`；含新 exe + 更新后的使用说明，`testzip()` 通过。旧三个发布包仍保留。
- **演示发布**：仅 `wrangler deploy -c wrangler.demo.jsonc` 与演示 R2 定向上传；最终演示 Worker `chuangdeng-demo` 版本 **`18462681-ae54-4f31-8754-47ef85a2177a`**；新包已上传独立演示 R2 key `uploader/chuandeng-uploader-20261220-ai-archive-digest.zip`，站内下载路由已指向新对象。
- **演示只读复核**：`/api/health` 200、ok、D1/KV ok、`environment=demo`；未登录 `/api/materials` 401；`/api/rankings` 404；未登录 `/api/materials/ai-candidates` 401；`HEAD /downloads/chuandeng-uploader.zip` 200、长度 `64,045,059`、ETag `"a22598987d02df5d346d17633626273d"`、attachment zip；Range 206、32 字节、`PK\x03\x04`；首页引用新 JS `index-DW8_fx2J.js`，bundle 含新标题提示「AI 建议标题，需你确认；可直接修改」，旧 AI 扩展按钮仍不存在。
- **正式站未动**：未访问正式站、未用默认 `wrangler.jsonc` 部署、未写正式 D1/R2/KV；未把任何 Key 内置到演示站或发布包。

## 七、边界/后续

- 图片未做 OCR；仅凭文件名/尺寸给 AI，不能保证识别图片里的具体文字/题目。若以后要识别 PNG 中文字，需另行引入本机 OCR 组件（打包体积/隐私/准确率需评估）或在用户明确知情同意下选视觉模型。
- ZIP 摘要是“有限代表性片段+目录”，不是整包全文；不会逐文件索引，搜索按整包标题/简介/标签匹配。
- `.rar/.7z` 仍不支持摘要与自动拆分；`archive_expand.py` 手动拆分只针对 ZIP 内 PDF。
- 未验证真实 GitHub 上传端到端；本轮没有发布到正式站。
