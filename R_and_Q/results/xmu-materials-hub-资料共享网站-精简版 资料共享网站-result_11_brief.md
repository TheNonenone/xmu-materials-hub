# 精简版 · 资料共享网站 task_11 结果简报

> 完成时间：2026-12-24（Asia/Shanghai）
> 状态：源码、测试、上传助手发布包、演示站部署均已完成；**未提交 git、未改正式站**。
> 最新设计：`docs/AI_ASSIST_DESIGN.md` **v0.18**。
> 文件名说明：本轮按要求只写一份；`R_and_Q` 工具自动给结果文件加了「资料共享网站-」项目前缀，实际目录中只有这一份 `result_11_brief.md`。

## 1. 任务与结论

`R_and_Q/tasks/资料共享网站-task_11.md` 的改动已全部落地：

- **找资料页 AI 智筛**：删除 DeepSeek 官方通道，保留 Worker AI，新增 GLM 官方通道（`glm-4.7-flash`）；配置入口改为单个「启用AI智筛」按钮，不再展开具体配置。
- **传灯上传助手**：拆分 ZIP 选项移到设置、新增文件数量进度条、重排主操作按钮、新增「AI重填」板块、历史上传按批次分组并新增「AI填写资料」、AI 默认启用、左上角改为图标 + 单行标题。

演示站已更新，正式站与正式 D1/KV/R2 未触碰。

## 2. 找资料页 AI 智筛

- 通道顺序：**GLM 官方优先 → Worker AI 免费兜底**。GLM 未配置、限流、超时或临时失败时，前端自动改用 Worker AI，并在页面提示已切换。
- GLM 官方：智谱 BigModel `https://open.bigmodel.cn/api/paas/v4/chat/completions`，模型 `glm-4.7-flash`；`thinking.type=disabled`、JSON 输出、`max_tokens=1400`、30 秒超时。
- **API Key 安全**：Key 只保存在演示 Worker 秘密 `GLM_API_KEY` 中，不下发浏览器、不写仓库/文档/日志/结果。浏览器只请求同源 `/api/materials/ai-screen/glm` 或 `/api/materials/ai-screen`。
- **限额**：GLM 官方按每用户 30 次/24h + 全站 300 次/日双重计数；缓存命中不扣次数，显式重筛才真实调用。
- 共享缓存继续按「规范化查询 + 硬筛选」保存最近一次成功结果，读取时回填仍已发布的资料；旧 `deepseek` 缓存自动失效。
- 删除：`web/src/lib/ai-search.ts`、`tests/ai-search.test.ts`、浏览器直连 DeepSeek 的 CSP 放行、客户端候选/回存接口；客户端不再接触任何模型 Key。
- 页面只有一个按钮：未启用显示「启用AI智筛」，启用后显示「停用AI智筛」，`aria-pressed` 同步；无展开面板、无通道单选、无 Key 输入。命中共享缓存时启用不会自动重筛；「重新 AI 智筛」带 `refresh:true`，失败保留旧结果。

## 3. 传灯上传助手

1. **拆分 ZIP 选项进设置**：移到「设置 → 上传参数」；写入本机配置 `split_zip_pdf`，重启后保持；主窗口不再显示。
2. **文件数量进度条**：新增独立进度条与文字，显示「已上传成功文件数 / 本次要上传总数」；原字节/当前文件进度保留。
3. **按钮精简**：「本次上传内容」不再有复制链接、打开链接、删除记录三个按钮；双击行仍可复制链接，历史窗口保留复制全部/选中。
4. **主操作迁移**：「上传到GitHub」「AI填写资料」「打开上传页并预填」全部移入「本次上传内容」板块。
5. **AI重填板块**：AI 返回格式不正确的记录从「本次上传内容」移入独立板块；可 Ctrl/Shift 多选（不选则全部可重填项），重填绕过本机草稿缓存；成功后追加到「本次上传内容」末尾，临时失败仍留在板块内可再试。
6. **历史上传按同一次上传分组**：新记录写入同一个 `upload_batch_id`；旧记录按 Release 地址 + 秒级时间推断。记录窗口改为父子 Treeview，可展开批次查看文件。
7. **历史上传「AI填写资料」**：选中文件或整个批次后重填，格式正确的结果追加到「本次上传内容」，仍格式不正确的进入「AI重填」板块。
8. **AI 辅助默认启用**：设置页删除「启用 AI 辅助」开关，页面标题改为「AI辅助助手api_key配置」；旧配置 `enabled=false` 不再关闭 AI。只保存 Key 即可使用，未填 Key 仍可手工上传。
9. **左上角品牌**：改为程序内绘制的灯焰图标 + 单行标题「传灯·GitHub&AI资料上传助手」；窗口高度适配，四块内容在常见屏幕上可见。

