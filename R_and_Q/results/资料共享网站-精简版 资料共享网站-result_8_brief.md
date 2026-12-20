# 精简版 资料共享网站-result_8_brief

日期：2026-12-21｜状态：task_8 已完成；新上传助手包已发布到独立演示环境。

## 完成内容

1. **更新 `_SYSTEM_PROMPT`**
   - `software/uploader/ai_assist.py` 已按 task_8 给定正文替换：保留不可信文件名/片段、ZIP 整包概括、本机 OCR 文本可能有误且不得声称看过像素等边界。
   - 新字段规则：标题 1～50 字、课程名最多 20 字、学院不确定给 2～4 个受控候选、简介 1～250 字、标签 1～6 个且每个 2～12 字；保留六类资料类型、白名单和防提示注入。
   - 为满足“简介更有可读性”，在指定提示词末尾追加**简介排版补充**：同一条简介可用换行（JSON 中 `\n`）分 2～4 条要点/短段，如资料类型、覆盖内容、用途；不要空行堆叠、Markdown 标题或代码块。提示词版本已更新，旧本地 AI 缓存自动失效。

2. **同步校验与预填代码**
   - Python 常量/校验：`MAX_TITLE_CHARS=50`（接受单字）、`MAX_COURSE_CHARS=20`（超长不再静默截断接受）、`MAX_COLLEGE_CANDIDATES=4`、`MAX_DESCRIPTION_CHARS=250`、`MAX_TAGS=6`、`MAX_TAG_CHARS=12`。
   - 新增多行简介清洗：保留有意换行，统一 CRLF，折叠行内空白、控制字符与多余空行，最长 250 字；普通单行字段的换行折叠为空格。`parse_ai_fields`、预填白名单、缓存往返均保留多行。
   - `shared/ai-metadata.ts` 同步相同上限与多行规范化；上传页标题缺失改为少于 1 字；简介输入框按换行数自动增高（1～6 行），紧凑布局取消固定 40px 高度，改自动高度/最小 40/最大 180px；详情、审核等页面原有换行展示保留。
   - 提交/编辑/元数据/链接接口的标题最小长度同步为 1，与 AI 单字标题一致。帮助文档、软件 README、设计文档 v0.14 已同步。

3. **新上传助手包（仅演示发布）**
   - PyInstaller 重建成功：`software/releases/chuandeng-uploader-20261221-friendly-desc.zip`，**130,230,427B**，SHA-256 `B698FDD7A134CA997BC180D2E65C569F66D5F24D9F00BF6F1DE3EFFD4AEE1C85`，MD5/ETag `45ba532065697fbf5a8de305bb6b1f0d`。
   - 内含新冻结 exe 130,962,332B（SHA-256 `6A42BD48DA95762FCC16C6CCC9698C3EE2B41EAA1408B9B16DEE4CC24DD9CBFD`）和更新后的使用说明；zip `testzip` 无坏条目，内嵌 exe 与 dist、说明与源码字节一致。
   - 新包已上传到演示 R2；站点默认下载更新为 `/downloads/chuandeng-uploader.zip?v=20261221-friendly-desc`，旧包保留。

## 验证

- **PASS**：Worker/Web `tsc --noEmit`；Vitest **23 文件 193 项全部通过**（新增多行简介/20字课程/单字标题等回归）。
- **PASS**：Python `unittest` **68 项运行 OK，skipped=1**（原可选 Office COM skipped）；覆盖任务指定提示词关键条款、标题/课程/学院候选/标签/简介新上限、多行简介 CRLF/空白/空行规范化、预填保留换行、旧缓存失效；均为假 transport，未访问真实模型。
- **PASS**：隔离 APPDATA 下新冻结 exe `--ocr-self-test` 对合成中文图离线识别成功（RapidOCR·ONNX，1 行）；GUI 启动标题「传灯 · GitHub 上传助手」、Responding=True，正常关闭且无新增进程残留。
- **PASS**：Vite 新构建 `assets/index-CV25vVfQ.js`（398,831B，SHA-256 `C2BAC8399D87CEF362938F185598A3541CC597FBF9E5CEDEF7F1EF181BABBC95`）、`assets/index-Bakn09D7.css`（57,084B，SHA-256 `DD7290273B7BC3D66C0DF0A9181B738747BEA18DC82AEEB6844A02FEC9F2583D`）。
- **演示部署**：仅 `deploy -c wrangler.demo.jsonc`，Worker 最终版本 **`b092779e-ab5b-4943-98a9-eddc5d43bc8b`**。边缘缓存刷新后复核：`/api/health` ok/demo、`/api/public/summary` 200 no-store total=34；首页引用新 JS/CSS，线上哈希与本地完全一致；`/api/uploader` 返回新版本查询串；带版本上传助手 HEAD 200、长度 130230427、ETag 与本地 MD5 一致、支持 Range，首 32 字节为 `PK\x03\x04` ZIP 头。

## 未验证 / 边界

- 未用真实有效 AI Key 调用真实模型验证新提示词的输出是否严格按 1～50/20/1～6/1～250 字及换行格式生成；未在冻结 GUI 实际点击「AI 填写资料」接真实模型。提示词、清洗/截断、缓存失效与预填多行由单测/假 transport 验证，冻结包由离线 OCR 自检与 GUI 启动验证。
- 本轮只更新演示 R2 与该演示 Worker；正式站、正式 R2/D1 未触碰，上传助手 `SUBMIT_URL` 未改。若模型仍输出单行长文，代码会保留为合法草稿，不会伪造换行。

## 同日补充：临时文件优先存 D 盘（取代上方默认下载包）

- 新增 `software/uploader/app_temp.py`：助手自建的 ZIP 拆分副本与预览临时文件优先放 `D:\ChuandengUploader\temp`，不可写时自动回退 `%TEMP%`，可用 `CHUANDENG_TEMP_DIR` 覆盖；单文件 exe 的 `_MEI` 运行目录不在此范围。源码默认根与拆分副本实际落在 D 盘已实测并清理临时目录。
- Python 测试增至 **72 项运行 OK，skipped=1**；TypeScript 193 项、两端 tsc 仍通过。
- 最新默认发布包为 `software/releases/chuandeng-uploader-20261221-d-temp.zip`：130,232,308B，SHA-256 `3D2884E9190A163C5B3B5DD5947FD353D12B2DE38151C951BB05A22296DAE9AD`，MD5/ETag `17a1a64437b08345c512c35badee491a`；内含 exe 130,963,806B，SHA-256 `CF0E063F37C6DBCEF4E43C2D44FCB02471875CB08FC0FA05364437A8B36A8B6E`。zip 完整/说明同步、归档含 `app_temp`、冻结包 OCR 自检与 GUI 启动/关闭均通过。
- 仅更新演示 R2 与演示 Worker：最终版本 **`1ace2f15-dc7f-4b1c-b67a-5f3c523a91d5`**；默认下载 `/downloads/chuandeng-uploader.zip?v=20261221-d-temp`，HEAD 200、长度 130232308、ETag 与本地 MD5 一致、Range 为 ZIP 头；上一版 friendly-desc 包保留。未验证冻结 GUI 实际点击拆分 ZIP 的 D 盘写入路径（应用源码路径、单元测试与归档模块清单已验证）。
