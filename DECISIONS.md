# DECISIONS.md

> 记录 `AGENTS.md` §4 授权的自主决定，以及本项目文档口径的实质性修改。
> 一行一个，格式：`- 2026-XX-XX 选了 X 而不是 Y，因为 Z`。
> 对 §1 的 INV 做实质修改仍必须事先问人（本文件只留档，不代替确认）。

## 2026-11

- 2026-11-26 内容分类收紧为 `lecture_notes` / `textbook_notes` / `exam_notes` / `teacher_slides` 四类，删掉 DDL 里的 `code` / `other`，因为 INV-11 的"只收笔记"是整个合规叙事的支点；原创代码与实验报告以后要收，再单独立类。
- 2026-11-26 仓库名改用 `xmu-materials`、不再拼学号，因为公开 GitHub 仓库名等于把学号贴在网上（INV-12）。
- 2026-11-26 死链巡检改调 `releases/tags/{tag}` API 并比对 `asset.digest`，不再 HEAD `releases/tag/{tag}` HTML 页，因为资产被删时该页面仍返回 200，且同名重传可以换掉内容。
- 2026-11-26 `source_type` 去掉 `DEFAULT 'self_authored'`，因为 INV-5 要求来源由提交者显式选择，默认值会让这一步被静默跳过。
- 2026-11-26 用 D1 trigger `trg_reviews_not_self` 来拦"自审"，而不是只靠应用层校验，因为 INV-10 要求库层兜底，而跨表条件 CHECK 在 SQLite 里写不了。
- 2026-11-26 新增 INV-12（个人信息最小化，已获确认），因为原 11 条没有覆盖学号与 IP，而站点本来就要存这两项。
- 2026-11-26 域名定为 `chuandeng.xyz`，替换原 `chuandeng.dev`（按用户指示）。
- 2026-11-26 增加独立管理后台 `/admin`（总览 / 仲裁 / 条目 / 投诉 / 白名单 / 用户 / 审计），因为管理动作不能长期靠裸调 API，二次确认和审计展示都需要界面；M5 从 5 天调整为 8 天，总计 26 个工作日。
- 2026-11-26 前端用 React 19 + Vite，Worker 路由手写而不引入 Hono，因为接口只有约 40 个，而 `/admin`、`/review` 的 404 语义与静态资源拦截顺序需要完全自己控制。
- 2026-11-26 未登录访问 `/api/materials` 返回 401，只公开总数，因为 AGENTS M6 验收要求「未登录看不到具体条目」。
- 2026-11-26 `suspended` 条目对公众完全隐藏（列表、搜索、详情 404），因为 M5 验收要求投诉后条目立即从列表消失；DESIGN §8.1「所有人可见·暂不可用」由此作废。
- 2026-11-26 角色不足时页面与接口一律 404（而不是 403），避免暴露 `/admin`、`/review` 的存在性。
- 2026-11-26 `/review` 与 `/admin` 一样由 Worker 在静态资源之前拦截并鉴权，非审核员打开返回 404。
- 2026-11-26 `email_codes` 主键改为 `(email, purpose)`，因为同一邮箱的登录验证码与工单查询验证码不能互相覆盖。
- 2026-11-26 新增 `counters` 表生成工单号 `R-2026-0001`，不用 `COUNT(*)` 取号，避免并发下重号。
- 2026-11-26 `submissions` 增补 `needs_arbitration` / `arbitrated_at` / `arbitrated_by` / `verify_warnings` / `verify_mocked` / `verified_at`，因为 M4 要求校验结果落库、§8.2 要求区分「待仲裁」。
- 2026-11-26 驳回后的「修改重提」用 PATCH 改同一条 submission 并删除旧审核票，不新建条目，因为 `sha256` 全局唯一索引会挡住同一文件重提。
- 2026-11-26 提交限流 3 条/天/用户按「创建请求」计数，失败的请求也计入，宁可保守。
- 2026-11-26 撤销教师授权、投诉下架、仲裁等写操作用 D1 `batch()` 与审计日志同事务，因为 INV-9 要求动作可追溯。
- 2026-11-26 只在 `wrangler dev` + localhost + 显式 `DEV_*` 开关下启用验证码回显、GitHub 校验模拟与本地提权接口；`ENVIRONMENT=production` 时 Worker 直接报错拒绝服务。
- 2026-11-26 开发模式下跳过按 IP 的限流（保留按邮箱的），因为 E2E 会从同一个 localhost 大量登录。
- 2026-11-26 Turnstile site key 通过公开的 `/api/config` 下发，secret 只留在 Worker。
- 2026-11-26 提交向导第 3 步用文字步骤代替 DESIGN 里的「3 格截图」，因为还没有截图素材。
- 2026-11-26 举报系统与死链巡检逻辑按 DESIGN §15 推迟：保留 `reports` / `link_checks` 表与 Cron binding，不写逻辑、不建页面。
- 2026-11-26 黑名单只实现提交时检查（`blocklist` 表 + SQL 录入），不做后台管理页，避免在 M5 范围外扩功能。
- 2026-11-26 课程代码按任意字符串处理；归一化后长度小于 2 时回退为 `course`，避免「高数A」变成没有辨识度的 `a`。
- 2026-11-26 时间戳统一用秒（INTEGER）存 D1，前端展示时再乘 1000。
- 2026-11-26 第一个管理员用 `scripts/grant-role.mjs` 直接改 D1 并写审计，因为站内没有自助申请入口。
- 2026-11-26 `.npmrc` 指向 `registry.npmmirror.com`，因为官方源下载 workerd 二进制在本机会断流。
- 2026-11-26 种子导入脚本强制每条数据带 `source_note` 并写 `seed_import` 审计，满足 M7「来源可追溯」。
- 2026-11-26 登录不再要求 Turnstile（用户拍板的方案 A），因为能收到校园邮箱验证码已经同时证明「真人」与「邮箱所有权」；Turnstile 只保留在提交资料与权利投诉，挡刷量与匿名滥用。
- 2026-11-26 游客可见「课程 + 类型 + 数量」聚合摘要（方案 B，`GET /api/public/summary`），仍不返回标题、链接、提交者；`/api/materials` 对未登录依旧是 401。
- 2026-11-26 新增 `users.probation` 表示临时身份，而不是往 `status` 的 CHECK 里加值，因为 SQLite 改 CHECK 要重建表，风险大于收益。
- 2026-11-26 新用户注册后为临时身份：浏览、搜索、权利通道不受限，提交资料必须先在 `/quiz` 全部答对转正；答错可重试，每小时最多 5 次。
- 2026-11-26 答题接口只返回分数、不返回每题对错与正确答案，避免靠反复试错把题库试穿；答题记录仅供 owner 查看。
- 2026-11-26 题库 CRUD 与答题记录只有 owner 可访问：`/api/owner/quiz/*` 与 `/admin/quiz` 对其他人一律 404（页面由 Worker 在静态资源前拦截）。
- 2026-11-26 新增 `users.is_owner` 与一票通过/否决接口（`POST /api/owner/verdict/:id`），owner 可跳过双人盲审直接发布或驳回，动作写 `audit_log`。
- 2026-11-26 owner 的一票权**可以**用于自己提交的条目（用户明确要求：最高权限者要能直接让自己的笔记通过）；INV-10「提交者不能审自己」仍然约束普通审核员与仲裁流程。
- 2026-11-26 owner 可手动「免答放行」（`POST /api/owner/users/:id/probation`），用于答题故障或已确认身份的人，同样写审计。
- 2026-11-26 本地开发接口 `/api/dev/role` 在授予角色时同时清掉 probation，并把 admin 视为 owner，方便 E2E 与演示（生产环境整个路由 404）。
- 2026-11-26 部署用 wrangler OAuth（在 Edge 里点一次 Authorize），后续全部走 CLI/API，不再驱动浏览器，避免触发账号风控。
- 2026-11-26 D1 沿用账号里已存在的 `chuandeng`（而不是文档里的 `chuandeng-db`），避免重复建库；本地库名同步改成 `chuandeng`。
- 2026-11-26 先部署到 `chuandeng.1431979019.workers.dev` 作为 staging，并关闭 Preview URLs；`workers.dev` 在国内 DNS 污染、打不开，正式上线必须绑定自定义域名。
- 2026-11-26 站点所有者账号在 D1 里预置（手机端邮箱 + admin + is_owner），不依赖「先登录再授权」，因为 Resend key 未到位前登录不可用。
- 2026-11-26 `chuandeng.xyz` 已接入 Cloudflare 并 Active，Worker 绑定 `chuandeng.xyz` + `www.chuandeng.xyz`；www 由 Worker 301 到主域（API 用 308 保留方法），`workers_dev` 与 Preview URLs 关闭。
- 2026-11-26 生产环境 `/api/health` 只返回 `{ok}`，不暴露 D1/KV/邮件/GitHub 的配置状态；本地保留完整 checks 便于排查。
- 2026-11-26 邮件未配置时登录接口返回 503 并明确写「RESEND_API_KEY 缺失」，而不是含糊的 502，方便运维定位。
- 2026-11-26 本地开发改用 `scripts/dev.mjs` 生成去掉 `routes` 的 `wrangler.dev.jsonc` 再启动 `wrangler dev`，因为绑定 custom_domain 后 wrangler dev 会把请求 Host 改写成 `chuandeng.xyz`，导致「仅 localhost 开开发模式」的闸门失效；线上部署仍用带 routes 的原配置。
- 2026-11-27 按用户要求以「提升体验」优先做了一轮改版：极简排版、三主题（纸白/护眼/夜间，存 localStorage，`/theme-init.js` 防闪烁）。
- 2026-11-27 用户资料只存 `display_name` 与 `avatar`（头像存 KV 小图 ≤200KB，D1 只存 URL）；预览图同理由 KV 存 ≤600KB，不把图片塞进 D1。
- 2026-11-27 上传改为「只填链接 + 批量」：每行一条，最多 20 条；按 `source_url` 去重，合成 `sha256(link:url)` 以复用原唯一索引；旧的 GitHub Release 四步接口保留但 UI 不再主推。
- 2026-11-27 链接上传的审核方式：审核员打开链接下载核对；`verify_warnings` 标注 `LINK_UPLOAD`，审核页不再显示大小/哈希。
- 2026-11-27 下载/点赞按「用户 + 资料」去重；下载经 `/api/materials/:id/download` 302 跳转（字节不经过 Worker），只在新下载时 `download_count + 1`；提交者自己下载不计数。
- 2026-11-27 榜单公开可读（只给标题、学院、计数，不给下载链接）；总榜与院榜、下载榜与点赞榜都按冗余计数列排序。
- 2026-11-27 学院/系别/预览图均为可选字段；院榜只统计填了学院的条目。
- 2026-11-27 新增独立桌面上传助手（`software/uploader/`，Python 3 + tkinter，仅标准库），与网站完全解耦；使用 GitHub PAT + API 建仓库/Release/流式上传，Token 只存本机。
- 2026-11-27 帮助文档写进 `docs/help/`（三份 md + 截图），站内 `/help` 同步展示精简版。
- 2026-11-27 Turnstile 未配置 `TURNSTILE_SECRET` 时跳过校验（只打警告），配置后自动恢复强制；前端也只在配置了 site key 时要求 token。避免没有 key 时提交/投诉直接 503，用户可先用起来。








