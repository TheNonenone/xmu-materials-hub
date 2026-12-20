# 资料共享网站-result_1：Handoff 结果记录

> 日期：2026-12-20  
> 本次请求：`/handoff`（交接，不包含新功能开发或部署）  
> 交接状态：**in-progress**（已完成功能可继续演示；新待办与真实 API 验证待下一线程处理）

## 本次产出

- 完整交接文档：[docs/HANDOFF_2026-12-20.md](../../docs/HANDOFF_2026-12-20.md)，包含现场、已完成内容、验证证据、风险、关键文件、新待办和可粘贴给新线程的提示词。
- 本结果文件：`R_and_Q/results/资料共享网站-result_1.md`。
- 本次仅新增上述两份 Markdown，未改业务代码、未执行部署、未修改生产或演示资源。

## 当前工作区状态（已核对）

- Workspace：`D:\资料共享网站`
- Branch：`main`；HEAD `e619c87`（2026-11-29）。
- Dirty worktree：有，且包含本会话前已有的大量修改（README/DESIGN/DECISIONS、脚本、前端、上传助手等）；禁止回退无关改动。
- 本会话最终业务实现时间：2026-12-17；2026-12-20 交接时演示站 `/api/health` 仍为 `ok:true`、`environment:demo`、D1/KV `ok`。
- 在线只读检查仅访问演示站健康接口；12-20 没有部署操作。正式站 `chuandeng.xyz` 从未由本会话部署。

## 已完成的主要工作

1. **P0 检索基础**：校园简称受控别名（高数/线代/概统/大物等）、规范化、公开简介纳入原词检索；保留原词排序/分页。
2. **上传助手 P1a**：本地抽取、规则预填、用户自带 DeepSeek API 草稿、结构校验、最多一次二轮、低置信确认；Key 用 Windows DPAPI 加密单独保存。
3. **自动标签**：文件名规则提课程/阶段/用途标签，AI 从片段补充知识点标签；白名单清洗、最多 8 个、每个 ≤24 字；上传页预填可改可删。
4. **自动第一页预览图**：上传时本地生成真实第一页/首张幻灯片 JPEG（≤640px、≤600KB，不需 AI Key）；原文件成功后作为额外 GitHub Release 资产上传，预填到上传页可替换/移除；失败不回滚原文件。PDF 用 PyMuPDF，图片用 Pillow，Office 文档依赖本机 Microsoft Word/PowerPoint。
5. **P1b 关键词扩展**：搜索者浏览器内存保存自己的官方 DeepSeek Key；原词即时优先，AI 扩展结果独立成组，保留筛选、只查已发布；明确不称语义搜索。
6. **文档**：`docs/AI_ASSIST_DESIGN.md`、三份 v0.3 设计文档（DSH 实施契约/开发者规格/新读者完整版）+ 新读者精简版及 PDF；助手使用说明、站内帮助同步。
7. **演示发布**：独立演示站 <https://chuangdeng.xyz>（Worker `chuangdeng-demo`、独立 D1 `chuwang-demo-db`、KV、R2 `chuangdeng-demo-downloads`）；演示配置 `wrangler.demo.jsonc`，只接管 `chuangdeng.xyz/*`，未改该域已有 DNS。
8. **上传助手发布包**：`software/releases/chuandeng-uploader-20261217-ai-preview.zip`，64,023,824 字节，SHA-256 `f85f6bfc355da594a4304330be0d8f0779a462d46ef9f530ca364cc030744df7`；因超过静态资产上限，托管在演示 R2 的 `uploader/chuandeng-uploader-20261217-ai-preview.zip`，由 `/downloads/chuandeng-uploader.zip` 直出；演示页/助手跳转地址已从正式站改为演示站。

## 验证记录

- PASS：TS/前端 `pnpm check`（使用 DSH 自带 node+pnpm 脚本）——16 个测试文件、149 项通过。
- PASS：Python `unittest`——运行 31 项、30 通过、1 项可选 Office 默认 skipped；另以 `CD_TEST_OFFICE=1` 对真实 Word/PPT 样例运行 4 项预览测试全部通过。
- PASS：前端生产构建；Wrangler 演示部署；只读生产 dry-run（不是生产部署）。
- PASS：PyInstaller 最终 exe 能启动；冻结测试包在 `frozen=True` 下真实渲染 PDF/图片为 JPEG。
- PASS：演示域健康检查、学生密码登录、原词接口、受控别名与扩展词 related 接口、未登录 401、硬筛选及注入样式词清洗；R2 包 HEAD 长度/ETag 与本地一致。
- NOT VERIFIED：真实 DeepSeek 成功生成。任务对话中先前 Key 对官方 DeepSeek 返回 401；用户后来在任务文件配置的首选网关未由本会话验证。
- NOT VERIFIED：真实 GitHub PAT 下“上传原文件并自动追加预览资产”的完整线上路径；只做了本地渲染/单元测试/冻结包冒烟与代码核对。
- 注意：演示下载因沙箱出口带宽很慢，完整 HTTP 下载未跑完；R2 对象元数据与本地包一致，不作为功能失败。

## 下一线程必读的未处理事项

`R_and_Q/tasks/资料共享网站-task_1.md` 含用户提供的 API 明文密钥，本结果不复述。该文件任务尚未在本会话处理：

1. 回答能否先在测试站上传完再迁移正式站。
2. 回答压缩包及压缩包含多个 PDF 时的处理。
3. 学院无法确定时允许上传者选一个、多个或全选作为“可能学院”；当前实现仍是单值单选，尚未实现多选。
4. 上传助手默认仓库改为 `xmu-new-materials`；当前仍是 `xmu-materials`，尚未改。
5. 用户说已配置首选 `https://token.xmu.edu.cn/v1`、备选官方 DeepSeek，请检查。当前元数据默认官方 DeepSeek，自定义网关兼容性/浏览器扩展端点尚未验证；不要把密钥写入源码/日志/答复。
6. 用户提出搜索不再生成扩展词，而是把候选标题打包给 AI 判断哪些匹配；先分析是否比原方案更好并澄清用户原文（末尾可能被截断），尚未改实现。当前代码仍是扩展词方案。

## 建议下一步

新线程从 `docs/HANDOFF_2026-12-20.md` 开始，先安全验证任务 5 的首选 API 连通性与兼容性，再处理任务 6 的方案评估/澄清及任务 1～4；保持演示与正式隔离，未经用户明确要求不更新 `chuandeng.xyz`。
