# 运维手册 · 传灯

> 给接手这个项目的人。读完应该能在本地跑起来、能部署、出事了知道先做什么。
> 阅读顺序建议：本文 → `AGENTS.md` §1（12 条约束）→ `DESIGN.md` §14（运维）。
>
> **2026-12-20 task_2 状态：** 榜单已从前端与后端整体下线（`/rank`、`/api/rankings`、相关类型/样式/测试不再存在）。下文涉及榜单的条目是历史运维记录，不再代表当前接口；下载/点赞计数与审计表仍保留。网页 AI 搜索已由“生成扩展词”替换为“候选检索 + AI 白名单筛选”，最新状态见 `AI_ASSIST_DESIGN.md` v0.5。

---

## 1. 本地跑起来

```bash
pnpm install
pnpm build            # 构建前端到 web/dist
pnpm db:migrate       # 本地 D1 建表
pnpm db:seed          # 导入演示数据（fixtures/dev-seed.json）
pnpm dev              # = build + wrangler dev，http://127.0.0.1:8787
```

`.dev.vars`（从 `.dev.vars.example` 复制）里默认开启：

- `DEV_AUTH_BYPASS=1`：验证码直接返回给前端并打在控制台，跳过 Turnstile
- `DEV_GITHUB_MOCK=1`：校验不访问 `api.github.com`，用合成结果走通流程

演示账号（种子数据，任意一个都能登录）：

| 邮箱 | 角色 | 身份 |
|---|---|---|
| `dev.admin@stu.xmu.edu.cn` | 管理员 | **站点所有者**（可一票通过/否决、管题库） |
| `dev.reviewer1@stu.xmu.edu.cn` | 审核员 | 正式 |
| `dev.reviewer2@stu.xmu.edu.cn` | 审核员 | 正式 |
| `dev.student@stu.xmu.edu.cn` | 学生 | 正式 |

登录方式：打开 `/login` 填邮箱 → 页面直接显示验证码（开发模式）。
登录不要求 Turnstile；Turnstile 只在提交资料与权利投诉时出现。

新注册用户是**临时身份**：能浏览搜索，但要先在 `/quiz` 答对全部题目才能提交资料。
种子账号已预设为正式身份；想体验临时身份，用任意新邮箱（如 `dev.new@stu.xmu.edu.cn`）登录一次即可。

### 验证命令

```bash
pnpm typecheck   # worker + web 两套 TS
pnpm test        # 56 个单元/组件测试（命名、校验、判卷、哈希、页面渲染）
pnpm e2e         # 236 项端到端检查（需先 pnpm dev 起着）
```

`pnpm e2e` 每次用全新的 `+<runid>` 邮箱登录，不依赖种子账号，也不会撞验证码限流。
它会往本地库里写测试数据；跑完想恢复干净演示数据，删掉 `.wrangler/state/v3/d1` 后重新
`pnpm db:migrate && pnpm db:seed`。

### 前端独立开发

```bash
dev-api.cmd        # 双击：起 API（8787，内部用 scripts/dev.mjs）
dev-web.cmd        # 双击：起 Vite（5173，改 web/src 自动刷新，/api 代理到 8787）
deploy.cmd         # 双击：构建并部署到 chuandeng.xyz（会先确认）
```

> `pnpm dev` / `pnpm worker:dev` 会先生成去掉 `routes` 的 `wrangler.dev.jsonc` 再启动。
> 原因：绑定 `custom_domain` 后，`wrangler dev` 会把请求 URL 改写成 `chuandeng.xyz`，
> 「只有 localhost 才开开发模式」的判断会失效（验证码回显、跳过 Turnstile 都用不了）。
> 生成的配置文件已 gitignore，线上 `wrangler deploy` 仍用带 routes 的 `wrangler.jsonc`。

---

## 2. 部署（拿到凭据后照这个顺序做）

### 2.0 当前部署状态（2026-11-26）

