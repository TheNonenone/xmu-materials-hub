# 厦大学生资料索引站 · 设计文档

| 项目 | 内容 |
|---|---|
| 方案 | C — 向导式网页 + GitHub Release 托管 + 双人审核 |
| 版本 | v0.4（增加管理后台 `/admin`，域名定为 `chuandeng.xyz`） |
| 状态 | 设计确定，待开发 |
| 最后更新 | 2026-11-26 |

---

## 1. 项目定位

### 1.1 一句话

面向厦门大学学生的**学习资料索引站**：站点本身不存储任何资料，只负责"把资料规范化地登记到 GitHub Release，并让人找得到、下得动"。

### 1.2 做什么

- 用 `@stu.xmu.edu.cn` 邮箱为主要准入凭证，建立校内身份
- 提供"提交向导"，把 GitHub Release 的认知门槛降到学生能接受的程度
- 对每份资料做**服务端校验**（存在性、大小、哈希、命名合规）
- 双人盲审后分类发布
- 以**课程**为核心组织检索

### 1.3 不做什么（明确边界）

| 不做 | 原因 |
|---|---|
| 不存储、不中转任何资料文件 | 免责定位 + 零带宽成本；文件始终由上传者托管在 GitHub |
| 不做在线预览 | Release 资产无 CORS，浏览器无法读取 |
| 不做全文检索 | 文件不在手上，抽不出文本；只检索元数据 |
| 不代理下载 | 会把自己从"索引者"变成"传播者"，且触发 Cloudflare 大文件分发限制 |
| 不做 OAuth 上传 | 浏览器无法直传 Release 资产（`uploads.github.com` 无 CORS），且 token 暴露风险高 |
| **不收录任何正在被售卖的资料** | 见 §13.1。这是项目存活的第一红线：断人财路比侵权更容易招来催告函 |

### 1.4 设计原则

1. **文件永不经过我们的基础设施。** 任何需要搬字节的方案都否决。
2. **网页负责认知和校验，不负责传输。**
3. **确定性优先于自动化。** 宁可多点一次，不要换来一个不可解释的失败。
4. **所有审核必须可追溯。** 谁在什么时候、依据什么，改了哪条记录。

---

## 2. 关键设计决策（ADR）

| # | 决策 | 被否决的替代方案 | 理由 |
|---|---|---|---|
| D1 | 资料全部存于上传者自己的 GitHub Release | ① 存到我方账号 ② 存 R2 ③ 上传者仓库 raw 文件 | ① 我方成为存储与传播主体，失去避风港，押上个人 GitHub 账号；② 改变"不存储"定位；③ LFS 配额会整月锁死上传者全部文件 |
| D2 | 网页不传文件，用预填链接把上传动作交给 GitHub | ① 浏览器直传 ② Worker 中转 | ① `uploads.github.com` 不返回 CORS 头，技术上不可能；② 受 Workers 100MB 请求体上限约束，且文件流经我方 |
| D3 | 每个上传者一个仓库，每份资料一个 Release | ① 每份资料一个仓库 ② 全站一个仓库 | ① 批量建库触发 GitHub spam 风控，且用户累；② 单点全灭 |
| D4 | 浏览器不直接访问 `api.github.com`，统一走 Worker | 前端直连 | 匿名限额 60 次/小时/IP，校园网 NAT 下会被瞬间打光 |
| D5 | Worker 持有 GitHub **只读** token | 用户 OAuth token / 无 token | 只读公开仓库，泄露危害约等于零；用户无需授权任何东西 |
| D6 | 课程代码 + 别名表，不硬编码学号/课程格式 | 强校验课程代码 | 课程代码体系可能变动，硬编码会在学期切换时崩溃 |
| D7 | 双人盲审 + 管理员仲裁 | 单人审核 / 顺序审核 | 合规上更稳；顺序审核会产生从众 |
| D8 | 每周/每日 Cron 巡检链接 | 用户反馈驱动 | 反馈覆盖率低，死链会长期挂着 |

---

## 3. 角色与权限

| 角色 | 获得方式 | 权限 |
|---|---|---|
| 游客 | — | 浏览已发布资料、搜索 |
| 学生（student） | `@stu.xmu.edu.cn` 邮箱验证 | 浏览 + 提交 + 编辑自己未发布的草稿（举报系统后置，见 §15） |
| 审核员（reviewer） | 管理员授予 | 学生全部 + 审核队列 + 发布/驳回 + 改分类 |
| 管理员（admin） | 手动指定 | 全部 + 仲裁 + 用户管理 + 强制下架 |

**硬约束（数据库层，不是前端判断）**

- `submitter_id != reviewer_id`：提交者不可审自己的条目（跨表条件 CHECK 写不了，用 D1 trigger `trg_reviews_not_self` 强制，见 §7.2）
- 同一审核员对同一条目只能投一次：`UNIQUE(submission_id, reviewer_id)`
- 盲审：第一份结论提交前，接口不返回其他审核员的结论

---

## 4. 核心流程

### 4.1 浏览者

```
登录（邮箱验证码）→ 首页/搜索 → 资料详情 → 跳转 GitHub Release 下载
```

登录是硬门槛：未登录只能看到"共有 N 份资料"，看不到具体内容。

### 4.2 提交者（核心流程）

```
┌─────────────────────────────────────────────────────────────┐
│ ① 选择文件（本地，不上传）                                     │
│    · 读取 size / 扩展名 / SHA-256（流式增量哈希）               │
│    · 校验：≤ 2GiB；扩展名在白名单内                            │
└───────────────────────────┬─────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ ② 填写元数据                                                  │
│    · 课程（代码 + 名称，可搜索选择）                            │
│    · 学期、类型、标题、标签、简介                               │
│    · 勾选授权声明（必选）                                      │
│    · 实时生成规范化的 repo / tag / 资产名                      │
└───────────────────────────┬─────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ ③ 跳转 GitHub（全部为预填链接）                                │
│    · 无仓库 → github.com/new?name=xxx&description=xxx        │
│    · 有仓库 → github.com/{o}/{r}/releases/new?tag=xxx&title=x │
│    · 学生在 GitHub 页面创建并拖入同一个文件                     │
└───────────────────────────┬─────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ ④ 回来校验                                                    │
│    · 粘贴 Release 链接，或直接填 repo + tag                    │
│    · 服务端调 GitHub API 逐项比对                              │
│    · 全部通过 → 写入 submissions（status = pending）            │
└─────────────────────────────────────────────────────────────┘
```

> 资产名无法通过 URL 预填：GitHub 直接采用本地文件名。所以第 ③ 步必须让用户**先把本地文件重命名为规范资产名**再拖进去，否则校验项 3 每次都会落到"警告放行"。
> 另外，首次提交要先问一次 GitHub 用户名——没有 `{owner}` 就拼不出 release 预填链接。

**① 的要点**

- 文件一个字节都不离开浏览器
- 哈希用增量实现：`crypto.subtle.digest` 需要整块内存，500MB 会崩标签页，改用 `hash-wasm` 的 `createSHA256()` 配合 `file.stream()`
- 哈希结果暂存在前端状态里，第 ④ 步提交给服务端比对

**④ 的要点**

- 这是整个方案的价值锚点。没有它，站点只是一个生成链接的表单
- 校验规则见第 6 章
- 失败时给出**可执行的修复提示**，而不是"校验失败"

### 4.3 审核员

```
审核队列（pending，按提交时间升序）
  → 打开条目详情（不含其他审核员结论）
  → 看四项：可下载 / 内容匹配 / 分类正确 / 无版权问题
  → 通过 或 驳回（必填理由）
  → 两票通过 → published；任一驳回 → 仲裁
```

### 4.4 管理员

- 仲裁一过一拒的条目
- 强制下架（版权投诉、举报成立）
- 授予/撤销审核员

---

## 5. 命名规范

命名规范不是审美问题，它直接决定**链接会不会因为空格、中文、大小写而失效**。

### 5.1 规则

| 对象 | 规则 | 示例 |
|---|---|---|
| 仓库 | `xmu-materials`，小写，用户可改（每个用户在自己的账号下，同名不冲突；**学号不进仓库名**） | `xmu-materials` |
| tag | `{课程代码}-{学期}-{类型}-v{序号}` | `math101-2024f-notes-v1` |
| 资产名 | `{课程代码}-{学期}-{类型}-{slug}.{ext}` | `math101-2024f-notes-final-review.pdf` |
| 学期 | `{年份}{f\|s\|u}` | `2024f`（秋）/ `2024s`（春）/ `2024u`（夏） |

### 5.2 字符集

- 只允许 `a-z 0-9 - .`，小写
- 禁用：空格、大写、中文、`_`、`()`、`#`、`&`
- 单个组件长度 ≤ 64，总资产名 ≤ 200

### 5.3 校验正则

```js
const TAG_RE      = /^[a-z0-9][a-z0-9-]{0,62}-v\d+$/;
const ASSET_RE    = /^[a-z0-9][a-z0-9.-]{0,198}\.[a-z0-9]{1,10}$/;
const REPO_RE     = /^[a-z0-9][a-z0-9-]{0,98}$/;
```

不合规时，前端**自动改写**并在页面上显示"已为你规范化为 xxx"，而不是报错让用户自己想。

### 5.4 允许的扩展名

```
pdf ppt pptx doc docx xls xlsx md txt zip 7z tar gz
py cpp c h java js ts ipynb r m sql
png jpg jpeg
```

黑名单直接拒绝：`exe msi dmg apk bat cmd ps1 jar sh deb rpm`

---

## 6. GitHub 校验逻辑

### 6.1 服务端步骤

```
输入：repo_owner, repo_name, tag, 期望资产名, 期望大小, 期望 sha256

1. 查缓存  KV: gh:rel:{owner}/{repo}@{tag}  TTL 300s
   命中 → 直接用；未命中 → 走 GitHub API
2. GET https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}
   Header: Authorization: Bearer <READONLY_PAT>
           Accept: application/vnd.github+json
           X-GitHub-Api-Version: 2022-11-28
3. 逐项比对（见下表）
4. 结果写缓存
```

