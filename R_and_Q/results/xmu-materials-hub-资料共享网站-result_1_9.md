# 资料共享网站 result_1_9：搜索页新增硅基流动免费 AI 通道

- 日期：2026-12-21（Asia/Shanghai）
- 状态：**已完成，已部署到独立演示站**
- 需求：按上一轮建议，“主通道保持不动，新增一个免费通道”。

## 1. 交付结论

- **主通道不变**：DeepSeek 官方仍是默认且唯一的主通道，继续使用 `https://api.deepseek.com/chat/completions` / `deepseek-flash`、`thinking:{type:"disabled"}`、JSON 输出、25 秒超时与原来的白名单/别名/缓存规则。没有新增 Worker 代理，没有把用户 Key 发进传灯 Worker。
- **新增免费通道**：搜索页 AI 设置新增“硅基流动免费模型（免费通道）”选项，使用 `https://api.siliconflow.cn/v1/chat/completions` / `Qwen/Qwen3-8B`，请求 `enable_thinking:false` 与 `response_format:{type:"json_object"}`，不发送 DeepSeek 的 `thinking` 字段。
- **免费但自带 Key**：免费通道是让用户用自己的硅基流动 API Key 调免费模型，不是匿名免 Key、不是传灯代付或代转。界面明确说明需自行注册、实名/免费清单/额度/限流/价格以服务商为准，小模型可能更慢、漏选或误判。
- **Key 安全**：两条通道的 Key 都只存在当前页面内存，不写 localStorage/sessionStorage、不写日志、不回显、不进 Worker；内存 Key 记录所属通道，只可被该通道读取/发送。切换通道会清除上一通道 Key、输入草稿、启用状态和旧结果；退出登录/清除 Key 同样清除并恢复默认主通道。
- **缓存与结果隔离**：缓存归属改为“通道 + Key”，键也包含通道；主通道与免费通道不共用结果，旧请求迟到不污染新通道；保留 10 分钟/最多 20 条的内存缓存，保持候选最多 60、白名单解析与最多采纳 20 条。

## 2. 实际改动

| 文件 | 改动 |
|---|---|
| `shared/ai-screening.ts` | 新增通道类型与配置：`DEFAULT_SEARCH_AI` 值不变、`DEFAULT_SEARCH_AI_PROVIDER="deepseek"`、`SEARCH_AI_PROVIDERS`/`SEARCH_AI_PROVIDER_LIST`（DeepSeek 主通道、硅基流动免费通道）。 |
| `web/src/lib/ai-search.ts` | `setSearchAiKey(key, provider)` 记录归属，`getSearchAiKey(provider)` 只返回该通道 Key；`screenSearchCandidates` 新增 `provider` 默认 `deepseek`，按通道选择端点/模型/关闭思考字段；缓存归属与键加入通道；硅基流动 401/403 给出脱敏的实名/权限提示。 |
| `web/src/pages/Search.tsx` | AI 设置内新增原生单选卡片（默认 DeepSeek 官方 / 免费通道硅基流动）；动态 Key 标签与说明；切换清 Key/停用/清旧结果；保存并启用与直接搜索/回车自动保存均适用于当前通道；错误提示兼顾额度/限流/切换通道。 |
| `web/src/styles.css` | 末尾新增 AI 通道单选卡片样式 `.ai-channel-picker/.ai-channel-choice/.ai-channel-copy`，窄屏与深浅主题可用。 |
| `src/index.ts` | CSP `connect-src` 仅新增 `https://api.siliconflow.cn`，保留 `https://api.deepseek.com`、Turnstile 等既有来源。 |
| `tests/ai-search.test.ts` | +3 项：免费通道真实请求形状与共享别名/白名单；同 Key 跨通道缓存不串且内存 Key 归属隔离；硅基流动 401/403 脱敏实名/权限提示。 |
| `tests/frontend.test.tsx` | +1 项：默认主通道与请求不变；切到免费通道清旧 Key/结果；免费通道只填 Key 直接搜索自动启用，仅请求硅基流动且参数正确；切回主通道再次清除。 |
| `docs/AI_ASSIST_DESIGN.md` | 升至 **v0.12**，补本通道选型依据、安全边界、验证与演示版本。 |
| `docs/help/3-上传助手.md`、`docs/help/1-网站使用.md`、`software/README.md` | 同步双通道说明、自带 Key/不代付/切通道清除等边界；上传助手 exe/zip 未重建，未改外部解压目录。 |
| `R_and_Q/results/资料共享网站-result_1_9.md` | 本结果文件。 |

## 3. 选型依据（公开信息，非有效 Key 实测）

2026-12-21 查阅官方公开页面：

- 硅基流动模型价格页当前列出 `Qwen/Qwen3-8B`，输入/输出价格为免费，模型信息 `jsonModeSupport:true`；完整免费清单和价格可能由平台调整。
- 官方 Rate Limits 文档说明免费模型调用免费、需实名认证后使用全部免费模型，限流与免费模型支持会动态变化。
- 官方 JSON 模式文档说明用 `response_format:{"type":"json_object"}`；官方 API/推理文档说明 Qwen3 可用 `enable_thinking` 切换推理模式。客户端因此发送 `enable_thinking:false`，未把 DeepSeek 专有 `thinking` 字段发给硅基流动。
- 无凭据 CORS 预检（请求 Origin `https://chuangdeng.xyz`、POST、`authorization,content-type`）对硅基流动返回允许跨域响应头；这不替代带真实 Key 的成功调用验证。