| 项 | 状态 |
|---|---|
| Cloudflare 账号 | 已登录（OAuth），Account ID `6a0dab5f9f62f7641535809a71855e1c` |
| 域名 | `chuandeng.xyz` 已注册并在 Cloudflare **Active**（NS：`kip` / `nelci`） |
| 线上地址 | **https://chuandeng.xyz**（www 301 到主域）；校园网实测可通 |
| D1 | `chuandeng`，ID `5108bbb9-de0c-4879-b368-9c1c288aa226`，0001/0002 已迁移 |
| KV | `chuandeng-kv`，ID `f97cb0985cdf4d4a9d90b3bc6275bf34` |
| Worker | 已部署，绑定 `chuandeng.xyz` + `www.chuandeng.xyz`；`workers.dev` 与 Preview URLs 均已关闭 |
| 站点所有者 | 你的校园邮箱已预置为 `admin` + `is_owner=1` + `probation=0` |
| SESSION_SECRET | 已设置（随机 32 字节） |
| 缺失 secrets | `GITHUB_PAT`（仅旧四步流程，可选） |

> 当前已配置：`RESEND_API_KEY`、`SESSION_SECRET`、`TURNSTILE_SECRET`；Turnstile Site Key 在 `wrangler.jsonc` 的 `vars.TURNSTILE_SITE_KEY`。
> 提交/投诉已强制人机校验；登录不校验。
> **注意**：Turnstile 的 Site Key 与 Secret 必须成对存在。只删 Site Key 而保留 Secret，服务端仍会强制校验但前端没有 token，提交会全部 403；要回到“跳过”状态必须同时移除 `TURNSTILE_SECRET`（`wrangler secret delete TURNSTILE_SECRET`）并删掉 `TURNSTILE_SITE_KEY`。
> `GITHUB_PAT` 只影响旧的 GitHub Release 四步校验接口，当前前端用链接上传，不需要它。

### 2.1 建资源（已完成，留作重新初始化时参考）

```bash
pnpm exec wrangler login
pnpm exec wrangler d1 create chuandeng        # 已创建：5108bbb9-de0c-4879-b368-9c1c288aa226
pnpm exec wrangler kv namespace create chuandeng-kv   # 已创建：f97cb0985cdf4d4a9d90b3bc6275bf34
pnpm exec wrangler d1 migrations apply chuandeng --remote
```

### 2.2 改 `wrangler.jsonc`

- `vars.APP_ORIGIN` → `https://chuandeng.xyz`
- `vars.ENVIRONMENT` → `production`（`DEV_*` 开着会被直接拒绝启动）
- 取消 `routes` 注释，绑定自定义域名
- 填真实的 `database_id` / KV `id`

### 2.3 注入 secrets

```bash
pnpm exec wrangler secret put GITHUB_PAT        # 只读 fine-grained PAT，仅 public repo contents
pnpm exec wrangler secret put RESEND_API_KEY
pnpm exec wrangler secret put SESSION_SECRET    # openssl rand -hex 32
pnpm exec wrangler secret put TURNSTILE_SECRET
```

`TURNSTILE_SITE_KEY` 是公开值，加到 `wrangler.jsonc` 的 `vars` 里即可。

### 2.4 部署与首个管理员

```bash
pnpm deploy
# 生产上第一个管理员：可以先用下面这条把账号写进 D1（无需先登录）
node scripts/grant-role.mjs --email you@stu.xmu.edu.cn --role admin --owner --remote
node scripts/grant-role.mjs --email ta@stu.xmu.edu.cn  --role reviewer --remote
```

当前账号的 owner 已通过 `wrangler d1 execute --remote` 预置，不需要再跑一次；
以后新增管理员/审核员，等对方登录过一次（或用 SQL 先建行）后再跑脚本。

`--owner` 会把 `users.is_owner` 设为 1，授予**一票通过/否决**与**题库管理**权限；
只有你能用，其他人即使也是 admin 也打不开 `/admin/quiz`。`/admin` 只对 `role=admin` 返回 200，其他人一律 404。

### 2.5 上线前必须实测的两件事（AGENTS §5、§8）

1. **Resend → Coremail 送达率**：用真实 `@stu.xmu.edu.cn` 收一次验证码。进垃圾箱/收不到 → 停下来换方案（阿里云邮件推送 / 腾讯云 SES），不要硬上。
2. **Turnstile 在大陆校园网能否加载**：手机流量 + 校园网各试一次。加载不了 → 停下来讨论替代方案。

这两项不过，整条认证链路就不能上线。

---

## 3. 日常运维

### 3.1 内容治理