### 6.2 校验项

| # | 检查 | 来源 | 不通过时 |
|---|---|---|---|
| 1 | Release 存在 | HTTP 200 | 拒绝。提示"tag 不存在，请检查是否点错了发布按钮" |
| 2 | 资产数量 ≥ 1 | `assets.length` | 拒绝。提示"release 里还没有文件" |
| 3 | 资产名匹配 | `asset.name` | **警告**，允许人工放行（改名场景） |
| 4 | 大小精确匹配 | `asset.size` | **拒绝**。提示"文件大小与本地不一致，可能传错了文件" |
| 5 | SHA-256 匹配 | `asset.digest`（若有）vs 本地哈希 | **拒绝** |
| 6 | 未被收录 | `sha256` 唯一索引 | 拒绝。提示"该文件已于 {date} 被 {user} 收录" |
| 7 | 仓库存在且有默认分支 | 仓库元数据 | 拒绝 |
| 8 | 仓库不是 fork | `repo.fork === false` | 警告 |

> `digest` 字段不保证所有场景都返回。拿不到时，第 5 项降级为"仅依赖本地哈希 + 大小比对"，并在审核页标注"哈希未由 GitHub 背书"。

### 6.3 错误码

| code | 含义 | 前端提示 |
|---|---|---|
| `RELEASE_NOT_FOUND` | tag 不存在 | 检查 tag，或确认是否点了 Publish release |
| `NO_ASSETS` | 没有附件 | 回到 release 页上传文件 |
| `SIZE_MISMATCH` | 大小不一致 | 可能传错文件，请重新确认 |
| `DIGEST_MISMATCH` | 哈希不一致 | 内容与提交的不一致 |
| `DUPLICATE` | 已收录 | 显示已有条目链接 |
| `NAME_INVALID` | 命名不合规 | 显示建议名称 |
| `NO_TEACHER_AUTH` | 课件未命中教师授权白名单 | 换类型，或提示"该课程尚未获授课教师授权" |
| `UPSTREAM_ERROR` | GitHub 5xx / 限流 | 稍后重试 |

### 6.4 限流与缓存

- 所有 GitHub 读取走 KV 缓存，TTL 300s（校验类）/ 3600s（详情展示类）
- Worker 侧对 `api.github.com` 做单飞合并（同一 key 并发只打一次）
- 剩余配额监控：读 `x-ratelimit-remaining` 响应头，低于 500 时告警并按更长时间缓存

---

## 7. 数据模型

### 7.1 关系

```
users 1──n submissions
submissions 1──n reviews
submissions 1──n reports
submissions 1──n link_checks
courses 1──n submissions (by course_code)
```

### 7.2 DDL（D1 / SQLite）

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id            TEXT PRIMARY KEY,              -- uuid v4
  edu_email     TEXT NOT NULL UNIQUE,          -- 归一化小写
  student_id    TEXT NOT NULL,                 -- 邮箱前缀；仅服务端使用，绝不写入仓库名/URL/详情页
  github_login  TEXT,                          -- 用户自己的 GitHub 用户名，用于生成 release 预填链接
  enroll_year   INTEGER,                       -- 学号前 4 位，解析失败为 NULL
  college_code  TEXT,                          -- 学号中段，解析失败为 NULL
  role          TEXT NOT NULL DEFAULT 'student'
                CHECK (role IN ('student','reviewer','admin')),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','suspended')),
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE courses (
  code       TEXT PRIMARY KEY,                 -- 'math101'（小写）
  name       TEXT NOT NULL,
  college    TEXT,
  aliases    TEXT,                             -- JSON 数组，用于搜索
  created_at INTEGER NOT NULL
);

-- 教师课件授权白名单：只有命中这里的 (课程, 教师) 才允许提交 teacher_slides
CREATE TABLE teacher_whitelist (
  id            TEXT PRIMARY KEY,
  course_code   TEXT NOT NULL,
  teacher_name  TEXT NOT NULL,
  evidence_url  TEXT,                          -- 授权凭证链接（群聊截图/邮件/公开页面）
  evidence_note TEXT,                          -- 口头授权的记录：谁、何时、在哪说的
  granted_by    TEXT REFERENCES users(id),     -- 录入人（管理员）
  created_at    INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','revoked')),
  revoked_at    INTEGER,
  UNIQUE (course_code, teacher_name)
);

CREATE INDEX idx_wl_course ON teacher_whitelist(course_code, status);

CREATE TABLE submissions (
  id            TEXT PRIMARY KEY,
  submitter_id  TEXT NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','published','rejected','suspended','removed')),

  -- GitHub 定位
  repo_owner    TEXT NOT NULL,
  repo_name     TEXT NOT NULL,
  tag           TEXT NOT NULL,
  asset_id      INTEGER,
  asset_name    TEXT NOT NULL,
  asset_size    INTEGER NOT NULL,
  sha256        TEXT NOT NULL,
  download_url  TEXT NOT NULL,                 -- 规范化后的 release 链接

  -- 资料元数据
  title         TEXT NOT NULL,
  description   TEXT,
  course_code   TEXT NOT NULL,
  course_name   TEXT,
  teacher       TEXT,
  term          TEXT NOT NULL,                 -- '2024f'
  material_type TEXT NOT NULL                  -- INV-11：只有这 4 类，不设 code / other
                CHECK (material_type IN ('lecture_notes','textbook_notes','exam_notes','teacher_slides')),
  quoted_sources TEXT,                         -- JSON：引用的教材名/版次 或 考试场次，用于追溯与展示
  tags          TEXT,                          -- JSON 数组

  -- 来源与合规
  source_type   TEXT NOT NULL                  -- INV-5：无默认值，必须由提交向导显式选择
                CHECK (source_type IN ('self_authored','public_license','teacher_authorized','third_party_permission')),
  evidence_url  TEXT,                          -- 授权凭证的公开链接
  license_declared INTEGER NOT NULL DEFAULT 0,
  declared_at   INTEGER NOT NULL,              -- 承诺勾选时间
  declared_ip   TEXT NOT NULL,                 -- 承诺勾选 IP（审计用）

  -- 归属认领
  claim_token   TEXT,
  claimed_at    INTEGER,

  -- 审核
  review_deadline INTEGER,

  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  published_at  INTEGER,

  UNIQUE (repo_owner, repo_name, tag, asset_name)
);

CREATE UNIQUE INDEX idx_sub_sha256 ON submissions(sha256);
CREATE INDEX idx_sub_status      ON submissions(status, created_at);
CREATE INDEX idx_sub_course      ON submissions(course_code, status);
CREATE INDEX idx_sub_submitter   ON submissions(submitter_id);
CREATE INDEX idx_sub_term        ON submissions(term);

CREATE TABLE reviews (
  id           TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  reviewer_id   TEXT NOT NULL REFERENCES users(id),
  decision      TEXT NOT NULL CHECK (decision IN ('approve','reject')),
  reason_codes  TEXT,                          -- JSON 数组
  notes         TEXT,
  suggested_category TEXT,
  created_at    INTEGER NOT NULL,
  UNIQUE (submission_id, reviewer_id)
);

CREATE INDEX idx_rev_submission ON reviews(submission_id);

-- INV-10：提交者不能审自己的条目。跨表条件 CHECK 做不到，用 trigger 兜底
CREATE TRIGGER trg_reviews_not_self
BEFORE INSERT ON reviews
FOR EACH ROW
WHEN (SELECT submitter_id FROM submissions WHERE id = NEW.submission_id) = NEW.reviewer_id
BEGIN
  SELECT RAISE(ABORT, 'submitter cannot review own submission');
END;

CREATE TABLE reports (
  id            TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  reporter_id   TEXT NOT NULL REFERENCES users(id),
  reason        TEXT NOT NULL
                CHECK (reason IN ('copyright','dead_link','wrong_category','spam','other')),
  detail        TEXT,
  status        TEXT NOT NULL DEFAULT 'open'
                CHECK (status IN ('open','accepted','rejected')),
  created_at    INTEGER NOT NULL,
  resolved_at   INTEGER,
  resolved_by   TEXT
);

CREATE INDEX idx_report_status ON reports(status, created_at);

CREATE TABLE link_checks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  checked_at    INTEGER NOT NULL,
  ok            INTEGER NOT NULL,
  http_status   INTEGER,
  latency_ms    INTEGER
);

CREATE INDEX idx_lc_submission ON link_checks(submission_id, checked_at DESC);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id    TEXT,
  action      TEXT NOT NULL,                   -- 'publish' | 'reject' | 'suspend' | 'grant_role' ...
  target_type TEXT,
  target_id   TEXT,
  payload     TEXT,                            -- JSON
  created_at  INTEGER NOT NULL
);

CREATE INDEX idx_audit_target ON audit_log(target_type, target_id);

CREATE TABLE email_codes (
  email      TEXT PRIMARY KEY,
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE blocklist (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('source','account','keyword')),
  value      TEXT NOT NULL,                    -- 域名 / 用户名 / 关键词
  note       TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, value)
);

CREATE TABLE rights_claims (
  id            TEXT PRIMARY KEY,              -- 工单号，如 R-2026-0001
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  claim_type    TEXT NOT NULL
                CHECK (claim_type IN ('copyright','privacy','trademark','other')),
  evidence_url  TEXT,
  contact_email TEXT NOT NULL,
  statement     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'open'
                CHECK (status IN ('open','upheld','rejected','withdrawn')),
  created_at    INTEGER NOT NULL,
  resolved_at   INTEGER,
  resolved_by   TEXT,
  resolution    TEXT
);

CREATE INDEX idx_claims_status     ON rights_claims(status, created_at);
CREATE INDEX idx_claims_submission ON rights_claims(submission_id);

