# Handoff：task_12（AI 智筛相关度排序 + 未生成进 AI重填）之后

> 交接时间：2026-12-24 16:05（Asia/Shanghai）；**本文件为最新交接**。
> **Status：in-progress**
> **Done when：** 用户验收 task_12 的三块改动（找资料 AI 智筛改为 Worker AI 优先并支持相关度排序；上传助手 12 项布局/文案；AI「未生成」也自动进入 AI重填），并明确三件事：①是否把**最新本地 fix1 包（含更新 README）**重新上传演示 R2；②是否提交 git、task_10/task_11/12 如何拆分；③正式站须另行明确授权。
> **上一交接：** [HANDOFF_2026-12-24_AFTER_TASK11.md](HANDOFF_2026-12-24_AFTER_TASK11.md)，已被本文件取代，仅作历史。更早交接只看历史。
> **最新设计：** [AI_ASSIST_DESIGN.md](AI_ASSIST_DESIGN.md) **v0.20**；本轮结果见 [result_12 brief](../R_and_Q/results/资料共享网站-精简版%20资料共享网站-result_12_brief.md)（实际文件已被 R_and_Q 自动加项目前缀）。

## 1. Git 与工作区（重要）

- Workspace `D:\资料共享网站`；Branch `main`；**HEAD 仍是 `2fd7b2b`，本轮没有 commit / 没有暂存新改动**。
- 工作区约 56 项状态，`task_10 / task_11 / task_12` 叠加未提交；不少文件是 `MM`（暂存区 task_10 版本 + 工作区后续修改）。
- 本轮新增未跟踪：`shared/ai-screening.ts` 等修改之外，主要新增 `software/releases/chuandeng-uploader-20261224-task12.zip`、`...-task12-fix1.zip`、`tests/python/test_task12.py`（以及 task_11 原有未跟踪 `src/ai/glm-official.ts`、`tests/glm-official.test.ts`、`tests/python/test_task11.py`、`docs/HANDOFF_2026-12-24_AFTER_TASK11.md`、result_11 brief）。`tests/python/test_task12.py` 在 `git status` 中可能显示为未跟踪/已修改，提交前按实际核对。
- **外部改动，勿回退/勿盲目提交：**
  - `传灯宣传页.html` 从磁盘删除且删除已暂存。
  - `software/releases/` 旧 zip 被识别成删除/假重命名（如 `20261220-clean-ui.zip -> 20261221-d-temp/传灯上传助手.exe`、`20261220-eye-care-settings.zip -> 20261222-ai-refill.zip`），另有 d-temp zip/目录被外部删除、解压目录、`绑定 GitHub.pdf` 等新未跟踪文件。
  - `R_and_Q/results/` 的 task_5/9/10/11/12 brief 被自动加项目前缀；**task_12 brief 按要求以「精简版 资料共享网站-result_12_brief.md」创建后仍被自动改名为「资料共享网站-精简版 资料共享网站-result_12_brief.md」**，实际只有这一份。
  - `docs/AI_ASSIST_DESIGN.md` 工作区版本含 task_12 全部改动（v0.20）；暂存区不是最新。
- **敏感文件永不提交/不回显：** `.dev.vars`、`账号/`、`R_and_Q/tasks`、`R_and_Q/.rq`、`.tmp`。GLM Key 只在被忽略的 `R_and_Q/tasks/资料共享网站-task_11.md` 和演示 Worker 秘密 `GLM_API_KEY` 中；不要把 Key 写进代码、文档、测试、结果或日志。
- `pnpm` 不在 PATH；统一用 `node node_modules/...`。演示命令只带 `-c wrangler.demo.jsonc`。

## 2. 已完成内容（不要重做）

### 找资料页 AI 智筛