- 投诉工单：`/admin/rights`。投诉提交时条目已自动 `suspended`（INV-6），管理员只做核实与终局处置。
- 成立 → `removed`，提交者记一次；第 2 次暂停提交 90 天，第 3 次永久封禁（`submitter_standing`）。
- 撤销教师授权：`/admin/whitelist`，只会下架该「课程 + 教师」的课件，同课程其他老师不受影响。
- 所有写操作都进 `audit_log`，`/admin/audit` 可查；这是出事时的自证材料（INV-9）。

### 3.2 临时身份与答题转正

- 新用户：`probation = 1`。能浏览/搜索/看详情，**不能提交资料**（提交向导会引导去答题）。
- 题库：`/admin/quiz`（只有 owner 能打开）。新增题目：题干 + 2–6 个选项 + 勾选正确答案，可设排序与启停。
- 判卷规则：**全部答对才转正**；答错可重试，每小时最多 5 次；只返回分数，不返回每题对错。
- 记录：每次作答写 `quiz_attempts`，`/admin/quiz` 底部可看谁在什么时候答了多少分。
- 手动放行：`/admin/users` 里，owner 可以给临时用户点「免答放行」（写 `owner_set_probation` 审计）。
- 题目建议覆盖：收什么/不收什么、来源类型、教师课件授权、权利投诉流程。文案直接抄 `/guide`。

### 3.3 站点所有者的一票权

- 只有 `users.is_owner = 1` 的账号能看到「一票通过 / 一票否决」按钮：条目管理、仲裁详情、审核详情三处。
- 效果：跳过双人盲审，立即 `published` 或 `rejected`；写 `owner_veto_publish` / `owner_veto_reject` 审计。
- 限制：`removed` 是终态不可翻转；**不能对自己的条目使用一票权**（INV-10）。
- 需要临时撤销某人权限时，用 `scripts/grant-role.mjs` 改回 `--role student`，并手工把 `is_owner` 置 0。

### 3.4 种子数据

```bash
node scripts/seed.mjs --local  --file fixtures/dev-seed.json
node scripts/seed.mjs --remote --file seed/prod-seed.json
node scripts/seed.mjs --local  --file fixtures/dev-seed.json --dry-run   # 只生成 SQL
```

- 只做录入，**不做抓取**（INV-3）。
- 每条 `submissions` 必须带 `source_note`，否则脚本拒绝执行。
- 每条导入都会写一条 `audit_log`（`action = seed_import`）。
- 可选的 `quiz_questions` 数组可以顺带导入题目（本地演示数据里有两道【演示题】，正式题目请用 `/admin/quiz` 维护）。

### 3.5 备份

```bash
pnpm exec wrangler d1 export chuandeng --remote --output backup-$(date +%F).sql
```

保留 30 天。**不备份资料文件**——本来就不在我们这（INV-1/2）。

### 3.6 死链巡检

当前状态：`wrangler.jsonc` 里保留了每日 03:00 的 Cron binding，`src/index.ts` 的 `scheduled`
只打日志。按 DESIGN §15，前 3 个月条目少，人工看。

将来实现时必须：

- 调 `https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}`，**不要** HEAD release 的 HTML 页
- 比对 `asset.digest` 与库内 `sha256`（同名重传会换内容）
- 区分 404（真死）与 429/5xx（限流，不计连续失败）
- 连续 3 次失败 → `suspended`，并通知提交者

### 3.7 收到律师函 / 催告函时

严格按 `DESIGN.md` §14.4 执行：当天先下架、当天书面回复（只写已下架/本站性质/愿配合，不争辩）、
当天通知提交者、保留证据、主动告知辅导员、不在任何群聊讨论。

### 3.8 新版功能（2026-11-27 改版）

- **链接批量上传**：`/submit` 只收链接，每行一条，最多 20 条；同一链接自动去重。审核员打开链接下载核对，审核页不再显示哈希/大小。
- **下载与点赞**：登录用户点「下载」会走 `/api/materials/:id/download`（302 跳到源链接），同一用户同一资料只计一次下载量；每次成功下载都消耗每日/每月额度。点赞每人一次，可取消。
- **榜单**：`/rank` 公开可读，下载榜 / 点赞榜 × 总榜 / 院榜；院榜按资料的 `college` 过滤。
- **个人资料**：`/me` 改昵称、换头像（≤800KB，存 KV）；预览图同理 ≤600KB。
- **主题**：右上角切换 纸白 / 护眼 / 夜间，存 localStorage。
- **桌面上传助手**：`software/uploader/`（Python 3 + tkinter，仅标准库）；用法见 `docs/help/3-上传助手.md`。
- **帮助文档**：`docs/help/` 三份 md + 截图；站内 `/help` 是精简版。

