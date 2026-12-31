# 资料共享网站-result_1_7：填写 Key/启用后搜索不显示 AI 筛选区域（根因与修复）

> 日期：2026-12-21（Asia/Shanghai）｜ 来源：用户反馈“已启用 AI 筛选并填了 API Key，但点击搜索没有出现‘正在用 AI 筛选资料…’或‘AI 筛选结果（N 条）’”｜ 状态：**已修复并部署演示站**

## 结论

- 代码逻辑本身：搜索页 AI 区域渲染条件是 `q && aiEnabled && aiKey`；原界面里 Key 输入框的内容只保存在 `aiKeyInput` 草稿中，**必须点击旧按钮“仅在本次会话使用”** 才会调用 `setSearchAiKey` 写入内存 `aiKey` 并 `setAiEnabled(true)`。填了 Key 后直接点“搜索”不会提交草稿，`aiKey` 仍为空、`aiEnabled` 仍为 false，所以整段 AI 区域不会渲染，也不会发任何模型请求。按钮旧文案也不够明确。
- 本机真实浏览器对照：按旧流程“填 Key → 点仅在本次会话使用 → 搜索”，页面确实先出现“正在用 AI 筛选资料…”，发出 `POST /api/materials/ai-candidates` 和 `POST https://api.deepseek.com/chat/completions`，随后因测试 Key 无效显示“AI 筛选暂不可用”。因此并非 AI 调用完全没实现，而是“只填 Key 直接搜索”这条路没有提交草稿。
- 另：Key 只存页面内存，刷新/关闭/退出登录即清除（安全设计）；刷新后需重新填写，代码会在未配置时明确显示“未配置；原关键词搜索不受影响”。

## 修复内容

- `web/src/pages/Search.tsx`
  - `saveSearchAiKey()` 改为可校验空草稿并返回布尔值；按钮文案改为 **“保存并启用”**（title 说明仅保存在当前页面内存）。
  - `submit(e)`：若 `aiKeyInput.trim()` 非空，**先自动保存并启用 AI，再执行搜索**；Key 输入框内按 Enter 同样保存并启用。
  - 只输入 Key 草稿时状态文案实时变为“已填写；点击搜索会自动保存并启用 AI 筛选”，让用户知道将要发生什么。
  - 原有安全边界不变：Key 仍只在页面内存，不写 localStorage/sessionStorage、不发给传灯 Worker；无效或含非法空白的 Key 仍提示错误且不阻塞原词搜索。
- `tests/frontend.test.tsx`
  - 新增回归：只填 Key、不点保存按钮，输入“计网”直接点“搜索”，自动启用 AI 并显示 `AI 筛选结果（1 条）`，命中《计算机网络与通信期中试卷及部分答案解析资料包》，请求带 `queryAliases:["计算机网络"]`，请求/页面均不含 Key。
  - 原有“保存并启用”按钮流程、错误提示、清除 Key 等用例更新按钮名称后继续通过。

## 验证

- Worker/Web `tsc --noEmit` 通过。
- Vitest **21 文件、180 项全部通过**（task_6 最终 179 项，本次 +1）。
- Vite 构建成功：入口 `assets/index-OAJtWYPz.js`（400.30 kB，SHA-256 `F0761E6B296170CD8E74495FFE5E19DB739C7D5D034CD5646C45BA5990719457`），CSS 不变 `assets/index-CCuyKgXt.css`。本轮未改 Python。
- 本机无头 Edge 真实页面（localhost 开发库 + 无效测试 Key，不点保存按钮）：状态提示出现 → 输入“高数”点搜索 → 约 80ms 页面出现“正在用 AI 筛选资料…”、复选框已启用；网络抓到 `GET /api/materials`、`POST /api/materials/related`、`POST /api/materials/ai-candidates`、`POST https://api.deepseek.com/chat/completions`、`OPTIONS` 预检；约 250ms 后因测试 Key 无效显示“AI 筛选暂不可用”；无页面异常。未读取或调用真实用户 Key，未做有效 Key 的付费筛选实测。
- 演示发布：仅 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc`，演示 Worker `chuangdeng-demo` 新版本 **`5a6256fb-ef36-4081-acb0-a80e76e239fa`**。线上 `/api/health` 200 demo/D1/KV ok；首页引用 `assets/index-OAJtWYPz.js`，线上 JS 与本地 SHA-256 一致，含“已填写；点击搜索会自动保存并启用 AI 筛选”“保存并启用”文案。部署后短暂看到旧 HTML 的 Cloudflare 边缘缓存，随后自动更新为新引用；新 JS 直链可用。
- 未触碰正式站、正式 D1/KV/R2；未改演示 D1 数据、上传助手包/默认链接。

## 变更文件

- `web/src/pages/Search.tsx`
- `tests/frontend.test.tsx`
- `docs/AI_ASSIST_DESIGN.md`（v0.11 后续修复与验证补记）
- `docs/HANDOFF_2026-12-20_AFTER_TASK4.md`（顶部现场补记）
- 本结果文件 `R_and_Q/results/资料共享网站-result_1_7.md`