- **通道顺序**：默认先 `POST /api/materials/ai-screen`（Worker AI 免费通道）；429/RATE_LIMITED（每用户 30 次/24h 或全站免费额度用完）提示「Worker AI 免费额度已用完，已自动切换 GLM 官方通道。」并回退 `POST /api/materials/ai-screen/glm`；其它失败也回退，提示措辞区分「暂时不可用」。
- **按钮/结果区**：关闭时「已关闭AI智筛」、启用时「已启用AI智筛」，右侧说明已删除；结果时间 `<strong>` 加粗、不写「北京时间」；删除候选数/「可能漏选或误判」整行。
- **相关度排序**：`AI_SCREENING_SYSTEM_PROMPT` 要求模型按相关度从高到低返回并给 0–100 的整数 `score`；`parseAiScreeningContent` 校验/取整/夹紧后按分数降序，再截取最多 20 条；`selectAiCandidates` 再做防御性排序；缺分数保持模型顺序、垫后。`AI_SCREEN_CACHE_VERSION` 升到 **2**，旧未排序 v1 缓存失效。
- 共享缓存、原词搜索隔离、来源标注、重筛失败保留旧结果不变；浏览器不接触模型 Key。

### 传灯上传助手（task_12 12 项）

1. 「上传到GitHub」移回上传资料板块，位于标题行最右。
2. 上传标题、`＋ 选择文件…`、清空列表、文件名/大小、上传按钮同一行。
3. 两条进度条同起点、同长度（300 逻辑像素）并上下对齐。
4. 删除「文件进度」文字。
5. 「本次上传内容」「AI重填」按钮都移到列表右侧独立列。
6. 主界面顺序改为上传资料 → 本次上传内容 → AI重填 → 状态栏。
7. 设置窗口删除顶部「设置」大标题卡，标签页贴近顶部。
8. 左上角改为圆形灯焰 logo（渐变圆底 + 暖金外焰 + 乳白内焰，4×4 超采样，纯 Tk）。
9. 文案精简（选择按钮去掉「（可多选）」、空状态「未选择文件」、AI 汇总「AI 填写：正确 N 份 · 待重填 M 份」等）。
10. **「未生成」也进 AI重填**：新增 `is_refill_pending()`；`_on_ai_done` 对所有非成功结果统一 `_move_to_refill`，重填按钮/树表/汇总/待重填数量/选中过滤都接受 `failed` 与 `invalid_format`；状态标签仍区分「格式不正确」「未生成」，重填成功回主列表。
11. 「打开上传页并预填」会带上本次上传与 AI重填中 `failed` 记录的链接/标题供手填；`invalid_format` 仍跳过。
12. 历史窗口说明、AI/ZIP/Key 说明同步精简；`software/README.md`、`docs/help/1-网站使用.md`、`docs/help/3-上传助手.md` 已更新。

## 3. 关键文件

- 搜索 AI：`shared/ai-screening.ts`、`shared/ai-screen-cache.ts`、`web/src/pages/Search.tsx`、`web/src/styles.css`、`src/api/materials.ts`、`src/ai/glm-official.ts`、`src/ai/screen-cache.ts`。
- 上传助手：`software/uploader/chuandeng_uploader.py`（主要）、`software/uploader/ai_assist.py`、`software/README.md`。
- 测试：`tests/ai-screening.test.ts`、`tests/ai-screen-cache.test.ts`、`tests/frontend.test.tsx`、`tests/downloads.test.ts`、`tests/search-layout.test.ts`、`tests/python/test_task11.py`、`tests/python/test_task12.py`。
- 发布/下载：`src/downloads.ts`（`UPLOADER_ARCHIVE_KEY` = fix1）、`src/api/uploader.ts`（`DEFAULT_UPLOADER_URL` = fix1）。
- 结果/设计：`R_and_Q/results/资料共享网站-精简版 资料共享网站-result_12_brief.md`、`docs/AI_ASSIST_DESIGN.md` v0.20。

## 4. 验证（2026-12-24 本轮）