数据库迁移 `0003_profiles_links_rankings.sql` 新增：`users.display_name/avatar`、`submissions.content_kind/source_url/college/department/preview_url/download_count/like_count/batch_id`、`material_downloads`、`material_likes`。
迁移 `0004_types_messages_broken.sql`：类型收敛（textbook→lecture）、`messages`、`message_reads`、`broken_reports`。

### 3.9 v2 功能（2026-11-27）

- 上传：链接粘在一个方框里、一行一个（最多 100 个），同一行多个链接会提示「链接格式有误」；类型有 笔记/试卷/课件/合集/教材/其他。
- 榜：类型 × 下载/点赞 × 总榜/院榜。
- 课程页 `/c/:code`：聚合与「复制全部下载链接」。
- 站内信息：管理员后台「站内信息」发广播；用户导航「信息」看未读。仅所有者可发。
- 失效反馈：3 人报告自动 suspend。
- 徽章与 PWA。
- `RESEND_API_KEY` 已轮换为新 key。

---

## 4. 代码地图

```
src/
  index.ts          路由入口、页面鉴权（/admin、/review、/admin/quiz）、安全响应头、Cron 占位
  api/              auth / materials / submissions / links / profile / engagement / rankings / messages / broken / user-stats / quota / submission-edit / suggestions / review / admin / rights / quiz / public / owner / dev(仅本地)
  auth/             邮箱验证码、会话(KV)、Turnstile、权限守卫
  db/               D1 查询与事务（batch）
  github/           只读客户端 + KV 缓存 + 单飞 + 8 项校验
  lib/              http、路由、限流、时间、crypto、dev 闸门
  quiz.ts           判卷纯函数（全部答对才通过）
shared/             前后端共享：类型、分类定义、命名规范
web/                React + Vite 前端（产物由 Workers Static Assets 托管）
migrations/         D1 SQL（0001 初始化、0002 临时身份/owner/题库、0003 资料/链接/榜单、0004 类型/信息/失效、0006 下载额度、0007 定向消息、0008 测试账号/建议、0009 测试账号哈希、0010 首页公告、0011 合集类型、0012 用户名回填、0013 链接形式、0014 教材类型、0015 其他类型）
scripts/            seed / grant-role / e2e / dev（本地启动器）
tests/              单元测试 + 页面冒烟测试
```

关键实现点：

- **命名规范**（`shared/naming.ts`）：前后端同一份逻辑，tag/资产名都是 ASCII 小写连字符。
- **校验**（`src/github/validate.ts`）：8 项检查，错误码与 DESIGN §6.3 一致；`digest` 缺失时降级为警告。
- **双人盲审**（`src/api/review.ts`）：`settleAfterReview` 用单条 UPDATE 结算，避免并发漏发布；
  自审由应用层 + `trg_reviews_not_self` 触发器双重拦截。
- **投诉即下架**（`src/db/rights.ts`）：工单写入、条目挂起、审计日志在同一个 `batch` 事务里。
- **开发闸门**（`src/lib/dev.ts`）：`ENVIRONMENT=production` 时任何 `DEV_*` 都直接让 Worker 报错。

---

## 5. 已知边界

- 站内不存文件、不预览、不代理下载（INV-1/2）。所以没有全文检索。
- 未登录只能看到「课程 + 类型 + 数量」的聚合摘要，看不到条目（`/api/materials` 返回 401）。
- 新用户是临时身份，答对全部题目才转正；题库与答题记录只有 owner 可访问。
- owner 的一票权是双人盲审的显式例外，且不能用于自己的条目（INV-10）。
- 举报系统、认领、评分、评论、死链巡检逻辑按 DESIGN §15 推迟；`reports` / `link_checks` 表已建好。
- 黑名单只做了提交时检查（`blocklist` 表），还没做管理界面；需要时用 SQL 录入。
- KV 限流不是原子计数，高并发下可能少记一两次；硬约束在 D1 唯一索引与状态机。

### 3.10 邮件进垃圾箱（Coremail / QQ / Gmail）