文档同步：`software/README.md`、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md`、`docs/AI_ASSIST_DESIGN.md` v0.18。

## 4. 自动化验证（2026-12-24）

| 项目 | 结果 |
|---|---|
| Worker `tsc -p tsconfig.json --noEmit` | exit 0 |
| Web `tsc -p web/tsconfig.json --noEmit` | exit 0 |
| Vitest | **26 文件 199 项全部通过** |
| Python unittest | **90 项 OK（skipped=1）** |

新增/调整的重点测试：

- `tests/glm-official.test.ts`：真实请求形态、白名单解析、错误脱敏、限流/空内容/超时等 5 项。
- `tests/ai-screen-cache.test.ts`：GLM 官方 Worker 内调用、Key 不回传/不落缓存、跨用户缓存、限额与空结果。
- `tests/frontend.test.tsx`：一键按钮、无配置、GLM 成功、GLM 失败自动切 Worker、共享缓存优先、双通道失败保留旧结果。
- `tests/python/test_task11.py`：布局/设置/拆分选项持久化、AI重填板块、历史上传分组与 AI填写、文件数量进度、批次号。
- 旧的 DeepSeek BYOK 专用测试已删除；task_10 的纯逻辑回归保留。

## 5. 构建与演示发布

- Web：`assets/index-BmVmHtNZ.js`（388,684B，SHA-256 `8C09C09B…E0C3`）、`assets/index-Dv3FcFyR.css`（57,024B，SHA-256 `F907F2D7…F096`）。
- 上传助手 exe：130,979,122B，SHA-256 `A28EFCF9…5989F`；OCR 自检通过（RapidOCR 输出「高等数学期末复习提纲」）；冻结包 GUI 启动正常，窗口标题为「传灯·GitHub&AI资料上传助手」。
- 新发布包：`software/releases/chuandeng-uploader-20261224-task11.zip`，130,248,626B，SHA-256 `DA36F355…A0FCE`。
- 演示 R2：`chuangdeng-demo-downloads/uploader/chuandeng-uploader-20261224-task11.zip`，实际下载 SHA-256 与本地一致。
- 演示 Worker 最终 100% 版本：**`2212f555-f7f8-4ce9-ac50-89bac377c6da`**。

演示站只读验收：

- `/api/health`：200，`ok / demo / D1 ok / KV ok`。
- `/api/uploader`：`/downloads/chuandeng-uploader-20261224-task11.zip`。
- 首页引用上述新 JS/CSS。
- 版本化下载：Range 返回 **206**，`Content-Type: application/zip`，`Content-Range: bytes 0-31/130248626`，首字节为 ZIP 头 `PK\x03\x04`。
- 未登录 `POST /api/materials/ai-screen/glm`：**401**。

## 6. 真实模型验证与边界

- 使用任务提供的 GLM Key，通过本仓库 `rerankWithGlmOfficial` 模块**直连智谱官方 API 成功**（约 1.73 秒，返回白名单内 `c1` 与中文依据）；Key 未打印、未写入仓库。
- **尚未用演示站真实登录会话走完整「启用 AI → GLM 官方 → 页面渲染」端到端**；Worker AI 的线上真实登录态也未重测。
- 上传助手真实 GitHub 上传未在本轮执行（仍用假 API/假文件验证）；真实外部网络与 GitHub 限流场景需用户验收。
- 演示站 `GLM_API_KEY` 已安装；正式站未配置、未部署、未写正式数据。
- 工作区仍有 task_10 的暂存改动与外部删除/假重命名；本轮未提交 git，避免混入非本线程改动。

## 7. 建议下一步

1. 用演示站真实登录账号验收：找资料页启用 AI 智筛，确认 GLM 官方结果；再验证一次 GLM 失败时自动切 Worker AI。
2. 用真实 GitHub 令牌跑一次上传助手：检查文件数量进度、AI重填板块、历史上传分组与「AI填写资料」。
3. 用户确认后再决定是否提交；提交前先剥离外部的「传灯宣传页.html」删除、releases 假重命名/删除与 `R_and_Q/results` 改名。