- **PASS tsc**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` 与 `node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit` 均 exit 0。
- **PASS Vitest**：`node node_modules/vitest/vitest.mjs run` → **26 文件 203 项全部通过**。
- **PASS Python**：`python -X utf8 -m unittest discover -s tests/python -p 'test_*.py'` → **95 项 OK（skipped=1）**。
- **PASS 上传助手打包**：本地 `software/releases/chuandeng-uploader-20261224-task12-fix1.zip`，130,251,369B，SHA-256 `A99E812E…B555`；内含 exe 130,981,360B，SHA-256 `71BFADAE…B92C`；zip 无坏条目、内嵌 exe 与 dist 哈希一致、`使用说明.md` 与当前 `software/README.md` 字节一致。
- **PASS 冻结包**：exe `--ocr-self-test` 通过（RapidOCR 输出「高等数学期末复习提纲」）；GUI 主窗口标题「传灯·GitHub&AI资料上传助手」。
- **PASS Web 构建**：`assets/index-DgHrJo3v.js`（388,527B，SHA-256 `D3F37288…9AAC`）、`assets/index-BWod0cho.css`（57,094B，SHA-256 `576921CC…AF440`）。

## 5. 演示站与上传状态（最重要）

- 演示 Worker 100% 版本：**`13cfbee2-2df0-4fe8-a71a-9e491fb8ed82`**。
- `/api/uploader` 返回 **`/downloads/chuandeng-uploader-20261224-task12-fix1.zip`**，`/api/health` 200 ok/demo/D1/KV ok。
- 演示 R2 当前对象是 fix1 的**上一构建**：130,251,345B，ETag `f50e7b0d…d9fa`，**exe 与本地最新包相同（71BF…）**，仅包内 `使用说明.md` 为旧一版。
- 用户明确说「先别上传了」，**更新 README 后的最新本地 fix1 包未再上传**；不要自行续传，需用户明确同意。
- 之前已验证该上一构建：HEAD 200/zip、Range 206 `PK\x03\x04`、完整下载 SHA-256 与那一版本地包一致；最新本地包未做远端下载复核。
- 正式站/正式 D1/KV/R2 未触碰；旧固定路径 `/downloads/chuandeng-uploader.zip` 仍可能命中边缘缓存，不要切回。

## 6. 未验证 / 风险 / 待决定

- **真实登录端到端未测**：未用演示站真实登录验证「Worker AI → 额度/失败 → GLM 官方」以及相关度排序的真实模型分数质量；逻辑由单测/假输出覆盖。
- **上传助手真实 AI 失败场景未复现**：本次修复由假分析结果 + Tk 控件回归覆盖，真实 API 额度/断网/不支持文件类型仍需用户验收。
- **本地最新 fix1 包与演示 R2 不一致（仅 README 文案）**：是用户叫停上传造成；不要隐瞒，也不要未经授权重传。
- **task_10 验收问题仍未说明**；task_10/11/12 都未提交，提交前必须剥离外部删除/假重命名/结果前缀/`绑定 GitHub.pdf` 等非本线程改动。
- **正式站未授权**，不得写入或部署。

## 7. 推荐下一步

1. 让用户用新 fix1 exe（可从演示站 `/api/uploader` 下载；exe 已含修复）真实试一次：AI 填写后「未生成」记录应自动进入 AI重填，状态列显示「未生成」，点 AI重填可重试；成功回「本次上传内容」。
2. 用户验收后，再询问是否允许把**最新本地 fix1 包**重新上传演示 R2（替换同一 key），并决定是否提交 git；提交前逐文件剥离外部改动。
3. 若用户要继续改 AI 结果排序/展示，先看 `shared/ai-screening.ts` 的 `score` 与 `AI_SCREEN_CACHE_VERSION`，不要重复改通道顺序。

## 8. 最小可粘贴的下线程提示

```text
Workspace: D:\资料共享网站
Branch: main
Status: in-progress
Done when: 用户验收 task_12（AI 智筛 Worker 优先/排序、上传助手 12 项、未生成进 AI重填），并明确是否重传最新 fix1 包、是否提交 git；正式站须另行授权。
Current date: 2026-12-24

先读 docs/HANDOFF_2026-12-24_AFTER_TASK12.md 与 docs/AI_ASSIST_DESIGN.md v0.20；更早交接只看历史。
本轮已完成代码/测试/本地修复包，演示站已部署但 R2 仍是 fix1 上一构建（exe 相同、README 旧一版），用户已明确「先别上传了」，不要再续传，除非用户明确同意。
HEAD 仍为 2fd7b2b，task_10/11/12 均未提交；工作区混有外部删除/假重命名、结果前缀和 绑定 GitHub.pdf，勿回退/勿盲目提交。
下一步：请用户用 fix1 新 exe 验收「未生成 → AI重填」流程；确认后再处理上传与提交。敏感文件 .dev.vars、账号/、R_and_Q/tasks、.rq、.tmp 永不提交/回显；正式站未授权。
```