当前 DNS 认证是齐的：`resend._domainkey.chuandeng.xyz` 有 DKIM，`send.chuandeng.xyz` 有 Resend 的 SPF（`~all`），`_dmarc.chuandeng.xyz` 有 `v=DMARC1;p=none;`。所以问题通常不是“没配 SPF/DKIM”，而是新域名信誉、Coremail 的过滤策略、Resend 共享 IP。

代码侧已经做了：
- 同时发 `text` 和简单 `html`，无外链、无图片、无短链；
- 不设置 `Reply-To`（2026-11-28 起）：默认回复进 `no-reply@`，避免把任何个人邮箱写进邮件头；
- `Auto-Submitted: auto-generated`、`X-Auto-Response-Suppress: All`、`X-Entity-Ref-ID`；
- 登录页提示“先看垃圾箱、把 no-reply@chuandeng.xyz 加入白名单”。

建议按顺序做：
1. **让用户标记非垃圾**：前 20–50 封最重要，让收件人点「不是垃圾邮件」并把发件人加入联系人，能明显改善 Coremail/Gmail 的域信誉。
2. **补 DMARC 报告**（用中性别名，不要用个人邮箱）：
   把 `_dmarc` TXT 改成
   `v=DMARC1; p=none; rua=mailto:contact@chuandeng.xyz; fo=1; adkim=r; aspf=r`
   观察 2–4 周；确认没有误杀后改 `p=quarantine; pct=25`，再逐步到 100。没有 `contact@` 别名时先不加 `rua`。
3. **用独立发信子域**（推荐）：在 Resend 添加 `mail.chuandeng.xyz`，按它给的记录加 DNS；把 `RESEND_FROM` 改成 `传灯 <no-reply@mail.chuandeng.xyz>` 并重新部署；再给 `_dmarc.mail.chuandeng.xyz` 加同样的 DMARC。这样发信信誉与主域隔离，主域不会被邮件问题拖累。
4. **控制发送节奏**：新域名不要短时间群发；Resend 共享 IP 的信誉不可控，量大后再考虑专用 IP（付费）。
5. **找学校邮件管理员**：如果 Coremail 仍拦截，可请网络中心把 `chuandeng.xyz` 与 Resend 的发送 IP 加入白名单；这是最直接的办法。
6. **换服务商**：如果长期大量被拦，可评估国内送达更好的服务（阿里云邮件推送、腾讯云 SES、SendCloud），但通常需要实名/备案，学生项目不一定满足。

验证方法：
- 用 <https://www.mail-tester.com/> 发一封，目标 9/10 以上；
- 在 Gmail 里「显示原始邮件」确认 SPF/DKIM/DMARC 都是 pass；
- Resend 控制台看 delivered / bounced / complained；
- 分别测 Coremail、QQ 邮箱、163、Gmail，不要只测一个。

> 注意：登录验证码是事务邮件，不要加 `List-Unsubscribe` 或“营销”字样；也不要把验证码放到图片里。

### 3.11 上传助手打包（Windows exe）

```
python -m pip install pyinstaller
python -m PyInstaller --noconfirm --clean --onefile --windowed ^
  --name "传灯上传助手" ^
  --icon ".tmp\chuandeng.ico" ^
  --add-data "software\README.md;." ^
  --distpath "software\release" ^
  --workpath ".tmp\pyinstaller\build" ^
  --specpath ".tmp\pyinstaller" ^
  "software\uploader\chuandeng_uploader.py"
```

- 产物：`software/release/传灯上传助手.exe`（约 13MB，未签名，首次运行 SmartScreen 会提示）。
- 把 `software/README.md` 复制成 `software/release/使用说明.md`，与 exe 一起打 zip 发给用户。
- `software/release/` 已在 `.gitignore` 中，不提交构建产物。
- 程序会把 README 一并打包作为兜底；exe 同目录有 `使用说明.md` 时优先打开外部文件。

### 3.12 下载额度

- **默认停用**：不限制下载次数；站点所有者在「后台 → 下载额度」一键启用。停用期间不写 `download_events`。
- 启用后基础：每人每日 16 次、每月 150 次（北京时间 0 点 / 每月 1 日重置）。
- 上传奖励：每有一份 **已发布** 资料，每日 +2（最多 +20），每月 +5（最多 +50）。
- 管理员可在「用户与角色」里给单个用户设置手动额度；留空恢复自动值。
- 启用后每次成功下载都写 `download_events` 并消耗一次额度（同一资料重复下载也消耗，但 `download_count` 只计一次）；额度不足返回 429 `DOWNLOAD_LIMIT`。
- 快捷接口：`GET /api/me/quota`；下载 JSON 模式 `GET /api/materials/:id/download?format=json`；后台设置 `POST /api/admin/users/:id/quota`。
- 迁移：`0006_download_quota.sql`（`users.quota_daily_limit/quota_monthly_limit`、`download_events`）。
- 启用时前端详情页显示今日/本月剩余；后台用户列表显示每个用户的使用量与自动/手动额度。
- 开关接口：`GET /api/download-quota`、`POST /api/owner/download-quota`（`{enabled:true|false}`）。

