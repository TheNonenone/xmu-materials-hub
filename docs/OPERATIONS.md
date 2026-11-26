# 运维手册 · 传灯

> 给接手这个项目的人。读完应该能在本地跑起来、能部署、出事了知道先做什么。
> 阅读顺序建议：本文 → `AGENTS.md` §1（12 条约束）→ `DESIGN.md` §14（运维）。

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

| 邮箱 | 角色 |
|---|---|
| `dev.admin@stu.xmu.edu.cn` | 管理员 |
| `dev.reviewer1@stu.xmu.edu.cn` | 审核员 |
| `dev.reviewer2@stu.xmu.edu.cn` | 审核员 |
| `dev.student@stu.xmu.edu.cn` | 学生 |

登录方式：打开 `/login` 填邮箱 → 页面直接显示验证码（开发模式）。

### 验证命令

```bash
pnpm typecheck   # worker + web 两套 TS
pnpm test        # 47 个单元/组件测试（命名、校验、哈希、页面渲染）
pnpm e2e         # 81 项端到端检查（需先 pnpm dev 起着）
```

`pnpm e2e` 每次用全新的 `+<runid>` 邮箱登录，不依赖种子账号，也不会撞验证码限流。
它会往本地库里写测试数据；跑完想恢复干净演示数据，删掉 `.wrangler/state/v3/d1` 后重新
`pnpm db:migrate && pnpm db:seed`。

### 前端独立开发

```bash
pnpm worker:dev    # API 在 8787
pnpm web:dev       # Vite 在 5173，/api 代理到 8787
```

---

## 2. 部署（拿到凭据后照这个顺序做）

> 当前只验证了本地。以下步骤需要：Cloudflare 账号、已注册的 `chuandeng.xyz`、
> 只读 `GITHUB_PAT`、Resend key、Turnstile secret。**没有这些之前不要对外发 `*.workers.dev` 地址**（国内打不开）。

### 2.1 建资源

```bash
pnpm exec wrangler login
pnpm exec wrangler d1 create chuandeng-db        # 把返回的 database_id 填进 wrangler.jsonc
pnpm exec wrangler kv namespace create KV        # 同上，填 id
pnpm exec wrangler d1 migrations apply chuandeng-db --remote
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
# 先用自己的校园邮箱登录一次（users 表里要有记录），然后：
node scripts/grant-role.mjs --email you@stu.xmu.edu.cn --role admin --remote
node scripts/grant-role.mjs --email ta@stu.xmu.edu.cn  --role reviewer --remote
```

`/admin` 只对 `role=admin` 返回 200，其他人一律 404（服务端在静态资源之前拦截）。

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

### 3.2 种子数据

```bash
node scripts/seed.mjs --local  --file fixtures/dev-seed.json
node scripts/seed.mjs --remote --file seed/prod-seed.json
node scripts/seed.mjs --local  --file fixtures/dev-seed.json --dry-run   # 只生成 SQL
```

- 只做录入，**不做抓取**（INV-3）。
- 每条 `submissions` 必须带 `source_note`，否则脚本拒绝执行。
- 每条导入都会写一条 `audit_log`（`action = seed_import`）。

### 3.3 备份

```bash
pnpm exec wrangler d1 export chuandeng-db --remote --output backup-$(date +%F).sql
```

保留 30 天。**不备份资料文件**——本来就不在我们这（INV-1/2）。

### 3.4 死链巡检

当前状态：`wrangler.jsonc` 里保留了每日 03:00 的 Cron binding，`src/index.ts` 的 `scheduled`
只打日志。按 DESIGN §15，前 3 个月条目少，人工看。

将来实现时必须：

- 调 `https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}`，**不要** HEAD release 的 HTML 页
- 比对 `asset.digest` 与库内 `sha256`（同名重传会换内容）
- 区分 404（真死）与 429/5xx（限流，不计连续失败）
- 连续 3 次失败 → `suspended`，并通知提交者

### 3.5 收到律师函 / 催告函时

严格按 `DESIGN.md` §14.4 执行：当天先下架、当天书面回复（只写已下架/本站性质/愿配合，不争辩）、
当天通知提交者、保留证据、主动告知辅导员、不在任何群聊讨论。

---

## 4. 代码地图

```
src/
  index.ts          路由入口、页面鉴权、安全响应头、Cron 占位
  api/              auth / materials / submissions / review / admin / rights / dev(仅本地)
  auth/             邮箱验证码、会话(KV)、Turnstile、权限守卫
  db/               D1 查询与事务（batch）
  github/           只读客户端 + KV 缓存 + 单飞 + 8 项校验
  lib/              http、路由、限流、时间、crypto、dev 闸门
shared/             前后端共享：类型、分类定义、命名规范
web/                React + Vite 前端（产物由 Workers Static Assets 托管）
migrations/         D1 SQL
scripts/            seed / grant-role / e2e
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
- 未登录只能看到资料总数，看不到条目（`/api/materials` 返回 401）。
- 举报系统、认领、评分、评论、死链巡检逻辑按 DESIGN §15 推迟；`reports` / `link_checks` 表已建好。
- 黑名单只做了提交时检查（`blocklist` 表），还没做管理界面；需要时用 SQL 录入。
- KV 限流不是原子计数，高并发下可能少记一两次；硬约束在 D1 唯一索引与状态机。
