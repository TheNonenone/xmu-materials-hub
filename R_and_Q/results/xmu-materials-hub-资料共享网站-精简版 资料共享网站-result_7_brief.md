# 精简版 资料共享网站-result_7_brief

日期：2026-12-21｜状态：task_7 已完成，已部署独立演示站。

## 完成内容

1. **硅基流动换成 Worker AI**
   - 搜索页通道改为 `DeepSeek 官方（默认主通道，自带 Key）`、`Worker AI（免费通道，无需 Key）`；已删除硅基流动配置、请求分支、文案、测试与 CSP 来源。
   - 选 Worker AI 自动启用，由传灯 Worker 经 `env.AI` 调用 `GLM-4.7-Flash` 精排；用户 Key 不进 Worker，平台无付费 Key、不调用需付费计划的模型、不自动充值。
   - 新增 D1 `ai_usage_daily` 原子预算：日硬上限 **7,500 Neurons < 10,000 免费额度**；用尽或账本不可用时不调用，不产生 Workers AI 超额费用（账号须为 Workers Free 才绝对无账单）。

2. **全库多路召回 + AI 精排**
   - 取消“先取最新 400 再挑 60”；全部已发布且符合当前硬筛选的资料进入召回。
   - 三路：①原查询/拆分词字面匹配；②受控校园别名字面匹配；③公开画像语义向量相似度（`qwen3-embedding-0.6b`，1024 维，缓存到 D1 `material_embeddings`，首次按需补算全库）。
   - 加权 RRF 合并去重并保证每路靠前命中进入，最终最多 **80 条**交 AI，采纳最多 20 条；仅公开清洗画像，不含原文/链接/提交者身份。多路召回仍非穷尽，首次补算会增加延迟和免费额度消耗。
   - DeepSeek 主通道仍由浏览器直连，原请求/别名提示/白名单/Key 仅内存不变。

3. **结果双按钮 + 删除受控别名补充**
   - 启用 AI 并搜索后，结果区显示 **「原词搜索」**、**「AI智筛」** 按钮；默认原词视图，点击 AI智筛查看精排结果/加载/失败/空态，互不混排；清 Key、切通道或退出即停用。
   - 删除 `src/db/related-search.ts`、`POST /api/materials/related`、前端相关 state/effect/UI 及旧 `pickAiCandidateRows`。受控别名仅保留为内部召回一路及模型 `queryAliases`，不再单独显示。

4. **搜索页文字精简**
   - 设置入口/状态/按钮/错误提示改为短句，删除重复长段与误导的候选计数文案；同步更新 AI 设计文档（v0.13）、帮助和软件 README。

## 验证与发布

- **PASS**：Worker/Web `tsc --noEmit`；Vitest **23 文件 191 项全部通过**（新增 `tests/ai-recall.test.ts` 8 项、`tests/workers-ai.test.ts` 4 项；含旧资料语义召回、三路融合、预算停用、GLM 参数/白名单、双按钮切换、Worker 无 Key 同源请求）；Python `unittest` 66 项 OK（skipped=1，未改 Python）。
- Vite：`assets/index-DV8EjPvT.js`（398,489B，SHA-256 `C76D8262F1019121588F72F862E812FB25404FD098A2BEFD463A6863FAE72239`）、`assets/index-DkVRM8ZI.css`（57,067B，SHA-256 `51FEFBC8BB39B30B14CF89AC333FC44FF4119D9409E0A119231A99296EE88F16`）。
- 仅演示配置：D1 应用 `0017_ai_recall.sql`（新表已建，published 仍 34，未改资料数据）；`deploy -c wrangler.demo.jsonc` 最终 Worker 版本 **`798aa40f-22ce-446a-bd3c-56ba2cc5ee8e`**。线上 `/api/health` ok/demo、summary 200 no-store total=34、两资产线上哈希与本地一致、CSP 无硅基流动；`ai-screen` 未登录 401，旧 `related` POST 405，上传助手默认链接未变。
- **真实 Workers AI binding**：用临时 demo-only 探针实际调用后删除并重部署最终版。`qwen3-embedding-0.6b` 查询/文档分别返回 `shape:[1,1024]`、有限向量（约 1.18s/0.83s）；`GLM-4.7-Flash` 返回合法 JSON 形态内容，usage `45+17=62 tokens, neurons=0.8663`（约1.10s）。临时探针 Worker 已删除，线上探针路径仅返回 SPA HTML。

## 未验证 / 边界

- 未用真实登录会话走完整 `/api/materials/ai-screen`（含 D1 向量缓存写入、预算预留/结算）端到端；以上由单测/假 transport 与真实绑定直测组合验证。未做本轮真实浏览器截图验收，未用有效 DeepSeek Key 重测主通道。
- 账号若已是 Workers Paid 或另有预付费额度，应自行核对 Cloudflare 计划；本改动不部署正式站、不改正式 D1/KV/R2、不重建上传助手包。`wrangler.jsonc` 仅源码加 AI binding，未发布；外部既有 task_5 brief 改名与 clean-ui 解压目录保持不动。