### 3.13 审核 / 后台修改条目信息

- 审核详情页新增「修改条目信息」：标题、类型、课程、学院、系别、标签、简介、预览图。
- 后台「条目管理」每行新增「编辑信息」，管理员可修改任意状态条目的同样字段。
- 待审条目被修改时会清空已有审核票、退出仲裁并回到待审队列（管理员/审核员一致）。
- 修改会写 `edit_metadata` 审计；如果修改人不是上传者，会给上传者发一条定向站内信息（`messages.recipient_id`）。
- 迁移 `0007_message_recipient.sql`：`messages.recipient_id`（NULL=全站广播）。

### 3.14 意见建议与测试账号

- 右下角「提建议」对所有页面可见；登录用户可提交建议（每用户 3 条/小时），未登录展示站长 QQ 2697911980。
- 后台「意见建议」可查看、按未读/已读筛选、标记已读；写审计。
- 四个内部测试账号由迁移预置，只存 salted SHA-256 哈希；使用 `POST /api/auth/password` 直接登录，不经过邮箱验证码。
- 密码登录入口现在放在普通登录页（`/login` 顶部「验证码登录 / 密码登录」切换）；测试账号的密码和角色仍在交付说明中单独给出，不写进仓库。
- 后台「教师授权」板块已移除；教师授权接口与白名单数据保留，继续用于 `teacher_slides` 的 INV-11 校验。

### 3.15 首页公告与上传助手下载

- 首页「公告」读取 `GET /api/announcement`，无需登录；内容存 `site_settings.home_announcement`（JSON）。
- 所有者在「后台 → 首页公告」直接编辑标题/正文，保存写 `announcement_updated` 审计；清空写 `announcement_cleared`。
- 上传页链接区增加 GitHub Release 建议文案，并提供 `/downloads/chuandeng-uploader.zip` 静态下载；文件来自 `software/release/传灯上传助手.zip`，不塞进 D1。

### 3.16 上传助手下载链接

- 默认下载地址：`/downloads/chuandeng-uploader.zip`（`web/public/downloads/` 静态资源）。
- 所有者在「后台 → 上传助手」可改为任意 `https://` 外链或以 `/` 开头的站内路径；可一键恢复默认。
- 公开接口 `GET /api/uploader` 返回 `{url, default_url, custom, updated_at}`；上传页读取它渲染下载按钮。
- 修改/恢复写审计（`uploader_link_updated` / `uploader_link_reset`）。

### 3.17 学号脱敏

- `publicUser` 的 `edu_email` 统一返回 `***@域名`；前端不再用邮箱前缀当默认昵称。
- 后台用户列表、答疑记录、意见建议、审计 payload 中的邮箱也统一脱敏。
- 建议表单的联系方式 placeholder 不再显示用户邮箱。
- 学号仍只存在服务端 `users.student_id` 与邮箱字段，不进入任何公开字段。

### 3.18 每日链接提交额度

- 默认每用户每天最多提交 **100 条链接**；全局设置存在 `site_settings.daily_link_limit`。
- 单批链接上限从 20 提到 **100**；每日总量仍由额度控制。
- 后台「提交额度」可改每日上限（1–1000），或恢复默认 100；写审计。
- 公开 `GET /api/link-limit`；登录用户 `GET /api/me/link-quota` 返回 limit/used/remaining。
- 提交时按 `submissions.content_kind='link'` + 北京时间当天计数；额度不足返回 429 `LINK_LIMIT`。
- 旧的“每天 5 批链接”KV 限制已移除，改由每日条数限制控制。

### 3.19 合集类型

- `MATERIAL_TYPES` 新增 `collection`（合集），用于同一课程/专题的多份资料打包。
- `0011_collection_type.sql` 重建 `submissions` 表以扩展 CHECK，保留索引、数据与审核 trigger。
- 上传、搜索、榜单、课程页、审核、后台编辑等使用 `MATERIAL_TYPES` 的页面自动出现「合集」。

