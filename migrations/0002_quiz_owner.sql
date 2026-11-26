-- 0002：临时身份（答题转正）、owner 身份、题库
-- 只做增补，不改动 INV 相关字段。

-- 最高权限者：拥有管理员权限，并额外拥有一票通过 / 一票否决权。
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0;

-- 临时身份：新注册用户为 1，必须通过入门答题才转正（0）。
-- 单独用一列而不是动 status 的 CHECK，避免重建 users 表。
ALTER TABLE users ADD COLUMN probation INTEGER NOT NULL DEFAULT 1;

-- 迁移前就存在的账号（目前还没有线上数据）视为已转正，避免升级后把老用户锁住。
UPDATE users SET probation = 0;

CREATE TABLE quiz_questions (
  id            TEXT PRIMARY KEY,
  question      TEXT NOT NULL,
  options       TEXT NOT NULL,             -- JSON 数组，2–6 项
  correct_index INTEGER NOT NULL,          -- 0 基
  explanation   TEXT,                      -- 答错后展示的说明（可选）
  position      INTEGER NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  CHECK (correct_index >= 0)
);

CREATE INDEX idx_quiz_active ON quiz_questions(active, position);

CREATE TABLE quiz_attempts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  answers    TEXT NOT NULL,                -- JSON 数组
  score      INTEGER NOT NULL,
  total      INTEGER NOT NULL,
  passed     INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_quiz_attempt_user ON quiz_attempts(user_id, created_at DESC);