CREATE TABLE submitter_standing (
  user_id         TEXT PRIMARY KEY REFERENCES users(id),
  strikes         INTEGER NOT NULL DEFAULT 0,  -- 成立的侵权次数
  suspended_until INTEGER,
  banned          INTEGER NOT NULL DEFAULT 0,
  updated_at      INTEGER NOT NULL
);
```

### 7.3 会话

会话不放 D1，放 **KV**：`sess:{sid}` → `{user_id, role, exp}`，TTL 30 天。Cookie 只存随机 `sid`，`HttpOnly; Secure; SameSite=Lax`。

---

## 8. 状态机

### 8.1 状态

| 状态 | 含义 | 可见性 |
|---|---|---|
| `pending` | 已提交，待审 | 提交者、审核员 |
| `published` | 已发布 | 所有人 |
| `rejected` | 驳回 | 提交者（可见理由） |
| `suspended` | 已发布但被挂起（死链/投诉） | 所有人（显示"暂不可用"） |
| `removed` | 下架，终态 | 提交者 |

### 8.2 迁移

| 从 | 事件 | 到 | 谁触发 |
|---|---|---|---|
| — | 提交 | `pending` | 学生 |
| `pending` | 第 1 票 approve | `pending`（进度 1/2） | 审核员 |
| `pending` | 第 2 票 approve | `published` | 系统 |
| `pending` | 任一 reject | `pending`（待仲裁） | 审核员 |
| `pending` | 仲裁通过 | `published` | 管理员 |
| `pending` | 仲裁驳回 | `rejected` | 管理员 |
| `pending` | 7 天未处理 | `pending`（提醒 / 重派） | Cron |
| `published` | 连续 3 次巡检失败 | `suspended` | Cron |
| `published` | 举报成立 | `removed` | 管理员 |
| `suspended` | 巡检恢复 或 人工确认 | `published` | Cron / 管理员 |
| `suspended` | 30 天未恢复 | `removed` | Cron |

### 8.3 业务规则

1. 提交者不能审自己的条目（服务端校验 + `trg_reviews_not_self` 兜底）
2. 同一审核员只能投一票
3. 盲审：第一份结论提交前，接口不返回其他结论
4. 一过一拒必须仲裁，不允许"再多找一个审核员"绕过
5. 所有状态变更写 `audit_log`
6. 驳回必须带 `reason_codes`（至少一项）

---

## 9. API 设计

前缀 `/api`。除 `auth/*` 与 `materials` 列表外，均需登录。

### 9.1 认证

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/request-code` | `{email}` → 发 6 位验证码，10 分钟有效 |
| POST | `/api/auth/verify` | `{email, code}` → 建会话 |
| POST | `/api/auth/logout` | 清会话 |
| GET | `/api/me` | 当前用户 |

**限流**：同邮箱 1 次/分钟、5 次/小时；同 IP 20 次/小时；错 5 次锁 30 分钟。

### 9.2 浏览

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/materials?q=&course=&term=&type=&tag=&sort=&page=&size=` | 列表（仅 published） |
| GET | `/api/materials/:id` | 详情 |
| GET | `/api/courses?q=` | 课程联想 |
| GET | `/api/stats` | 站点统计 |

搜索策略（MVP）：
- `course_code` 精确匹配优先
- 否则 `title / course_name / teacher` 做 `LIKE '%kw%'`
- tags 用 JSON 包含判断
- 排序：`published_at DESC`（后续再加热度）

### 9.3 提交

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/submissions/naming` | 入参元数据 → 返回规范化 repo/tag/assetName + 两个预填 URL |
| POST | `/api/submissions/verify` | 入参 repo/tag/assetName/size/sha256 → 返回校验结果 |
| POST | `/api/submissions` | 创建（内部再校验一次，防绕过）；首次提交时把 GitHub 用户名写入 `users.github_login` |
| GET | `/api/submissions/mine` | 我的提交 |
| PATCH | `/api/submissions/:id` | 草稿/驳回后修改（仅本人、仅非 published） |

**提交限流**：3 条/天/用户；同 sha256 全局唯一。

**教师课件前置校验**：`material_type = 'teacher_slides'` 时，`(course_code, teacher_name)` 必须命中 `teacher_whitelist` 中 `status = 'active'` 的记录，否则返回 `NO_TEACHER_AUTH`。前端在**选择类型阶段**就应把该卡片置灰并说明原因，不要等到提交才报错。

### 9.4 审核

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/review/queue?cursor=` | 待审列表（不含他人结论） |
| GET | `/api/review/:id` | 详情 + 我的既有结论 |
| POST | `/api/review/:id/decision` | `{decision, reason_codes, notes, suggested_category}` |

### 9.5 管理

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/admin/arbitrate/:id` | `{decision, notes}` |
| POST | `/api/admin/submissions/:id/status` | 强制改状态 |
| POST | `/api/admin/users/:id/role` | 授予/撤销角色 |
| POST | `/api/admin/whitelist` | 新增教师授权 `{course_code, teacher_name, evidence_url, evidence_note}` |
| POST | `/api/admin/whitelist/:id/revoke` | 撤销授权；**同一事务内把该 `(course_code, teacher_name)` 下的全部 `teacher_slides` 条目置为 `suspended`**（不连带同课程其他老师的课件） |
| GET | `/api/admin/whitelist` | 白名单列表（可按课程/教师筛） |
| GET | `/api/admin/overview` | 待办计数：待仲裁 / 待处置投诉 / 待审 |
| GET | `/api/admin/arbitrations?cursor=` | 一过一拒待仲裁列表 |
| GET | `/api/admin/submissions?q=&status=&cursor=` | 全部条目（含非 published） |
| GET | `/api/admin/rights?status=&cursor=` | 投诉工单列表 |
| POST | `/api/admin/rights/:id/resolve` | `{decision:'upheld'\|'rejected', resolution}`；成立 → `removed`，不成立 → 恢复 `published`，同事务写 `audit_log` |
| GET | `/api/admin/users?q=&cursor=` | 用户与角色列表 |
| GET | `/api/admin/audit?target_type=&target_id=&actor_id=&cursor=` | 审计日志 |

### 9.6 举报

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/reports` | `{submission_id, reason, detail}` |

### 9.7 权利人通道（免登录）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/rights` | 投诉表单页，无需登录 |
| POST | `/api/rights` | `{submission_id, claim_type, evidence_url, contact_email, statement}` → 建工单 + **立即 suspend 目标条目** |
| GET | `/api/rights/:ticket` | 凭工单号 + 邮箱验证码查询进度 |

**关键**：`POST /api/rights` 在**写入工单的同一个事务里**把条目置为 `suspended`。不做"先核实再下架"。

---

## 10. 前端设计

### 10.1 页面清单

| 路径 | 页面 | 说明 |
|---|---|---|
| `/` | 首页 | 搜索框 + 课程快捷入口 + 最新收录 |
| `/search` | 搜索结果 | 筛选：课程 / 学期 / 类型 / 标签 |
| `/m/:id` | 资料详情 | 元数据 + 下载按钮 + 举报入口 |
| `/submit` | 提交向导 | 四步，单页状态机 |
| `/review` | 审核队列 | 需 reviewer 角色 |
| `/review/:id` | 审核详情 | 四项检查清单 |
| `/me` | 个人中心 | 我的提交、状态 |
| `/rights` | 权利人通道 | 免登录，提交侵权投诉，生成工单号 |
| `/admin/*` | 管理后台 | 仅 admin：仲裁、条目、投诉、白名单、用户、审计，详见 §10.4 |

### 10.2 提交向导交互细节

**第 1 步：选文件**
- 拖拽区
- 选完立即显示：文件名、大小、SHA-256（计算中 → 计算完）
- 大文件显示进度（读文件的进度，不是上传的）
- 超 2GiB 直接拒绝并给出拆分建议

**第 2 步：填表**
- 课程输入框带联想（本地缓存 + `/api/courses?q=`）
- 所有字段旁显示"生成结果"预览，实时更新
- 用户改文件名时，自动规范化并在下方提示"已规范化"
- 授权声明用 checkbox + 弹窗说明，不能默认勾选

**第 2 步的分支：选择笔记类型后，表单随类型变化**

| 类型 | 额外必填字段 | 必须显示的规则提示 |
|---|---|---|
| `lecture_notes` 课程笔记 | 无 | 无 |
| `textbook_notes` 教材笔记 | 书名、版次、章节 | 不得整章摘录；摘录不超过全文 10% |
| `exam_notes` 试卷笔记 | 考试场次（课程 + 学期 + 类型）、是否官方公开 | 仅限已公开真题；不超过 5 道；不得逐字转录题干 |
| `teacher_slides` 教师课件 | 课程、授课教师 | **仅限已获授权的教师**；未命中白名单时该类型卡片置灰不可选 |

类型卡片上直接写带禁止项的定义，不要只放名词：

```
┌─────────────────────────┐
│ 教材笔记                 │
│ 围绕教材的理解与梳理     │
│ ✗ 不得整章摘录           │
└─────────────────────────┘
```

**第 3 步：跳转**
- 首次提交先收集 GitHub 用户名（拼 release 链接需要 owner）
- 按钮上方提示："先把本地文件重命名成下面的规范名，再拖进 GitHub"
- 两个大按钮：
  - 「① 创建我的资料仓库」→ 新标签页打开预填链接
  - 「② 发布这份资料」→ 新标签页打开预填 release 链接
- 下方一张 3 格截图说明："点这里 → 拖文件进去 → 点 Publish"
- 页面停留不刷新，保留已填内容

**第 4 步：校验**
- 输入框：粘贴 Release 链接，或"我已完成"
- 点"我已完成" → 自动从第 2/3 步推导 repo/tag 并校验
- 校验中显示进度条（3–10 秒）
- 失败时按 6.3 错误码给具体修复动作
- 成功 → 展示"已提交审核，预计 48 小时内处理"

### 10.3 技术选型（前端）

- 纯静态构建（Vite + 任一轻量框架），产物由 Workers Static Assets 托管
- 无 SSR，无客户端路由外的复杂状态管理
- SHA-256：`hash-wasm`（流式），不用 `crypto.subtle`（内存）
- 不和 `api.github.com` 直接通信（见 D4）

### 10.4 管理后台（`/admin`）

管理员不裸调 API，所有管理动作都有页面。**访问控制**：`/admin/*` 一律服务端校验 `role = 'admin'`，未授权返回 **404**（不暴露页面存在），前端隐藏按钮不作为防线。注意：静态托管不会自己判角色，`/admin/*` 与 `/review/*` 必须由 Worker 在静态资源之前拦截后再鉴权。

| 路径 | 页面 | 主要动作 |
|---|---|---|
| `/admin` | 总览 | 待仲裁、待处置投诉、待审条目计数 + 最近审计 |
| `/admin/arbitrations` | 仲裁队列 | 一过一拒的条目列表 |
| `/admin/arbitrations/:id` | 仲裁详情 | 看双方结论与理由，终审通过 / 驳回 |
| `/admin/submissions` | 条目管理 | 筛选全部状态；强制改状态、下架 |
| `/admin/rights` | 投诉工单 | 工单 + 凭证；成立 → `removed`，不成立 → 恢复 `published` |
| `/admin/whitelist` | 教师授权 | 新增 / 撤销授权，展示凭证与影响范围 |
| `/admin/users` | 用户与角色 | 授予 / 撤销 reviewer、封禁账号 |
| `/admin/audit` | 审计日志 | 按目标、操作人、动作筛选 |

**交互约定**

- 布局：左侧固定导航 + 顶部待办计数；列表统一"筛选 / 分页 / 空状态"
- 危险操作（下架、封禁、撤销授权）必须二次确认，弹窗写明**影响范围**（例如"将下架 3 条课件"）
- 每个写操作在**同一次请求**里写 `audit_log`（INV-9），页面上的"操作记录"直接读审计表
- 不做批量删除；最多做"批量标记待处理"
- 审核员的 `/review` 与管理员后台是两套入口：审核员看不到 `/admin`，管理员可以兼任审核

---

## 11. 技术栈与部署

| 层 | 选型 | 说明 |
|---|---|---|
| 运行时 | Cloudflare Workers | API + 静态资源 |
| 数据库 | Cloudflare D1 | 元数据、审核、日志 |
| 会话/缓存 | Cloudflare KV | session、GitHub 响应缓存、限流计数 |
| 定时任务 | Cron Triggers | 每日死链巡检 |
| 人机校验 | Turnstile | 登录与提交 |
| 邮件 | Resend（或同类） | 验证码发送，Workers 无法直发邮件 |
| 域名 | 自定义域名 `chuandeng.xyz` | `*.workers.dev` 国内不可用 |

**环境变量（Secrets）**

```
GITHUB_PAT        只读公开仓库的 fine-grained PAT
RESEND_API_KEY
SESSION_SECRET
TURNSTILE_SECRET
```

**成本预估（1k 用户 / 月）**

- Workers 免费额度 100k 请求/天：够
- D1 免费 5GB / 500 万行读/天：绰绰有余
- KV 免费 10 万读/天：缓存后够用
- Resend 免费 3000 封/月：够
- 域名：约 ¥70/年
- **合计：≈ ¥70/年**

---

## 12. 安全

| 面 | 措施 |
|---|---|
| 会话 | 随机 128bit sid，HttpOnly + Secure + SameSite=Lax，KV 存储，30 天 |
| CSRF | 写操作校验 `Origin`，外加自定义头 `X-Requested-With` |
| XSS | 全部输出转义；不渲染用户 HTML；CSP 限制 script-src |
| 注入 | 全部走 D1 预编译语句，不拼 SQL |
| 枚举 | 邮箱验证码接口对"邮箱是否存在"不做区分 |
| 限流 | OTP / 提交 / 校验 / 举报分别限流（KV 计数） |
| 权限 | 每个接口服务端判角色，不依赖前端隐藏按钮 |
| 后台 | `/admin/*` 服务端判 `admin`，非管理员返回 404；危险操作二次确认；写操作同事务写 `audit_log` |
| Token | Worker 的 GitHub PAT 仅公开仓库只读，最小权限 |
| 依赖 | 锁定版本，定期更新；不在前端引入第三方脚本 |

---

## 13. 合规与内容政策

### 13.1 来源治理（第一红线）

**本站只收录"本来就应该免费存在"的资料。** 这一条优先级高于任何功能，也高于任何增长目标。

判断标准只有一个：**这份资料，有没有人靠它赚钱？**
如果有，无论它在法律上多"公开"，一律不收。

#### 来源类型（提交时强制选择，无默认值）

| source_type | 含义 | 需要的凭证 | 审核强度 |
|---|---|---|---|
| `self_authored` | 本人原创：笔记、提纲、题解、代码、实验报告 | 无 | 双人 |
| `public_license` | 已明确公开许可（CC / 公有领域 / 开源许可证） | 许可证链接 | 双人 + 核验链接 |
| `teacher_authorized` | 教师明确授权传播的课件 | 授权凭证链接 | 双人 + 管理员终审 |
| `third_party_permission` | 已取得权利人书面授权 | 授权凭证链接 | 双人 + 管理员终审 |

**没有 `unknown` 选项。** 说不清来源的，提交入口直接不给过。

#### 三级红线

**一级 · 硬禁（见到即拒，不讨论，不留缓冲）**

- 任何**正在被售卖**的资料：校内付费店铺、付费题库、付费社群、付费网盘
- 整本教材、教辅的扫描件或电子版
- 需要付费购买的真题、网课资源
- **从他人网站、店铺、小程序、公众号爬取或转存的内容**

**二级 · 需凭证（无凭证即拒）**

- 教师课件（须有授权凭证）
- 他人整理的笔记（须有授权凭证）
- 标称"公开真题"但说不清获取渠道的

**三级 · 可收**

- 本人原创的笔记、提纲、总结、题解（**原创代码、实验报告不在收录范围**，见本节「四类内容」）
- 带 CC / 开源许可的资料
- 公开且无争议的历年真题——**只收围绕它的解答笔记，不收试卷原件**

#### 四类内容（核心分类）

**本站以「笔记」为主体；原始资料只有一条例外通道——经教师授权的课件。**

| 类型 | `material_type` | 定义 | 合规规则 |
|---|---|---|---|
| **课程笔记** | `lecture_notes` | 课堂记录、自学整理，不依赖特定教材或试卷 | 无特殊限制（纯原创） |
| **教材笔记** | `textbook_notes` | 围绕某一本教材的理解、梳理、思维导图 | 摘录 ≤ 全文 10%；**不得整章、整节复制**；须标注书名、版次、章节 |
| **试卷笔记** | `exam_notes` | 针对**已由学校公开**的真题，写出解答、思路与考点总结 | ≤ 5 道题；**不得逐字转录题干**；须标注考试场次 |
| **教师课件** | `teacher_slides` | 教师制作的课件原件 | **必须命中授权白名单**（见下）；否则不可提交 |

**为什么课件能开这个口子**

笔记是"原创为主体、引用为辅助"，靠的是合理使用；课件没有引用空间，它靠的是**授权**——不是推定，是明示。

**教师授权白名单**

```
教师明确同意（群聊里说过 / 邮件 / 当面）
        ↓
管理员录入 teacher_whitelist（课程 + 教师 + 凭证）
        ↓
该课程的 teacher_slides 才可提交，详情页显示「已获授课教师授权」
```

- 匹配键是 `(course_code, teacher_name)`，换老师即失效
- 凭证优先用链接（截图存 gist/图床），口头授权则写清"谁、何时、在哪说的"
- 教师撤回授权 → `status = revoked` → **该 `(课程, 教师)` 下的全部课件条目自动 `suspended`**（同课程其他老师的课件不受影响）
- 提交时未命中白名单 → 前端直接禁用该类型，接口返回 `NO_TEACHER_AUTH`

**统一审核测试（审核员只做这一件事）**

> 把引用部分遮住，剩下的内容还够不够称得上一份笔记？

够 → 过。不够 → 驳回，理由码 `QUOTE_EXCESSIVE`。

**必须拒收的形态**

- 整本教材、整章扫描件、教材 PDF
- 完整试卷、逐题转录
- "某教材课后题全解"（题目是主体，实为教辅 → `NOT_A_NOTE`）
- 任何未公开的、仍在使用的试卷
- **未经教师授权的课件**（→ `NO_TEACHER_AUTH`）

**分类名称即承诺**

这三个分类名会出现在界面上，用户会据此理解规则。所以每个分类在提交向导里必须显示一句**带禁止项**的定义：

- ❌ "教材笔记"
- ✅ "教材笔记：围绕教材的理解与梳理，**不得整章摘录**"

只写名词，用户会默认"什么都能传"。

#### 提交向导中的固定提示

> 本站只收**笔记**，不收原始资料。
> 请勿上传整本教材、完整试卷、或在用的考题——这些一律拒收。
> 笔记中引用他人内容时，请控制在辅助说明的范围内，并标明来源。
> **请勿上传任何正在售卖的、或从他人处爬取的内容**——这是本站被封禁的最主要原因，也会让提交者本人承担责任。

### 13.2 权利响应（通知—删除）

#### 核心原则：宁可错下，不可迟下

下架的成本是**不对称**的：

- 错下一份索引，你损失一条记录
- 迟下一步，你可能收到一封律师函

所以本站采用 **先下架、后核实**，不做"先核实再决定要不要下架"。

#### 权利人通道（`/rights`）

- **免登录、免注册**，任何人均可提交
- 表单字段：被侵权条目、权利类型、权利凭证（可选链接）、联系方式、声明
- 提交后立即生成工单号（`R-2026-0001`）并邮件回执
- 系统**同时**把目标条目置为 `suspended`，页面显示"应权利主张暂时下架"
- 承诺时效：**24 小时初步响应，48 小时内处置完毕**

> 这个通道存在的意义是：让权利人有一个"管用且体面"的入口。
> 没有它，对方只能升级到找律师、找辅导员、寄匿名信——而那才是真正致命的路径。

#### 处置流程

| 阶段 | 动作 | 时限 |
|---|---|---|
| T+0 | 自动下架 + 邮件通知提交者 | 即时 |
| T+24h | 人工核验凭证，回复工单 | 24h |
| T+48h | 成立 → `removed`；不成立 → 恢复 `published` 并说明理由 | 48h |
| T+72h | 提交者可提交反证申诉 | 72h |

#### 重复侵权处理

| 次数 | 处理 |
|---|---|
| 第 1 次成立 | 该提交者全部条目复审 + 书面警告 |
| 第 2 次成立 | 暂停提交权限 90 天 |
| 第 3 次成立 | 永久封禁 |

依据：GitHub 对重复侵权者的处理同样是终止账号（[DMCA 政策](https://docs.github.com/en/site-policy/content-removal-policies/dmca-takedown-policy)）。具备并公开这套制度，本身也是"避风港"原则对平台的最低要求。

### 13.3 提交者承诺与担保

提交时必须逐条勾选，并记录**时间戳 + IP + User-Agent**，写入 `audit_log`：

> 本人确认并承诺：
> 1. 本人对该资料拥有著作权，或已取得权利人的明确授权；
> 2. 该资料不含任何正在售卖的内容、他人隐私或违法信息；
> 3. 该资料**未从他人网站、店铺或小程序爬取、转存**；
> 4. 因本人提交引发的任何权利纠纷，由本人承担全部责任，并赔偿本站因此遭受的损失。

这条的作用不是法律上百分百免责，而是两件很实际的事：

- **筛掉心存侥幸的人。** 很多人在勾选前会重新想一遍。
- **出事时能证明**：本站已明确告知，且提交者作出过书面承诺。

### 13.4 黑名单

| 类型 | 内容 | 生效方式 |
|---|---|---|
| 来源黑名单 | 校内付费店铺、付费题库站、付费社群的域名/名称 | 提交与审核时命中即拒 |
| 账号黑名单 | 反复提交违规内容的 GitHub 用户 / 站内用户 | 提交入口封禁 |
| 关键词黑名单 | 已知的商品化资料名称、店铺名、题库品牌 | 提交时提示，审核页高亮 |

黑名单存 D1（`blocklist` 表），管理员可维护，所有命中记录写 `audit_log`。

### 13.5 免责声明（页面固定文案）

> 本站不存储、不上传、不中转任何资料文件。所有资料均由用户自行托管于其 GitHub 仓库，本站仅提供索引与分类信息。
>
> 站内每份资料均要求提交者声明来源并作出权利承诺，但**本站无法独立核实每一份资料的权属**。如您认为站内内容侵犯了您的权利，请通过「权利人通道 `chuandeng.xyz/rights`」提交，无需注册。**我们会在收到通知后立即下架该条目**，并在 24 小时内响应、48 小时内处置完毕。
>
> 本站仅面向厦门大学在校学生，不收取任何费用，站内资料不得用于商业用途。

### 13.6 数据与隐私

- 仅收集：学校邮箱、学号（从邮箱前缀解析，**仅服务端**）、GitHub 用户名、提交记录
- 学号、IP 等**不得出现在任何公开字段**：仓库名统一为 `xmu-materials`，不含学号；公开页面只展示 GitHub 用户名
- 不收集：手机号、真实姓名、身份证、位置
- 日志留存 180 天
- 用户可申请注销，注销后邮箱与学号做哈希处理，保留审核记录用于追溯

---

## 14. 运维

### 14.1 死链巡检

```
每日 03:00（Cron）
  → 取 published 且 7 天内未检查的条目，每次最多 200 条
  → GET https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}
     （走 Worker 的只读 PAT + KV 缓存，与 §6 同一条通道）
  → 校验：release 存在 / 资产还在 / asset.digest 与库内 sha256 一致
  → 写 link_checks
  → 连续 3 次失败 → status = suspended，通知提交者
  → digest 不一致（内容被换）→ 立即 suspended，通知提交者与管理员
```

- 不要打下载 URL（302 到签名地址，成本高）
- 也不要只 HEAD `releases/tag/{tag}` 这个 HTML 页：资产被删而 tag 还在时它照样 200，死链永远发现不了
- 200 条/天对 PAT 的 5000 次/小时配额毫无压力，不必为省额度牺牲检测能力
- 失败要区分 404（真死）与 429/5xx（限流，不计入连续失败）

### 14.2 监控指标

- 提交量 / 通过率 / 驳回原因分布
- 平均审核时长（目标 < 24h）
- 校验失败率（按错误码）
- 死链率
- GitHub API 剩余配额

### 14.3 备份

- D1 每日导出到 R2（`sqlite3 .backup` 或 `wrangler d1 export`）
- 保留 30 天
- **不备份任何资料文件**——本来就不在我们这

### 14.4 应急响应手册（收到催告函时）

收到律师函 / 催告函 / 平台投诉 / 学校询问时，**按顺序执行，不要跳步**：

1. **当天：立即下架相关条目。** 不核实、不等对方举证、不先判断对错。
2. **当天：书面回复。** 只写三件事——已下架、本站性质（不存储文件、仅索引）、愿配合处理。
   **不要争辩，不要评价对方，不要引用任何法律条文。**
3. **当天：通知提交者。** 要求 48 小时内说明来源并提供凭证，逾期按违规处理。
4. **当天：保留全部证据。** 提交记录、审核记录、承诺勾选、IP 与时间戳，全部导出备份。
5. **主动告知辅导员。** 这一步反直觉但极其重要——**主动说明和被举报后被动解释，结果完全不同。**
6. **不在任何群聊、社交平台讨论此事。** 一句话都不要说。
7. 若对方要求赔偿或道歉，**不要当场答应**，先咨询学校法律援助或学院意见。

> 记住鹭岛书阁的教训：他们法律上未必输，但输在**被辅导员找、被院系问、被派出所叫去调解**。
> 你真正要避免的从来不是败诉，是这些。

---

## 15. MVP 范围与里程碑

### M1 · 骨架（3 天）
- Worker 项目初始化，D1 建表，KV 绑定
- 静态资源托管跑通
- 自定义域名解析

### M2 · 认证（2 天）
- 邮箱验证码（Resend）
- 会话、`/api/me`
- Turnstile

### M3 · 提交向导（5 天）
- 前端四步流程
- 命名生成器 + 规范化
- 流式 SHA-256
- 预填链接

### M4 · 校验（3 天）
- Worker 侧 GitHub 读取 + 缓存
- 校验逻辑与错误码
- 提交写入 D1

### M5 · 审核、权利治理与管理后台（8 天）
- 队列、详情、双人盲审
- 状态机、审计日志
- 管理员仲裁
- **权利人通道 `/rights`（免登录 + 提交即自动下架）**
- **来源类型选择 + 承诺勾选留痕**
- **管理后台 `/admin/*`（总览、仲裁、条目、投诉、白名单、用户、审计；服务端判角色，见 §10.4）**

### M6 · 浏览与搜索（3 天）
- 列表、详情、筛选
- 课程联想

### M7 · 上线收尾（2 天）
- 免责声明、提交须知
- 基础监控
- 种子数据（手工录入 50–100 条真实资料）

**合计约 26 个工作日。**

### 明确推迟

- 举报系统（先靠人工渠道）
- 死链巡检（前 3 个月条目少，手工看）
- 认领机制
- 评分、评论、收藏
- 全文检索

---

## 16. 风险清单

| 风险 | 影响 | 缓解 |
|---|---|---|
| 国内访问 GitHub 慢/失败 | 下载体验差 | 引导多镜像；详情页标注"国内可能较慢，建议使用多线程下载工具" |
| 上传者删 release 或改 tag | 链接失效 | 巡检 + `suspended` 状态 + 通知提交者 |
| 发布后资产被同名重传替换 | 用户下载到的内容与审核时不一致 | 巡检比对 `asset.digest`；不一致立即下架并通知 |
| 提交者误删整个仓库 | 名下全部条目失效 | 按用户维度告知影响，巡检批量标记 |
| 审核人力不足 | 队列积压 | 风险分级（低风险单人 + 抽检）作为后续优化 |
| 版权投诉 | 条目下架、投诉人追责 | 红线明确 + 24h 响应 + 记录留痕 |
| Cloudflare 国内可达性 | 站点本身打不开 | 自定义域名；必要时考虑香港反代（超出本文档范围） |
| `@stu.xmu.edu.cn` 毕业后停用 | 老用户无法登录 | 账号与身份解耦，毕业后转只读；或保留历史条目匿名展示 |
| **收到律师函 / 催告函** | 关站、学校介入、个人承压 | §13.1 来源治理（从源头消灭动机）+ §13.2 权利响应 + §14.4 应急手册 |
| **被匿名举报到院系** | 辅导员约谈、项目终止 | 提前向导师/辅导员报备；常备《项目合规说明》一页纸 |
| 运营群里的不当言论被截图 | 成为谈判筹码 | 不建用户群；只建只读公告频道；所有沟通走书面 |

---

## 17. 待确认问题

1. **课程代码体系**：厦大用的具体格式是什么？是否需要一张全量课程表？从哪拿？
2. **学生邮箱验证码送达率**：Coremail 对第三方来信是否有限制/进垃圾箱风险？需要实测。
3. **是否要求提交者必须拥有该仓库**（认领机制是否前移到 MVP）？
4. **审核员从哪来**：学生会？学院？还是自己找几个同学？
5. **是否需要校内组织背书**：影响备案、域名、以及"能不能公开宣传"。
6. **教材类**：已定（§13.1）——教材**笔记**可收，教材整本 / 扫描件 / 教辅不收。此问题关闭。

---

## 附录 A · 提交须知（前端文案）

> **提交前请确认**
>
> 1. 文件将上传到**你自己的 GitHub 账号**，本站不保存任何文件。
> 2. 文件名请使用页面生成的规范名称，不要用中文或空格。
> 3. 请如实选择**来源类型**——说不清来源的资料，本站无法收录。
> 4. **绝对不要上传**：任何正在售卖的资料、从他人店铺或网站爬取的内容、整本教材扫描件、含他人个人信息的材料。
> 5. 提交后需经两位审核员通过才会公开，通常 48 小时内完成。
> 6. 你可以随时在 GitHub 上删除或更新这份资料，本站会在巡检时同步状态。
> 7. 若资料权利人对收录有异议，本站将**先行下架**再沟通——如有异议请通过 `/rights` 提交。

## 附录 B · 驳回理由代码

| code | 文案 |
|---|---|
| `COPYRIGHT` | 涉嫌侵犯版权（教材/付费资料） |
| `PRIVACY` | 含他人个人信息 |
| `WRONG_COURSE` | 课程归属错误 |
| `WRONG_TYPE` | 资料类型不符 |
| `LOW_QUALITY` | 内容无法使用（空文件/乱码/损坏） |
| `DUPLICATE` | 与已有资料重复 |
| `NAMING` | 命名不符合规范 |
| `UNRELATED` | 与学习资料无关 |
| `SOURCE_UNKNOWN` | 无法说明来源 |
| `SOLD_CONTENT` | 涉嫌收录正在售卖的资料 |
| `QUOTE_EXCESSIVE` | 引用比例过高，主体应为原创内容 |
| `NOT_A_NOTE` | 实为原始资料（教材/试卷/教辅）而非笔记 |
| `NO_TEACHER_AUTH` | 课件未获授课教师授权 |

## 附录 C · 项目合规说明（一页纸）

> 用于被学院、辅导员、信息与网络中心询问时，**当天就能发出去**的材料。

**一、项目性质**

个人发起的非官方学习资料检索工具，非学校项目，不收费、不投放广告、不盈利。

**二、本站不做什么**

1. **不存储任何文件。** 所有资料由提交者自行托管于其 GitHub 仓库，本站仅保存标题、课程、链接等索引信息。
2. **不复制、不转存、不爬取。** 本站无任何自动抓取功能，所有条目均由用户主动提交。
3. **不代理下载。** 用户点击下载时直接跳转至 GitHub。

**三、内容治理**

1. 提交需经**两位审核员独立审核**后才公开。
2. 提交者须书面承诺拥有权利或已获授权，承诺记录（时间、IP）留档。
3. **硬性拒收**：任何正在售卖的资料、整本教材、从他人处爬取的内容。
4. 提供**免登录**的权利人投诉通道，收到投诉后**立即下架**，24 小时内响应，48 小时内处置完毕。
5. 对重复侵权者实行三级处罚直至永久封禁。

**四、联系与配合**

如对本项目有任何疑问或异议，可通过 `{联系邮箱}` 联系，我方将配合处理。
如学院认为本项目不宜存在，我将立即停止运营。

---

## 附录 D · 运营行为守则

1. **不建用户群。** 如需通知渠道，只建只读公告频道。
2. **不在任何公开场合争论**本站该不该存在、他人资料该不该收费。
3. 所有对外沟通走邮件，保留书面记录。
4. 不公开点名校内任何商家或个人。
5. 不与其他资料站比较、不评价、不引流。
6. 遇到投诉，一律走 §14.4 流程，不在群里"解释一下"。

---

## 18. 2026-11-26 增补（用户拍板，实现以此为准）

本节记录上线前确认的三项产品规则，优先级等同 §8 状态机与 §13 来源治理。细节与理由见 `DECISIONS.md`。

### 18.1 登录不再要求 Turnstile

- 登录只靠「校园邮箱验证码 + 限流 + 错 5 次锁 30 分钟」证明身份。
- Turnstile 只保留在**提交资料**与**权利投诉**两处。
- 理由：能收到校园邮箱验证码已同时证明真人与邮箱所有权；Turnstile 在大陆校园网是否可加载仍是未实测风险，不能让它卡死登录。

### 18.2 临时身份与答题转正

| 项 | 规则 |
|---|---|
| 新用户 | `users.probation = 1`（临时身份） |
| 临时身份权限 | 浏览、搜索、查看详情、权利通道；**不能提交资料** |
| 转正方式 | 在 `/quiz` 答对全部启用题目（可重试，每小时 5 次） |
| 题库 | `quiz_questions`，单选，2–6 个选项；只有 owner 能增删改 |
| 记录 | 每次作答写 `quiz_attempts`；转正写 `audit_log.action = quiz_passed` |
| 手动放行 | owner 可在用户页「免答放行」，写 `owner_set_probation` 审计 |

接口：`GET /api/quiz`、`POST /api/quiz/submit`；管理：`/api/owner/quiz/questions*`、`/api/owner/quiz/attempts`、`/api/owner/users/:id/probation`。
答题接口不下发 `correct_index`，判卷只在服务端。

### 18.3 站点所有者与一票权

- 新增 `users.is_owner`。owner 具备管理员全部权限，另外拥有：
  - **一票通过 / 一票否决**：`POST /api/owner/verdict/:id`，跳过双人盲审，立即 `published` / `rejected`，写 `owner_veto_publish` / `owner_veto_reject` 审计。
  - **题库管理**：`/admin/quiz` + `/api/owner/quiz/*`，其他人访问返回 404（Worker 在静态资源之前拦截）。
- 已下架（`removed`）是终态，一票权也不能翻转。
- **owner 可以对自己的条目使用一票权**（用户明确要求的最高权限例外）；INV-10「提交者不能审自己」仍然约束普通审核员与仲裁流程。
- owner 由 `scripts/grant-role.mjs --email … --role admin --owner` 设置，站内没有自助入口。

### 18.4 游客可见范围（方案 B）

- `GET /api/public/summary` 公开返回：收录总数、按课程的数量、按类型的数量。
- 不含标题、下载链接、提交者、任何个人信息；`/api/materials` 对未登录仍是 401。
- 首页与搜索页对游客展示该摘要 + 登录入口。

---

## 19. 2026-11-27 体验改版（用户拍板）

本节覆盖此前「四步向导 / 只收笔记 / 未登录只看总数」的部分产品口径，以用户体验优先。

### 19.1 允许与限制

- 上传改为**只提交链接**，支持批量（每行一条，单批 ≤20 条）。文件不在本站，审核员打开链接下载核对。
- 老的四步 GitHub Release API 保留（向后兼容），但前端不再主推。
- 资料新增可选字段：学院 `college`、系别 `department`、预览图 `preview_url`。
- 用户资料：`display_name`、`avatar`（头像与预览图存 KV 小图，D1 只存 URL）。
- 下载与点赞按「用户 + 资料」去重；提交者自己的下载也按同一规则计数一次。
- 榜单公开可读：下载榜 / 点赞榜 × 总榜（全部已发布）/ 院榜（按 `college` 过滤）。
- 页面提供 纸白 / 护眼 / 夜间 三套主题，存 localStorage，`/theme-init.js` 防首屏闪烁。
- 独立桌面上传助手（`software/uploader/`，Python + tkinter，仅标准库）不在本站运行，Token 只存用户本机。

### 19.2 新增接口

| 方法 | 路径 | 说明 |
|---|---|---|
| PATCH | `/api/me/profile` | 改昵称 |
| POST | `/api/me/avatar` | 上传头像（dataURL，≤800KB） |
| POST | `/api/previews` | 上传预览图（≤600KB） |
| GET | `/api/images/:key` | 公开读取头像/预览图（KV） |
| POST | `/api/submissions/links` | 批量链接提交（≤20 条） |
| GET | `/api/materials/:id/download` | 计数后 302 跳到源链接 |
| POST | `/api/materials/:id/like` | 点赞 / 取消 |
| GET | `/api/rankings` | 榜单（metric/scope/college） |

### 19.3 新增数据表与字段

见 `migrations/0003_profiles_links_rankings.sql`。要点：`users.display_name/avatar`；`submissions.content_kind/source_url/college/department/preview_url/download_count/like_count/batch_id`；`material_downloads`、`material_likes`（复合主键去重）。

---

## 20. 2026-11-27 v2.0 改版（用户指示）

### 20.1 类型与上传

- 类型只有三类：**笔记 `lecture_notes` / 试卷 `exam_notes` / 课件 `teacher_slides`**。旧的 `textbook_notes` 在迁移 0004 中并入笔记。
- 上传表单：**一个链接一个输入框**，可动态增加，单批 ≤20；去掉课程代码、学期、来源类型。
- 课程名保留且可选：课程代码由课程名派生（同名课程复用，否则生成稳定短码）；学期按当前时间自动生成；`source_type` 固定 `self_authored`。
- 四条权利承诺仍然必须全部勾选；链接校验、内网拦截、黑名单、限流、去重不变。
- 老的 GitHub Release 四步 API 保留，但前端入口已移除；`teacher_slides` 在链接上传中不再要求教师白名单。

### 20.2 新功能

| 功能 | 说明 |
|---|---|
| 分类榜 | `/rank` 增加 `type`，三类各自有下载/点赞 × 总榜/院榜 |
| 课程页 | `/c/:code` 公开，聚合同课程资料，提供「复制全部下载链接」 |
| 站内信息 | 所有者 `POST /api/owner/messages` 广播；`/messages` 查看，未读计数进导航；无用户互发 |
| 失效反馈 | `POST /api/materials/:id/broken`，3 人自动 suspend 并写审计 |
| 贡献徽章 | 新灯/传灯人/掌灯/无尽灯，按已发布上传数与获赞数 |
| PWA | manifest + service worker + 图标；只缓存壳与静态资源 |

### 20.3 新增接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/courses/:code` | 课程页聚合 |
| GET | `/api/me/stats` | 上传/获赞/下载与徽章 |
| GET | `/api/messages` | 站内信息与未读 |
| GET | `/api/messages/unread` | 未读数 |
| POST | `/api/messages/:id/read` | 标记已读 |
| POST | `/api/owner/messages` | 所有者发信息 |
| GET | `/api/owner/messages` | 所有者看已发送与已读人数 |
| POST | `/api/materials/:id/broken` | 报告失效 |

### 20.4 迁移

`0004_types_messages_broken.sql`：textbook→lecture、`messages`、`message_reads`、`broken_reports`。

---

## 21. 2026-11-27 v3.0 改版（用户指示）

### 21.1 上传与审核

- 上传承诺改为 **3 条**（去掉著作权归属承诺），前后端一致。
- 站点所有者可以在审核队列看到并打开自己提交的条目；普通审核员仍不能审自己的。所有者对自己条目使用一票权，标准盲审表单隐藏。
- 审核检查项改为「类型选择正确：笔记 / 试卷 / 课件」，不再写死「笔记」。
- 无课程名的资料统一归入 `general`（显示「未分类」），迁移 0005 插入课程行，避免 `/c/general` 404。

### 21.2 详情与交互

- 点赞改为乐观更新：点击立即改数字，失败回滚。
- 「来源」显示真实 GitHub Release 链接或链接上传的源 URL，不再显示来源类型文案。
- 链接条目在审核队列/后台显示「链接上传」，不再显示 0 B。
- Turnstile token 一次性：提交失败或重试会重建 widget；脚本加载失败可重试。

### 21.3 上传助手（software/）

- 三步界面：连接 GitHub → 准备仓库 → 选择文件并上传。
- 突出选择文件、复制下载链接、连接/仓库状态；SHA-256 只在后台计算并保留在 history.json。
- 右上角「使用说明」直接打开 `software/README.md`。
- 窗口 960×660，移动端站点顶栏改为导航横向滚动。

### 21.4 邮件可达性

- 增加 `Auto-Submitted: auto-generated`、`X-Auto-Response-Suppress`、`X-Entity-Ref-ID`；`Reply-To` 曾指向站点所有者，2026-11-28 已移除（见 §39）。
- 登录页与邮件正文提示检查垃圾箱/加入白名单。
- DNS 侧建议见 OPERATIONS 3.10：DMARC rua、独立发信子域、预热、学校白名单。

---

## 22. 2026-11-27 v4.0（用户前端改动 + 上传助手收紧）

### 22.1 用户手动前端改动（保留）

- 首页：保留「一灯燃百千灯…——《维摩诘经》」出处；移除「最新」列表与游客聚合摘要，只保留搜索与公告。
- 审核详情：移除「统一测试」提示，只保留四项检查。
- 只清理不再使用的 import / 请求，不回退用户的删减。

### 22.2 上传助手

- 主界面去掉大进度条，上传进度只放在底部状态栏；上传、高级设置、去提交页按钮分行，减少拥挤。
- 高级设置默认值：版本名 `v1.0`、GitHub 标题「传灯文件上传」、文件名 = 用户选择的原文件名（中文/空格保留）。
- 文件名校验不再强制 ASCII；仍禁止斜杠、控制字符、`..` 和结尾点/空格。GitHub 若报错再引导用户改英文。
- 说明文档、站内帮助截图同步更新。

---

## 23. 2026-11-27 品牌色与上传记录管理

- 左上角火焰 logo 使用红色主题变量：纸白 #d32f2f、护眼 #b23a2f、夜间 #ff5a52；favicon 同步。
- 上传助手历史记录增加「传灯提交」列：已提交 / 未提交（是否已经提交到传灯网站），新记录默认未提交，可手动切换并写回 history.json。
- 历史记录支持删除；删除只移除本机记录，不调用 GitHub 删除资产。\n- 「上传到 GitHub」按钮在窗口右侧，位于「去传灯提交页」正上方。

---

## 24. 2026-11-27 上传助手分发

- 以 PyInstaller `--onefile --windowed` 打包为 `传灯上传助手.exe`，图标使用站点图标；同目录附 `使用说明.md`。
- 使用说明改为最终用户版，不再包含 Python、cmd、PAT 创建步骤；PAT 由另一份文档负责。
- exe 未签名，首次运行会被 SmartScreen 提示，说明中已写明处理方式。
- 构建产物放在 `software/release/`，不提交；源码与 cmd 启动器仍保留用于开发。

---

## 25. 2026-11-27 页脚、主页与下载计数

- 页脚：`#root` 使用 `min-height:100vh` 的纵向 flex，`.main` 可增长，`.footer` 用 `margin-top:auto` 贴底；短页面不再出现页脚下方空白。
- 主页：只保留搜索与公告，不请求 `/api/materials?size=6`，不渲染最新上传列表。
- 下载计数：所有登录用户（含提交者本人）按 `(submission_id, user_id)` 去重计一次；详情返回 `downloaded_by_me`，点击下载先乐观 +1，1.6 秒后回读。

---

## 26. 2026-11-27 上传助手批量上传

- 「选择文件」改为多选（最多 50 个），列表展示每个文件的大小与准备状态。
- 所有文件按顺序流式计算 SHA-256；全部就绪后才允许上传。
- 上传时共用一个 Release（版本名/Tag、GitHub 标题），逐个资产上传；每个文件默认使用原文件名，批量中若重名则提前报错。
- 每个成功文件写一条上传记录；成功后从队列移除；失败文件保留，可重试，不中断整批。
- 单文件仍可通过高级设置改文件名；批量时文件名固定为各自原文件名。

---

## 27. 2026-11-27 下载额度

- 基础额度：每日 16、每月 150，按北京时间重置。
- 上传奖励：按当前已发布资料数计算，每份每日 +2（上限 +20）、每月 +5（上限 +50）。
- 管理员可在「用户与角色」中为单个用户设置每日/每月手动额度；留空恢复自动值。
- `download_events` 记录每次成功下载，用于额度；`material_downloads` 仍用于「同一用户对同一资料只计一次下载量」。
- 下载接口支持 `format=json` 返回目标链接与最新额度；额度耗尽返回 429 `DOWNLOAD_LIMIT`。详情页展示剩余额度并禁用已耗尽按钮。

---

## 28. 2026-11-27 条目元数据编辑

- 审核详情与后台条目管理支持修改标题、类型、课程、学院、系别、标签、简介、预览图。
- 待审条目编辑后作废已有审核票、清除仲裁并重新排队；已发布/已下架条目只更新信息。
- 修改非本人条目时给上传者发定向站内信息；消息表新增 `recipient_id`，NULL 为全站广播。
- 所有修改写 `edit_metadata` 审计。

---

## 29. 2026-11-27 建议入口与测试账号

- 全站右下角固定「提建议」入口；登录用户提交到 `suggestions` 表，后台「意见建议」可读/标记已读。
- 未登录或想直接联系时展示站长 QQ 2697911980。
- 4 个预置测试账号存 salted SHA-256 哈希，通过 `/api/auth/password` 登录；入口为 `/login?mode=password`，普通登录页不展示（2026-11-27 起密码登录入口已放到普通登录页，见 §36）。
- 教师授权后台 UI 删除；白名单表与 API 保留，避免破坏既有 `teacher_slides` 的 INV-11 校验。

---

## 30. 2026-11-27 首页公告与上传助手下载

- 首页公告从“最新站内信息”中解耦，改为 `site_settings.home_announcement`；后台 owner-only「首页公告」编辑。
- 公告公开读取，访客可见；保存/清空写审计。
- 上传助手 zip 作为静态资源放在 `web/public/downloads/chuandeng-uploader.zip`，由 Workers Static Assets 直接提供；不写入 D1。

---

## 31. 2026-11-27 上传助手文件名改为时间戳

- GitHub Release 资产名对中文不友好，上传助手不再默认使用原文件名。
- 单个文件：上传开始时取当前时间 `YYYYMMDD-HHMMSS`，保留原扩展名，例如 `20261127-201830.pdf`。
- 批量：同一时间戳追加 `-1`、`-2`，例如 `20261127-201830-1.pdf`，不会重名。
- 高级设置不再要求先选文件，去掉文件名输入，只保留版本名与 GitHub 标题；文件名规则直接展示。

---

## 32. 2026-11-27 上传助手下载链接管理

- 新增 `site_settings.uploader_download_url`；未设置时使用 `/downloads/chuandeng-uploader.zip`。
- 后台 owner-only「上传助手」页面编辑链接，支持 http(s) 外链或 `/` 开头的站内路径；恢复默认会删除该设置。
- 上传页通过公开 `GET /api/uploader` 渲染下载地址，避免把链接写死在前端。

---

## 33. 2026-11-27 学号脱敏

- 学号位于邮箱 local-part；所有界面统一用 `maskEmail` 显示为 `***@域名`。
- 覆盖 publicUser、后台用户列表、答题记录、意见建议、审计 payload；默认昵称回退为「同学」。
- 建议表单联系方式不再显示或预填用户邮箱；学号仍仅服务端保存。

---

## 34. 2026-11-27 每日链接提交额度

- 默认 100 条/天，按北京时间 0 点重置；单批上限 100。
- 额度存 `site_settings.daily_link_limit`，owner-only「提交额度」页面可改（1–1000）或恢复默认。
- 提交时统计当天 `content_kind='link'` 的 submissions；不足返回 `LINK_LIMIT`。旧 KV 的 5 批/天限制删除。

---

## 35. 2026-11-27 下载额度停用与合集类型

- 下载额度默认关闭；owner-only「下载额度」页面一键启停。关闭时不限流、不写 `download_events`；接口和按用户覆盖保留。
- 新增 `collection`（合集）类型；上传、检索、榜单、课程页、审核与后台通过 `MATERIAL_TYPES` 自动增加该类型。
- `0011_collection_type.sql` 在保留数据/索引/trigger 的前提下重建 submissions 表，扩展 material_type CHECK。

---

## 36. 2026-11-27 密码登录与登录页邮箱入口

- 登录页顶部增加「验证码登录 / 密码登录」切换，并常驻小字提示学生邮箱入口 `https://mail.stu.xmu.edu.cn/`。
- 首次登录仍必须用邮箱验证码：账号只有在登录后才能在「我的」设置密码；没有 `password_hash` 的账号密码登录必然失败。
- `POST /api/me/password`：`{current_password?, new_password}`，长度 8–72 位。
- 用验证码登录的会话（`SessionData.method='code'`）可免当前密码重设，作为忘记密码的兜底；用密码登录的会话必须提供当前密码。
- `publicUser` 增加 `has_password`；会话新增 `method` 字段。
- 密码用 PBKDF2-SHA256（100000 次、16 字节随机盐）保存；预置测试账号的 salted SHA-256 继续兼容。
- 审计 `password_set` / `password_changed`（不含密码本身）；设置密码限流 10 次/10 分钟，密码登录沿用 5 次失败锁 30 分钟。
- 密码登录失败不区分「账号不存在」与「还没设置密码」，避免被用来枚举账号。

---

## 37. 2026-11-28 验证码帮助弹窗、多行链接与上传记录批量复制

- 登录页新增「没收到验证码？」小按钮，弹窗说明发送延迟、垃圾邮件与白名单，并展示两张邮箱截图（`web/public/help/mail-spam-folder.png`、`web/public/help/mail-whitelist.png`）。
- 通用 `Modal` 从 `web/src/pages/AdminParts.tsx` 移到 `web/src/ui.tsx`，新增右上角关闭按钮与 Esc 关闭，所有弹窗共用。
- 上传页改为单个多行方框：一行一个链接，最多 100 个；同一行多个链接、非 http(s)、含空格时逐行提示「链接格式有误」，解析逻辑在 `web/src/lib/link-input.ts`。
- 上传助手「上传记录」列名 `传灯提交` 改为 `标记`，值改为 `已标记 / 未标记`（新记录默认未标记；history.json 字段 `submitted_to_site` 保持不变以兼容旧记录）。
- 上传助手新增「批量复制」按钮：打开记录窗口，支持复制全部 / 选中 / 未标记链接，剪贴板内容一行一个，可直接粘贴到上传页。
- 帮助文档、提交须知、站内帮助与上传助手使用说明同步更新。

---

## 38. 2026-11-28 验证码提示时机、头像上限与下载框文案

- 「没收到验证码？」按钮改为验证码发送后才出现，发送前不显示（避免被当成「先点这里」）。
- 头像上限从 200KB 放宽到 800KB，前后端一起改，仍存 KV；预览图仍是 600KB。
- 资料详情页下载框去掉「每次成功下载都会占用一次额度；同一资料只计一次下载量。」和「来源：域名」两行；来源仍在详情信息区展示。

---

## 39. 2026-11-28 隐私加固、答题提示与题库修正

- 邮件不再设置 `Reply-To`：移除 `MAIL_REPLY_TO` 配置、`Env` 字段与 `email.ts` 中的硬编码个人邮箱；权利回执与下架通知改为引导到站内 `/rights` 与「提建议」。
- 审核详情不再向审核员返回/显示提交者 IP（`declared_ip` 仍存 D1，后台 admin-only 详情可查）。
- 答题未通过时页面显示得分与「回去对照提交须知」的提示；不透露具体哪题错，避免试答案。
- 题库第二题「下面说法错误的是：」的 `correct_index` 修正为「网站可以收集正在被售卖的资料…」一项，排序从 0/0 改为 0/1。
- 管理端删除选项时同步修正正确答案下标（`web/src/lib/quiz-form.ts`），避免删除正确项前面的选项后答案错位。
- `.tmp/` 中的生产库导出与带个人浏览器的整屏截图已清理；源码仓库暂无 remote，若公开需先重写 git 历史。
- 密码 PBKDF2 迭代从 210000 降到 100000：线上 Worker 在 150000 次以上会校验失败（2026-11-28 用真实账号复现）；100000 次实测可登录。

---

## 40. 2026-11-28 上传页改为逐链接方框 + 批量上传

- 上传页恢复「一个方框一个链接」：每个链接方框后紧跟自己的标题方框，标题必填。
- 新增「批量上传」：弹窗里一行一个链接，确定后为每一行生成一个链接框，标题逐个填写。
- 课程、类型、学院、系别、简介、预览图对这一批链接统一生效；提交时每个链接带自己的 `title` 调用 `/api/submissions/links`。
- 上一版「单个多行方框」的交互（§37）作废；`link-input.ts` 的逐行解析保留给批量上传弹窗使用。
- 空状态里的「灯」改用 SVG `LampMark` 居中，修复字符基线导致的偏移。

---

## 41. 2026-11-28 上传助手：本次上传内容 / 历史上传记录

- 底部板块改名「本次上传内容」，只显示刚完成的那次上传生成的记录，不再混入历史记录。
- 大按钮「复制下载链接」改为复制本次全部链接（一行一个）；双击或「复制链接」仍只复制选中单条。
- 「批量复制」改名「历史上传记录」，打开本机全部历史记录窗口；窗口只保留复制全部 / 复制选中。
- 删除「标记」功能：移除列、按钮、以及 `submitted_to_site` 字段；加载旧 history.json 时顺手清掉该字段。
- 上传开始时清空「本次上传内容」，上传成功的文件同时写入 history.json 与本次列表。

---

## 42. 2026-11-28 找资料学院筛选、移除学期与未分类、已发布条目动作

- 「找资料」增加学院下拉（与上传页共用 `web/src/lib/colleges.ts`），`GET /api/materials` 支持 `college` 精确筛选。
- 每份资料不再显示「上传学期」：前端移除所有 `termLabel` 展示，公开的 `MaterialListItem` / `MaterialDetail` / `RankItem` 与 `/api/rankings` 不再返回 `term`；DB 的 `submissions.term` 仅保留给 GitHub tag/资产名生成，不再进入公开接口。
- 没有课程名的资料（内部 `general`）不再显示「未分类」：`courseLabel` 对 `general` 返回空串，详情不再渲染课程链接，搜索/榜单/我的/审核都跳过空课程；MetadataEditor 提示改为「留空则不在资料页显示课程」。
- 条目管理：已发布条目右侧只保留「编辑信息 / 改状态」，不再显示站点所有者的一票通过 / 一票否决；一票按钮只对非发布状态出现。

---

## 43. 2026-11-28 榜单院榜学院修复、搜索学院匹配与排序

- 院榜学院下拉为空的根因：排行榜 `colleges` 聚合把 API 类型 `collection` 直接绑进 `material_type`，而数据库存的是 `textbook_notes`；已统一改用 `materialTypeToDb(type)`。院榜下拉补上「全部学院」选项。
- 找资料搜索框占位改为「资料名/学院」；`q` 同时匹配 `title` 与 `college`（保留课程/教师/标签匹配）。
- 排序增加「下载量 / 点赞量」：`sort=downloads` 按 `download_count DESC`，`sort=likes` 按 `like_count DESC`，并以发布时间倒序作次序。

---

## 44. 2026-11-29 上传助手：批量上限 500 与限流自动重试

- 上传助手「选择文件」上限从 50 提到 500（`MAX_BATCH_FILES`）；超出部分在提示里写明「一次最多 500 个文件」。
- 文件列表改为逐行刷新：单个文件算完 SHA-256 只更新自己那一行（`_update_file_row`），500 个文件时不再每次整表重建。
- 批量上传成功后历史记录一次性写入并只刷新一次表格（`_add_history_records`），避免 500 条记录逐个重建 Treeview、逐个写 `history.json`。
- GitHub 对「创建内容」有速率限制（约每分钟 80 次）：`upload_release_asset` 命中 403/429 限流时，按 `Retry-After` 或 `X-RateLimit-Reset` 计算等待时间（单次最多 120 秒、最多 5 次尝试）后自动重试；等待期间底部状态栏显示「GitHub 限流，等 N 秒后自动重试」。
- 等待超过 120 秒、重试次数用完，或并非限流（401/403 权限、404、422）时仍按单个文件失败处理，失败文件留在列表里，可再点一次「上传到 GitHub」续传。
- 网站提交侧未改：每批 100 个链接、每日默认 100 个（由站点所有者自行调整）。

---

## 45. 2026-11-29 上传助手一键预填上传页

- 上传页新增 `#fill=` 预填入口：`web/src/main.tsx` 启动时接住 hash（`j:` 明文或 `z:` deflate-raw 压缩的 base64url JSON，结构 `{"v":1,"rows":[[url,title],…]}`），把数据记进内存并清掉地址栏里的长串；`Upload` 在登录后取一次，只填「链接」和「标题」，类型、课程等资料信息保持默认（`lecture_notes` / 空）。
- 预填不经过服务器、不写数据库：payload 在 URL hash 里，页面加载后即从地址栏移除。即使被登录页拦一次，登录完回到上传页仍能拿到数据（内存里的 pending 只被取一次）。
- 预填行与手填走同一套校验：链接必须 http(s)、无空格、有域名，标题截到 120 字；超过每批 100 条的部分丢弃，并在页面上提示「另有 N 条没有填入」。
- 上传助手主按钮改为「跳转到上传页并帮你填好链接和标题」：把「本次上传内容」整理成链接+标题后压缩进 URL hash，用系统浏览器打开。浏览器路径从 App Paths 与常见安装路径里找 Edge/Chrome/Firefox，用 `subprocess` 传 URL，避开 ShellExecute 的长度限制（500 条压缩后约 4KB）。
- 历史上传记录窗口新增「跳转至上传页，并填写好链接和标题」：选中记录就填选中，未选中时先确认再填全部。
- 标题由文件名生成：去扩展名，去学号/姓名前缀、`(Z-Library)`、下载序号 `9_`、重复后缀 `(1)(2)`；同批重名时按扩展名标「（Word）」「（Markdown）」等，否则加序号；统一截到 120 字。
- 仓库自带的 `LICENSE`、`README` 等说明文件不是学习资料，填上传页时自动跳过。
- 站点代码更新后需要重新构建并部署，上传助手的按钮才会真正填上内容；未部署时只会打开普通上传页。