### 3.20 密码登录与设置密码

- 登录页顶部两种方式：验证码登录（默认）/ 密码登录；密码登录要求邮箱 + 密码。
- 首次登录必须用邮箱验证码：新账号没有 `password_hash`，密码登录必然失败；密码只能在登录后设置。
- 「我的」页新增「登录密码」区块：未设置时是「设置密码」；已设置时是「修改密码」，需要当前密码。
- 用验证码登录的会话（`SessionData.method='code'`）可直接重设密码，作为忘记密码的兜底；用密码登录的会话必须提供当前密码。
- 密码以 PBKDF2-SHA256（100000 次、16 字节随机盐）存储，长度 8–72 位；预置测试账号的 salted SHA-256 格式继续兼容。
- `GET /api/me` 返回 `has_password`；设置/修改写审计 `password_set` / `password_changed`，不记录密码本身。
- 登录页常驻小字给出学生邮箱入口 `https://mail.stu.xmu.edu.cn/`。
- 限流：设置密码每用户 10 次/10 分钟；密码登录失败 5 次锁 30 分钟（沿用旧逻辑）。

### 3.21 验证码帮助弹窗、多行链接与上传记录批量复制

- 登录页「没收到验证码？」打开帮助弹窗：说明延迟/垃圾邮件，展示两张邮箱截图（垃圾邮件入口、白名单设置），图片在 `web/public/help/mail-spam-folder.png`、`mail-whitelist.png`。
- 弹窗组件统一在 `web/src/ui.tsx`（`Modal`），支持 Esc 与右上角关闭。
- 上传页：一个多行方框，一行一个链接，最多 100 个；同一行多个链接/非 http(s)/含空格按行提示「链接格式有误」，前端解析见 `web/src/lib/link-input.ts`。（2026-11-28 已改为逐链接方框 + 批量上传，见 3.24）
- 上传助手：上传记录列「传灯提交」改为「标记」（已标记 / 未标记，默认未标记），数据字段仍是 `submitted_to_site`。
- 上传助手：新增「批量复制」按钮，打开记录窗口后可复制全部 / 选中 / 未标记链接，粘贴出来一行一个。
- 站内下载包 `web/public/downloads/chuandeng-uploader.zip` 已重新打包（含新版 exe 与使用说明）；`software/release/` 为本地构建产物，不入库。

### 3.22 验证码提示时机、头像上限与下载框文案

- 「没收到验证码？」按钮只在验证码发送成功后出现；发送前不显示。
- 头像上限 800KB（`src/api/profile.ts` 的 `AVATAR_MAX_BYTES` 与「我的」页读取限制一致）。
- 资料详情页下载框去掉额度说明与「来源：域名」；来源仍在详情信息区的「来源」一行展示。

### 3.23 隐私加固、答题提示与题库修正（2026-11-28）

- 邮件移除 `Reply-To`：`wrangler.jsonc` 不再有 `MAIL_REPLY_TO`，`src/auth/email.ts` 也不再带硬编码个人邮箱；权利回执与下架通知改为引导到站内 `/rights` 与「提建议」。
- 审核详情接口与页面不再返回/显示提交者 IP；IP 仍保留在 D1，后台条目详情（admin-only）可查。
- `.tmp/` 里的生产库导出、带个人浏览器标签页的整屏截图、下载的题库文件已删除；`.tmp/`、`.dev.vars` 仍被 gitignore，但不要把整个工作区打包分享。
- 仓库当前没有 git remote；**如果以后公开源码，先重写 git 历史**：`wrangler.jsonc` 与 `docs/OPERATIONS.md` 的历史版本里出现过学号邮箱与 QQ（当前工作区已清理）。
- 账号安全：Cloudflare、Resend、GitHub 都开 2FA；D1 导出不要放在项目目录。
- 题库第二题「下面说法错误的是：」原来的 `correct_index` 配错（指向了正确说法），已改为「网站可以收集正在被售卖的资料…」这一项；同时把排序从 0/0 改为 0/1。
- 管理端删除选项时会同步修正“正确答案”下标（`web/src/lib/quiz-form.ts`）；答题未通过时页面会显示得分与「回去对照提交须知」的提示。
- 密码 PBKDF2 迭代从 210000 降到 100000：线上 Worker 在 150000 次以上会校验失败（2026-11-28 用真实账号复现），100000 次实测可登录。
### 3.24 上传页逐链接方框与批量上传（2026-11-28）

