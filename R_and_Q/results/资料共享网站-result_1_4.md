# 资料共享网站-result_1_4：上传助手简约护眼界面 + 右上角统一设置

> 日期：2026-12-20 ｜ 请求：美化上传助手界面，简约、护眼；右上角增加设置按钮，把所有配置放到设置里 ｜ 状态：**已完成并发布到独立演示环境**

## 一、完成内容

### 1. 简约护眼主题
- 上传助手（`software/uploader/chuandeng_uploader.py`）由系统灰色 `vista` 风格改为 `clam` + 低饱和「晨雾绿」护眼色板：灰绿底 `#EAF0EA`、暖白卡片 `#F7FAF5`、深绿灰文字 `#24352D`、墨绿强调 `#3C7A61`、浅绿状态/选中/进度条，避免大面积纯白/纯黑与厚重分组框。
- 主窗重排为：左侧「灯」品牌 + 标题/副标题，右上角「使用说明」「⚙ 设置」；下方依次为柔绿状态药丸条、「上传资料」暖白卡片、「本次上传内容」暖白卡片、浅绿状态条。
- 按钮分级：主操作墨绿实心（连接/保存/上传），浅绿强调（选择文件、提交上传页、复制链接等），柔和/安静按钮用于次级操作；文件列表增加内边距、柔和底色/边框/选中色；新增可见的绿色进度条；表格、滚动条、输入框、复选、标签页、设置弹窗统一配色与字体。保留 DPI 缩放与窗口拉伸/分屏。

### 2. 右上角唯一「⚙ 设置」入口，集中全部配置
- 主窗口不再常驻显示 GitHub 令牌、仓库名、连接/检查仓库按钮、独立「AI 助手设置」、「高级设置」；这些控件只在设置弹窗里存在。主窗仅保留使用说明、上传/清空/历史/复制/删除、AI 辅助填写、提交上传页等操作；ZIP 是否拆 PDF 是本次上传选项，仍在选择文件下方。
- 设置弹窗含三页标签：
  1. **GitHub 与仓库**：GitHub 令牌输入/显示隐藏/「连接 GitHub」、当前账号状态、清除本机令牌（需确认）；仓库名、「创建 / 检查仓库」、仓库状态与公开仓库提示。
  2. **AI 助手**：启用 AI 辅助、API 地址、模型名、厦大网关/DeepSeek 官方快速填入、AI API Key（仍 Windows DPAPI 加密，不回显）、清除已保存 Key、OCR/缓存/隐私说明。
  3. **上传参数**：版本名、GitHub 标题、文件名自动命名规则与原高级设置说明。
- 底部「保存设置」一次校验并保存仓库名、AI 非秘密设置/AI Key、版本名、GitHub 标题；「取消」/Esc 不保存关闭。未验证的新令牌禁止保存；GitHub 请求进行中禁止关闭；连接/仓库结果仍同步主窗状态药丸。兼容入口 `_open_ai_settings` / `_open_advanced` 仍可直接打开对应标签页。
- 安全策略不放宽：GitHub 令牌仅本机配置；AI Key 只走 DPAPI；密码学/缓存/预填/日志不含 Key。新增的「清除本机令牌」仅删除 `token/login` 配置并重置连接/仓库状态，不删除历史上传记录、GitHub 文件或其它配置。

### 3. 文档与测试
- 更新 `software/README.md`（会打包为发布包里的「使用说明.md」）与 `docs/help/3-上传助手.md` 为统一设置流程，并同步此前已实现的 ZIP 本机 OCR 说明；`docs/AI_ASSIST_DESIGN.md` v0.8、`DECISIONS.md` 记录设计决定。
- 新增 `tests/python/test_uploader_ui.py` 6 项真实 Tk 控件回归：护眼主题与唯一右上角入口、三页设置/配置控件归属/窗口复用、保存仓库+AI+上传参数且明文配置不含 Key、未验证令牌阻止保存/关闭 AI 可保存、确认后清除本机令牌、模拟 GitHub 成功连接与仓库检查真实 UI 回调。旧 AI/高级独立弹窗实现已移除。

## 二、验证证据

- PASS：`python -B -m unittest discover -s tests/python -p 'test_*.py'` → **65 项运行、64 通过、1 项原可选 Office COM skipped**。
- PASS：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`、`-p web/tsconfig.json --noEmit`；`node node_modules/vitest/vitest.mjs run` → **18 文件 165 项通过**；`vite build --config web/vite.config.ts` 成功（`assets/index-BAb6Uffu.js`、`assets/index-DDyLDObn.css`）。
- PASS：真实 Tk 界面预览（隔离 APPDATA、假预览数据）逐一截图核对：空状态主窗、有内容/已连接/已上传状态、设置的 GitHub/AI/上传参数三页。截图见 [主窗空状态](assets/uploader-ui-20261220/main.png)、[主窗有内容预览状态](assets/uploader-ui-20261220/main-populated-preview.png)、[AI 助手设置页](assets/uploader-ui-20261220/settings-ai.png)。
- PASS：PyInstaller 新冻结 exe 启动窗口标题「传灯 · GitHub 上传助手」、Responding=True，已正常关闭无残留；离线 OCR 自检仍成功。
- PASS（只读线上 demo）：`/api/uploader` 返回 `/downloads/chuandeng-uploader.zip?v=20261220-eye-care-settings`；带版本 HEAD 200、`Content-Length: 130235124`、`ETag: "af666e75ff8de1d646706861fd2e3554"`、`Cache-Control: public, max-age=0, must-revalidate`；Range 32 字节为 `PK\x03\x04`；首页引用 `assets/index-BAb6Uffu.js` 且 bundle 含新版本链接；`/api/health` demo/D1/KV ok。

## 三、新发布物（仅演示环境）
- exe：130,967,880B，SHA-256 `e843f5d0def7ca0814b193b6b8ef70f83e79ded0f23aa78c40913e3fc934f807`，MD5 `fe9266edac07fd67119d262a08ae820c`。
- 发布 zip：`software/releases/chuandeng-uploader-20261220-eye-care-settings.zip`，130,235,124B，SHA-256 `33f2d74ca0efe6c789ab6cd8945d40d7348f5f7ba5412e93a31d529262ab9fab`，MD5/ETag `af666e75ff8de1d646706861fd2e3554`；zip 条目 `传灯上传助手.exe` + `使用说明.md`，`testzip` 无坏条目，使用说明为新版界面流程。
- 已上传独立演示 R2 `uploader/chuandeng-uploader-20261220-eye-care-settings.zip`，再 `wrangler deploy -c wrangler.demo.jsonc`；最终演示 Worker 版本 **`79d9fc02-8f4b-4dde-bfbf-6d9d15b60023`**。旧 ocr-cache 包仍保留，未覆盖旧对象。

## 四、边界
- 只更新独立演示站；正式站 `chuandeng.xyz`、正式 D1/R2/KV 与本轮无关且未触碰，上传助手 `SUBMIT_URL` 仍为演示 `https://chuangdeng.xyz/submit`。
- 本轮聚焦界面/配置重构，连接 GitHub 与仓库检查用 mock 验证了真实 UI 回调；未再次发起真实 GitHub 上传或真实 AI 调用（上一轮 task_3 已做过真实端到端并留档）；预览截图使用示意数据，不代表真实账号/文件。