- 2026-11-27 v2 改版（用户指示）：资料类型收敛为 **笔记 / 试卷 / 课件** 三类；内部继续复用原枚举值 `lecture_notes` / `exam_notes` / `teacher_slides`，迁移 0004 把旧的 `textbook_notes` 统一改成 `lecture_notes`，避免重建带外键的大表。
- 2026-11-27 v2：上传改为「一个链接一个框」，最多 20 个，可动态增加；**去掉课程代码、学期、来源类型**三个字段。课程名保留且可选，课程代码由课程名派生（有同名课程则复用，否则生成稳定短码）；学期按当前日期自动写；来源固定为 `self_authored`，四条权利承诺仍然必须勾选。
- 2026-11-27 v2：榜单在下载/点赞 × 总榜/院榜基础上，再按 笔记 / 试卷 / 课件 分榜；接口新增 `type` 参数，院榜聚合也按类型过滤。
- 2026-11-27 v2：新增站内「信息」系统，只有站点所有者能发布，广播给所有用户；支持未读计数与已读记录，不做用户之间的私信/评论。
- 2026-11-27 v2：详情页新增「报告失效」，同一用户同一资料只记一次；3 个不同用户报告后自动 `suspended` 并写审计。
- 2026-11-27 v2：新增课程页 `/c/:code`（公开），聚合同一门课的全部资料，并提供「复制全部下载链接」作为期末包；不打包文件、不代理下载。
- 2026-11-27 v2：贡献徽章按已发布上传数与获赞数计算：新灯 / 传灯人 / 掌灯 / 无尽灯；在「我的」与资料详情展示。
- 2026-11-27 v2：增加 PWA（manifest + service worker + 图标）；只缓存壳与静态资源，API 永远走网络；SW 仅生产环境注册。
- 2026-11-27 更新生产 `RESEND_API_KEY` 为新的只发信 key。
- 2026-11-27 **明确偏离 AGENTS.md 的 INV-5 / INV-11**：按用户 v2 指示不再要求「来源类型必填」与「四类 + 教师授权白名单」，改为三类且课件无需白名单。数据库仍保留 source_type 字段（新上传固定 self_authored）与教师白名单表（历史数据/后台仍可查）。这是用户明确拍板的产品取舍，风险由站点所有者承担；如需回到原约束，恢复上传表单字段与 link API 的白名单校验即可。

