-- 0008：测试账号密码登录 + 意见建议
ALTER TABLE users ADD COLUMN password_hash TEXT;

CREATE TABLE suggestions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  content    TEXT NOT NULL,
  contact    TEXT,
  status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read')),
  created_at INTEGER NOT NULL,
  handled_at INTEGER,
  handled_by TEXT REFERENCES users(id)
);

CREATE INDEX idx_suggestions_created ON suggestions(created_at DESC);
CREATE INDEX idx_suggestions_status ON suggestions(status, created_at DESC);

-- 四个内部测试账号：只存 PBKDF2 哈希；不参与邮箱验证码登录。
-- 密码不在仓库中保存，仅在交付说明里给站长。
INSERT INTO users
  (id, edu_email, student_id, github_login, enroll_year, college_code, role, status, is_owner, probation, created_at, last_login_at, password_hash)
VALUES
  ('cbd067c0-4cc0-433b-a87d-399206a6a99e', 't-phszxx9h963jtd9n@chuandeng.test', 'T3383699871', NULL, NULL, NULL, 'student', 'active', 0, 0, unixepoch(), NULL,
   'pbkdf2$210000$m+5hmiXDZKzoefX6OG1hvg==$pxvH5whxN6VRATtdLertT3uf1VY+ftvbQiTzKlZ63Q4='),
  ('135f06c3-8454-4dd1-a770-f09e440d2629', 't-hewu88mw8e274n6h@chuandeng.test', 'T2042726521', NULL, NULL, NULL, 'reviewer', 'active', 0, 0, unixepoch(), NULL,
   'pbkdf2$210000$O8nRBd8g90Fy4Zg5zLJClg==$7mw3fnPMfRAlC0PV/UfApViqRRbXJ84S2igc3wJfL/E='),
  ('a104b143-13b3-4ffc-85a7-cd94096cb5a9', 't-rcvudqmeyn7kwwq7@chuandeng.test', 'T6148705481', NULL, NULL, NULL, 'admin', 'active', 0, 0, unixepoch(), NULL,
   'pbkdf2$210000$he8aygjvpONNiJ+rGKZrUQ==$2EAvoeeOrs6qvAuD1DQO9cqQ29KYkYZvgoXpXlvYfeE='),
  ('acb90f8f-c22c-481a-869e-96cf6aed186a', 't-ftauzzsdzwdxy294@chuandeng.test', 'T2857687324', NULL, NULL, NULL, 'admin', 'active', 1, 0, unixepoch(), NULL,
   'pbkdf2$210000$7uHHkdGcgFZZSC3CX9iOEQ==$Gb6pKBAP624wNPE3hn/S2bZFmbs2NoObrmsHg77Kykw=');
