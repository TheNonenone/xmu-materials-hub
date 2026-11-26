-- 传灯 / Lampada · D1 初始化迁移
-- 依据 DESIGN.md §7.2 DDL；DECISIONS.md 记录了对 DDL 的增补。
-- INV-5 / INV-9 / INV-10 落在这份文件里，改动前先读 AGENTS.md §1。

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  edu_email     TEXT NOT NULL UNIQUE,
  student_id    TEXT NOT NULL,
  github_login  TEXT,
  enroll_year   INTEGER,
  college_code  TEXT,
  role          TEXT NOT NULL DEFAULT 'student'
                CHECK (role IN ('student','reviewer','admin')),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','suspended')),
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE courses (
  code       TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  college    TEXT,
  aliases    TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE teacher_whitelist (
  id            TEXT PRIMARY KEY,
  course_code   TEXT NOT NULL,
  teacher_name  TEXT NOT NULL,
  evidence_url  TEXT,
  evidence_note TEXT,
  granted_by    TEXT REFERENCES users(id),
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

  repo_owner    TEXT NOT NULL,
  repo_name     TEXT NOT NULL,
  tag           TEXT NOT NULL,
  asset_id      INTEGER,
  asset_name    TEXT NOT NULL,
  asset_size    INTEGER NOT NULL,
  sha256        TEXT NOT NULL,
  download_url  TEXT NOT NULL,

  title         TEXT NOT NULL,
  description   TEXT,
  course_code   TEXT NOT NULL,
  course_name   TEXT,
  teacher       TEXT,
  term          TEXT NOT NULL,
  material_type TEXT NOT NULL
                CHECK (material_type IN ('lecture_notes','textbook_notes','exam_notes','teacher_slides')),
  quoted_sources TEXT,
  tags          TEXT,

  source_type   TEXT NOT NULL
                CHECK (source_type IN ('self_authored','public_license','teacher_authorized','third_party_permission')),
  evidence_url  TEXT,
  license_declared INTEGER NOT NULL DEFAULT 0,
  declared_at   INTEGER NOT NULL,
  declared_ip   TEXT NOT NULL,

  claim_token   TEXT,
  claimed_at    INTEGER,

  review_deadline INTEGER,

  -- 增补：一过一拒进仲裁的标记（DESIGN §8.2）
  needs_arbitration INTEGER NOT NULL DEFAULT 0,
  arbitrated_at     INTEGER,
  arbitrated_by     TEXT,

  -- 增补：M4 要求校验结果落库（AGENTS §6 M4）
  verify_warnings TEXT,
  verify_mocked   INTEGER NOT NULL DEFAULT 0,
  verified_at     INTEGER,

  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  published_at  INTEGER,

  UNIQUE (repo_owner, repo_name, tag, asset_name)
);

CREATE UNIQUE INDEX idx_sub_sha256 ON submissions(sha256);
CREATE INDEX idx_sub_status      ON submissions(status, created_at);
CREATE INDEX idx_sub_published   ON submissions(status, published_at DESC);
CREATE INDEX idx_sub_course      ON submissions(course_code, status);
CREATE INDEX idx_sub_submitter   ON submissions(submitter_id);
CREATE INDEX idx_sub_term        ON submissions(term);
CREATE INDEX idx_sub_arbitration ON submissions(needs_arbitration, status);

CREATE TABLE reviews (
  id           TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  reviewer_id   TEXT NOT NULL REFERENCES users(id),
  decision      TEXT NOT NULL CHECK (decision IN ('approve','reject')),
  reason_codes  TEXT,
  notes         TEXT,
  suggested_category TEXT,
  created_at    INTEGER NOT NULL,
  UNIQUE (submission_id, reviewer_id)
);

CREATE INDEX idx_rev_submission ON reviews(submission_id);

-- INV-10：提交者不能审自己的条目。服务端已拦，这里库层兜底。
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
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  payload     TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX idx_audit_target ON audit_log(target_type, target_id);
CREATE INDEX idx_audit_actor  ON audit_log(actor_id, created_at DESC);
CREATE INDEX idx_audit_created ON audit_log(created_at DESC);

-- 增补：purpose 进主键，登录验证码与投诉查询验证码互不覆盖（DECISIONS.md）
CREATE TABLE email_codes (
  email      TEXT NOT NULL,
  purpose    TEXT NOT NULL DEFAULT 'login',
  code_hash  TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (email, purpose)
);

CREATE TABLE blocklist (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('source','account','keyword')),
  value      TEXT NOT NULL,
  note       TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, value)
);

CREATE TABLE rights_claims (
  id            TEXT PRIMARY KEY,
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
  strikes         INTEGER NOT NULL DEFAULT 0,
  suspended_until INTEGER,
  banned          INTEGER NOT NULL DEFAULT 0,
  updated_at      INTEGER NOT NULL
);

-- 增补：工单号等自增序号，避免 COUNT(*) 取号在并发下重复（DECISIONS.md）
CREATE TABLE counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