参考：<https://www.siliconflow.cn/pricing>、<https://docs.siliconflow.cn/docs/userguide/faqs/rate-limit-and-upgradation>、<https://docs.siliconflow.cn/docs/userguide/guides/json-mode>。

## 4. 最终验证

以下均为本轮实际执行结果：

- **PASS**：`node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit`（无输出）。
- **PASS**：`node node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit`（无输出）。
- **PASS**：`node node_modules/vitest/vitest.mjs run` → **21 文件 184 项全部通过**（较接手时 180 项新增 4 项；含真实 React/jsdom 的通道切换、免费通道自动保存请求形状、Key 不泄露断言）。
- **PASS**：`$env:PYTHONDONTWRITEBYTECODE='1'; python -B -m unittest discover -s tests/python -p 'test_*.py'` → **Ran 66 tests，OK (skipped=1)**；本轮未改 Python/上传助手程序。
- **PASS**：`node node_modules/vite/bin/vite.js build --config web/vite.config.ts`：
  - 新 JS `assets/index-CkhaRiTR.js`，402,537B，SHA-256 `9A0EDF7867FAFD3F3C5285DCD076ECC974571A77A79E1D0ED7BB3FE2543FBB8B`。
  - 新 CSS `assets/index-S7McN1t7.css`，56,896B，SHA-256 `8D92B0C39D2D6D06F1C51CE022225D60A6226751EFA7FD3F6BA14B591091345A`。
  - SW 仍 `chuandeng-v8`（本轮未改 SW）。
- **真实端点可达性（无有效 Key）**：用无效测试 Key 向 `https://api.siliconflow.cn/v1/chat/completions` 发送与客户端同形的请求，返回 HTTP **401**、`Token is invalid.`；响应未回显测试 Key，未发生模型推理或费用。
- **演示发布**：只执行 `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.demo.jsonc`；部署到独立演示 Worker `chuangdeng-demo`，新版本 **`85ad2973-4c79-4a8f-8b4a-a820734d08b6`**。
- **线上只读验收（https://chuangdeng.xyz）**：
  - `/api/health`：`ok=true`，D1/KV 均 `ok`，环境 `demo`。
  - `/api/public/summary`：HTTP 200，`Cache-Control: no-store`，`total=34`（未写演示 D1）。
  - 首页 HTTP 200，引用新 `assets/index-CkhaRiTR.js` 与 `assets/index-S7McN1t7.css`；两文件线上 SHA-256 与本地 `web/dist` 完全一致。
  - 首页 CSP 同时含 `https://api.deepseek.com` 与 `https://api.siliconflow.cn`。
  - 线上 JS 含硅基流动端点、`Qwen/Qwen3-8B`、`enable_thinking`、免费通道提示、切换清 Key 文案；线上 CSS 含 `.ai-channel-choice`。
  - `/api/uploader` 仍为 `/downloads/chuandeng-uploader.zip?v=20261220-clean-ui`，上传助手对象未改。

## 5. 未验证 / 边界

- **未用真实有效的硅基流动 Key 做免费模型成功推理实测**：未注册/读取任何用户密钥，未验证有效 Key 的实际返回结构、JSON 合规率、延迟、真实限流、实名要求触发、“计网→计算机网络”/高数等命中质量或成本。请求体兼容性由官方文档 + 同形无效 Key 探测 + 假 transport 回归支持，不等于真实模型质量验收。需用户自行用有效 Key 在页面验证；若真实模型不支持某参数/已下线/已不再免费，页面只显示脱敏错误，主通道与原词/别名结果不受影响。
- **免费是服务商当期政策**：`Qwen/Qwen3-8B` 当前公开价目为免费，但免费模型清单、价格、实名要求、额度、速率限制和可用性都可能调整；本轮未接入付费兜底、模型切换面板或平台代付。
- **未做本轮新的无头 Edge 浏览器截图/视觉验收**：本轮已完成 Vite 构建、React/jsdom 回归与线上资源/CSP 只读核对；未声称已完成真实浏览器视觉验收。
- 未部署正式配置（`wrangler.jsonc`）、未访问/写入正式 D1/KV/R2、未改上传助手 `SUBMIT_URL`、未重建上传助手 exe/zip 或演示 R2 包。`software/README.md` 源文档已更新，但已发布 clean-ui 压缩包内的随包使用说明仍是旧版。
- 接手时外部既有变动保持原样：R_and_Q 自动改名的 task_5 brief（删除旧路径 + 新增带项目前缀路径）与未跟踪的 `software/releases/chuandeng-uploader-20261220-clean-ui/` 均未回退、未编辑、未纳入本次提交。

## 6. 推荐下一步

请用有效的硅基流动 API Key 在演示站「找资料 → AI 智能筛选」选“硅基流动免费模型”，填入后直接搜“计网”或“高数”，确认真实命中与响应速度；主通道可继续用原 DeepSeek 设置。若实测发现模型漏选/超时，可优先考虑在同一免费通道内换用硅基流动当期更合适的免费模型或调适配参数，不应未经验证就改默认主通道。
