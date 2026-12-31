# 精简版 资料共享网站-result_6_brief

> 日期：2026-12-21（Asia/Shanghai）｜ 任务：`R_and_Q/tasks/资料共享网站-task_6.md` 三项｜ 状态：**已完成并部署演示站**

## 三项结果

1. **找资料 AI 筛选对“计网”无效**
   - **只读现场**：演示 D1 当前有 **34 条已发布**资料（外部导入后的数据，本轮未改库），34 ≤ 单次 AI 候选上限 60，因此全部进入候选池；目标《计算机网络与通信期中试卷及部分答案解析资料包》为 `published`，课程名“计算机网络”，标签含“计算机网络/期中试卷/答案解析/子网划分…”。原词“计网”不直接命中该标题，但受控别名 `curatedAliasTerms('计网') = ['计算机网络']`，只读 SQL 核对受控别名补充可命中 2 条（含目标）。
   - **根因**：候选里已包含目标；发给模型的 `query` 只有“计网”，原系统提示偏保守、没有校园简称说明，模型可能不认识该缩写而返回空匹配（合法空结果），表现为 AI 筛选没效果。
   - **修复**（`shared/ai-screening.ts`）：系统提示明确“查询可能是校园简称/缩写，例如‘计网’通常指‘计算机网络’，同一课程简称与规范称谓应视为相关”；`buildAiScreeningMessages` 调用受控别名表，把 `queryAliases`（如 `["计算机网络"]`）随 user JSON 发给模型，同时保留原始 `query`。仍只接受白名单 ref，候选内容仍是不可信数据；消息/提示词变化会改变本地缓存键，旧的空结果缓存不会继续命中。
   - **测试**：新增 `tests/ai-screening.test.ts`（系统提示、`queryAliases`、无别名查询不加字段）、`tests/ai-search.test.ts`（计网请求带 `["计算机网络"]`，模型返回 `c14` 映射回《计算机网络与通信期中试卷…》且不泄露 Key）、`tests/search-assist.test.ts`（计网→计算机网络）、`tests/frontend.test.tsx`（真实前端流程发送 `queryAliases:["高等数学"]`）。
   - **边界**：未读取或调用用户的真实 API Key/付费模型，模型行为以假 transport 回归验证；候选数据与别名命中由演示 D1 只读查询核对。

2. **删除搜索页的学院下拉筛选**
   - `web/src/pages/Search.tsx` 移除 `CollegePicker`、`collegeInput`、URL `college` 筛选状态及依赖；请求 `/api/materials`、`/api/materials/related`、`/api/materials/ai-candidates` 不再携带 `college`，旧 `?college=` 链接参数被忽略；占位改为“资料名、课程、教师等”，未登录说明去掉“学院”。删除已无引用的 `web/src/CollegePicker.tsx`。
   - 保留资料卡片上的学院徽标（只是元数据展示）；后端 API 的 `college` 过滤能力仍保留用于兼容/其他调用，关键词 `q` 仍可匹配学院元数据。
   - `tests/frontend.test.tsx` 更新：搜索页无学院 combobox/无“全部学院”、新占位；AI 候选和别名请求体不含 `college`。

3. **上传页简介框加宽**
   - `web/src/styles.css`：`.upload-page .upload-extra-row` 从 `minmax(0,1fr) minmax(240px,0.7fr)` 改为 `minmax(0,1fr) 220px`，简介列占满剩余宽度；`.upload-description textarea` 显式 `width:100%`，仍与预览图并排、不增加纵向高度。
   - 1280×1000 本机无头 Edge 实测：整行 1100px，简介 textarea 宽 **872px**、预览列固定 **220px**（旧 1:0.7 分栏同宽约 642px，约加宽 230px）。截图：`R_and_Q/results/assets/task6-20261221/submit-wide-description.png`（本地开发库 + 合成数据）。

## 验证

- **类型检查**：`tsc -p tsconfig.json --noEmit`、`tsc -p web/tsconfig.json --noEmit` 均通过。
- **Vitest**：**21 文件、179 项全部通过**（task_6 新增 2 项，另更新既有断言）；覆盖别名提示/映射、无学院筛选请求、既有全部功能。
- **Python**：`python -B -m unittest discover -s tests/python -p 'test_*.py'` → 66 项运行 OK（skipped=1，可选 Office；本轮未改 Python）。
- **构建**：`vite build --config web/vite.config.ts` 成功 → JS `assets/index-BgscWIp4.js`、CSS `assets/index-CCuyKgXt.css`。
- **本机真实浏览器**：无头 Edge 登录本地 Wrangler（localhost 开发库）截图并测量简介框宽度，见上；无残留进程。

## 演示发布与边界

- 仅执行 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc` 发布演示 Worker **`chuangdeng-demo`**，新版本 **`71053e43-983d-4433-bb48-5fe30b412e0b`**；绑定仍为演示 D1 `chuwang-demo-db` / KV / R2 `chuandeng-demo-downloads`、`ENVIRONMENT=demo`。
- 线上只读核对：`/api/health` HTTP 200、demo/D1/KV ok；首页引用新 JS/CSS 且与本地 SHA-256 完全一致；线上 JS 含 `queryAliases` 与“计网通常指计算机网络”提示，不含已删除的“全部学院”占位；CSS 含 `minmax(0,1fr) 220px`；`/api/public/summary` HTTP 200 `Cache-Control: no-store`、`total=34`；`/api/uploader` 默认链接仍为 `?v=20261220-clean-ui`。
- **未动**：正式站 `chuandeng.xyz`、正式 D1/KV/R2；本轮未改演示 D1 数据、未改上传助手 Python/发布 zip/exe；演示库现有 34 条已发布资料为外部导入后的现状。文档已同步 `docs/AI_ASSIST_DESIGN.md` v0.11 与 handoff 补记。