- 默认「一个链接一个方框」，每个链接后面紧跟自己的标题输入框，标题必填。
- 「批量上传」弹窗：一行一个链接，确定后为每行生成一个链接框；标题再逐个填写。
- 同一批的课程、类型、学院、系别、简介、预览图共用；提交时每个链接带独立 `title`。
- 空状态「灯」改为 SVG（`LampMark`）居中，修复字符基线偏移。
- 免责声明里的「本站不做什么」表格加 `table-wrap`，移动端不再横向撑破页面。

### 3.25 上传助手「本次上传内容 / 历史上传记录」（2026-11-28）

- 底部板块改为「本次上传内容」：只显示最近一次上传生成的记录；开始新上传时清空。
- 大按钮「复制下载链接」一次复制本次全部链接（一行一个）；「复制链接」仍复制选中单条。
- 「批量复制」改名「历史上传记录」，打开本机全部历史；只保留复制全部 / 复制选中。
- 移除「标记」：列、按钮与 `submitted_to_site` 字段全部删除；载入旧 history.json 时清理该字段。
- 上传成功的记录同时写入 history.json 和本次上传列表；删除时两边一起删。

### 3.26 学院筛选、移除学期展示与已发布条目动作（2026-11-28）

- `/api/materials` 支持 `college` 参数；找资料页增加学院下拉，选项与上传页共用。
- 公开资料/榜单响应移除 `term` 字段，页面不再显示「上传学期」；DB `term` 仅用于命名。
- 无课程资料（`general`）不再显示「未分类」，课程标签与课程链接直接省略。
- 后台条目管理中，已发布条目不再显示「一票通过 / 一票否决」，只保留编辑信息与改状态。

### 3.27 榜单院榜与搜索排序（2026-11-28）

- 修复院榜学院为空：`/api/rankings` 的 `colleges` 聚合与条目查询统一使用 `materialTypeToDb(type)`，合集类型（DB `textbook_notes`）也能列出学院。
- 院榜学院下拉补「全部学院」。
- 找资料搜索框改为「资料名/学院」，`q` 新增 `college LIKE`。
- 排序新增 `downloads` / `likes`，分别按下载量、点赞量倒序。

### 3.28 站内下载文件（Cloudflare R2）

- `/downloads/dev-sidecar.zip` 由 Worker 从 R2 流式返回，不放入 Workers 静态资源（132MB 超过静态文件限制）。
- Bucket：`chuandeng-downloads`；Binding：`DOWNLOADS`（见 `wrangler.jsonc` / `wrangler.dev.jsonc`）。
- Object key：`dev-sidecar/dev-sidecar-2.3.5-x64.zip`；源文件为 dev-sidecar v2.3.5 x64 GitHub Release。
- 官方 SHA-256：`8b1262e16bcda65a59ca0c91cbdb76e557bef964382d09931d7260b0d5f06e8d`；大小 `132861859` bytes。
- 路由支持 `HEAD` 与 `Range`（206），带 `Content-Disposition: attachment; filename="dev-sidecar.zip"`，缓存 1 天。
- 替换版本：先核对 SHA-256，再执行：

```powershell
wrangler r2 object put "chuandeng-downloads/dev-sidecar/dev-sidecar-2.3.5-x64.zip" `
  --file ".\DevSidecar-2.3.5-x64.zip" `
  --content-type "application/zip" `
  --remote
```

若文件名或版本变化，同步修改 `src/downloads.ts` 的 `DEV_SIDECAR_KEY` / `DEV_SIDECAR_NAME` 后重新部署。不要把该 zip 放进 `web/public/`。

### 3.29 后台批量一票通过

- 后台新增「批量通过」栏目（仅站点所有者可见）：`/admin/bulk-approve`。
- 列出最近 100 条 `pending` 资料，支持全选/逐条勾选，一键调用 `POST /api/owner/bulk-verdict`。
- 只处理仍为 `pending` 的条目；每通过一条写一条 `owner_veto_publish` 审计，payload 标记 `via='bulk_one_vote'`。
- 一次最多 100 条；已发布、已挂起、已驳回的条目不会被批量接口改动。