- 2026-11-27 启用 Turnstile：Site Key 写入 `wrangler.jsonc` 的 `vars.TURNSTILE_SITE_KEY`，Secret 用 `wrangler secret put TURNSTILE_SECRET` 写入；提交与投诉强制校验，登录不校验。Site Key 与 Secret 必须成对存在：只删 Site Key 会导致前端无 token、服务端仍强制而全部 403，撤下时要两个一起删。

- 2026-11-27 v3（用户指示）：上传承诺改为 **3 条**（去掉「我拥有这份资料的著作权…」），前后端同步；旧的 4 条提交会被拒绝。
- 2026-11-27 v3：站点所有者自己的提交也要出现在审核页；`/api/review/queue` 对所有者包含自己的待审条目，`/api/review/:id` 允许所有者打开自己的条目并以「一票权」处理，普通审核员仍看不到/审不了自己的提交。
- 2026-11-27 v3：详情页点赞改为**乐观更新**（点击立即变化，失败回滚），不再等接口返回；「来源」改为真实的 GitHub Release / 源链接，不再显示「本人原创」这类来源类型。
- 2026-11-27 v3：上传助手 UI 简化为三步，突出「选择文件 / 复制下载链接 / 连接状态」，SHA-256 只在后台计算与 history.json 保留；新增右上角「使用说明」直接打开 README；窗口调整为 960×660。
- 2026-11-27 v3：没有任何课程名的资料统一归入 `general`（显示「未分类」），补迁移 0005 与提交时 ensureCourse，避免课程页 404。
- 2026-11-27 v3：Turnstile token 一次性，提交失败或重试时重建 widget，避免复用失效 token；脚本加载失败后允许下次重试。
- 2026-11-27 v3：移动端顶栏改为「品牌/用户」一行、导航横向滚动一行；修复 390px 宽下导航文字竖排。
- 2026-11-27 v3：邮件增加 `Reply-To`、`Auto-Submitted`、`X-Auto-Response-Suppress`、`X-Entity-Ref-ID`，并在登录页提示检查垃圾箱；DNS 侧建议见 OPERATIONS 3.10（DMARC rua、独立发信子域、预热、学校白名单）。
- 2026-11-27 v3：审核检查项文案从「确实是笔记」改为「类型选择正确：笔记 / 试卷 / 课件」；审核/后台的链接类条目显示「链接上传」而不是 0 B。
