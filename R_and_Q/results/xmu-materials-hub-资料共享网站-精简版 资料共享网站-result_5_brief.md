# 精简版 资料共享网站-result_5_brief

> 日期：2026-12-20（Asia/Shanghai）｜ 任务：`R_and_Q/tasks/资料共享网站-task_5.md` 五项｜ 状态：**已完成并部署演示站**

## 五项结果

1. **数据库重置后前端仍显示内容（缓存修复）**
   - 原因：`/api/public/summary`、`/api/courses/:code` 原先允许公开缓存 60/30 秒，前端 API 请求未绕过浏览器 HTTP 缓存；PWA service worker 的旧缓存壳也可能残留旧入口。另演示库重置后已按种子导入 6 条资料，所以页面显示这 6 条属于新库内容而非旧库。
   - 修复：`web/src/api.ts` 全部 API 请求加 `cache: 'no-store'`；上述两个公开接口改为 `Cache-Control: no-store`；`web/public/sw.js` 缓存升级 `chuandeng-v8`，页面导航强制 `cache: 'no-store'` 取最新壳、缓存壳只作离线兜底、API 永不进 SW 缓存；`web/src/main.tsx` 注册 SW 用 `updateViaCache: 'none'` 并主动 `update()`，旧 SW 被新版本接管时自动刷新一次。

2. **上传页学院选项 bug（根因修复）**
   - 根因：`Field` 原先用 `<label>` 包裹整个学院多选控件。选完第一个学院后，动态出现的“移除学院”按钮成为 label 内第一个可标注控件；点击分组标题或候选项时，label 的激活行为会把点击转发到该按钮，误删已选学院或导致第二次选择失效。
   - 修复：`Field` 新增 `group` 模式渲染 `div role="group"`，上传页、元数据编辑、重提编辑的多选学院均启用；`CollegeMultiPicker` 不再在 `onBlur` 时立即关闭（触屏先 blur 后 click 时选项不再消失），改为点外部/焦点移出分组关闭，选择同步更新，点输入框空白可继续聚焦输入。

3. **AI 填写资料后学院候选被当成已全部填入**
   - AI 返回 `college.status = uncertain` 时，候选仅作建议展示，前端只对 `status='suggested'` 的单个建议赋值；不确定候选默认**一个都不选中**，并新增回归断言确认没有任何“移除学院”标签。
   - 文案/样式改为“AI 候选学院（未选中，可多选）”，候选按钮为虚线 `+ 学院`，点击后才变为 `✓ 学院` 并计入；仍支持多选/全选候选，提交前仍需确认 AI 草稿。
   - 修复表单 `colleges` 与 AI 字段 `college` 命名不一致：用学院多选手动增删（或点“不采用”）后清除该 AI 候选状态，不再残留候选提示；选择器可连续添加多个学院。

4. **预览图可点击放大**
   - `web/src/ui.tsx` 新增 `ZoomableImage`：点击缩略图（或键盘 Enter/Space）打开全屏看图层，点遮罩/关闭按钮/按 Esc 关闭，打开时锁背景滚动，关闭后归还焦点；Esc 在捕获阶段处理，不连带关闭下层编辑弹窗。
   - 已接入资料详情、找资料/受控别名/AI 筛选卡片、课程页卡片、我的上传、审核详情、元数据编辑与上传页行内预览；资料卡片点缩略图只放大不跳转，点卡片其他区域仍进入详情。

5. **上传页文字精简、间距压缩**
   - 副标题缩为“一个链接一条资料，逐条核对后提交。”；步骤标题改“填写资料”“确认提交”，删除/缩短大段解释、重复提示、长按钮文案（批量操作统一“应用”），保留合规承诺、AI 必须确认、标题/链接必填、额度等有效约束。
   - 新增 `.upload-page` 紧凑作用域样式：简介与预览图并排（`.upload-extra-row`），卡片/链接行/输入框/按钮/提示间距整体收紧。1280×1000 无头 Edge 本机实测：新增 3 条链接框后首行高约 270px、三行整页高约 1811px；截图见 `R_and_Q/results/assets/task5-20261220/`（`submit-1row-viewport.png`、`submit-3rows-full.png`、`submit-preview-lightbox.png`，使用本地开发库与合成预览图）。

## 验证

- **类型检查**：`tsc -p tsconfig.json --noEmit`、`tsc -p web/tsconfig.json --noEmit` 均通过。
- **Vitest**：**21 文件、177 项全部通过**（新增 `tests/cache-headers.test.ts`、`tests/service-worker.test.ts`、`tests/college-picker.test.tsx`，共 +12 项；覆盖缓存头/SW 行为、label 误删回归、AI 候选未选中/手选清除、预览放大/关闭、精简文案与并排结构）。
- **Python**：`python -B -m unittest discover -s tests/python -p 'test_*.py'` → 66 项运行，OK（skipped=1，可选 Office；本轮未改 Python）。
- **构建**：`vite build --config web/vite.config.ts` 成功 → JS `assets/index-N2fJPYQ1.js`、CSS `assets/index-CGnNSJxh.css`、SW `chuandeng-v8`。
- **本机真实浏览器核对**：无头 Edge 登录本地 Wrangler 开发站（仅本地模拟库），截图核对上传页 1 行/3 行布局与预览放大层（900×560 图实际显示 900×560）正常，无残留进程。

## 演示发布与边界

- 仅执行 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 发布演示 Worker **`chuangdeng-demo`**，新版本 **`7b2e7b72-67e6-41c2-8d7f-e34cc83b750f`**；绑定仍为演示 D1 `chuwang-demo-db` / KV / R2 `chuangdeng-demo-downloads`，`ENVIRONMENT=demo`。
- 线上只读核对：`/api/health` HTTP 200、demo/D1/KV ok；`/api/public/summary` HTTP 200 `Cache-Control: no-store`、`total=6`；`/api/courses/math101` HTTP 200 `Cache-Control: no-store`、2 条；首页引用新 JS/CSS；线上 `/sw.js`、JS、CSS 的 SHA-256 与本地构建逐字节一致；`/api/uploader` 仍为 `?v=20261220-clean-ui`。
- **未动**：正式站 `chuandeng.xyz`、正式 D1/KV/R2；未改上传助手 Python/发布 zip/exe（默认 R2 包不变）；未写入新的资料/账号。
- 缓存修复使刷新即可拿到最新数据与最新壳；本轮未重新删库，演示库仍为上一轮重置后的全部 16 迁移 + 6 条已发布种子资料。改动已同步至 `docs/AI_ASSIST_DESIGN.md` v0.10 与 handoff 补记。
