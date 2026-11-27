-- 0004：类型收敛为 笔记/试卷/课件、站内信息、失效反馈
-- 内部仍复用原枚举值：lecture_notes=笔记，exam_notes=试卷，teacher_slides=课件

UPDATE submissions SET material_type = 'lecture_notes' WHERE material_type = 'textbook_notes';

-- 站内信息：站点所有者发给全站用户的通知
CREATE TABLE messages (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_messages_created ON messages(created_at DESC);

CREATE TABLE message_reads (
  message_id TEXT NOT NULL REFERENCES messages(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  read_at    INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX idx_message_reads_user ON message_reads(user_id, read_at DESC);

-- 失效链接反馈：同一用户同一资料只记一次
CREATE TABLE broken_reports (
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (submission_id, user_id)
);

CREATE INDEX idx_broken_submission ON broken_reports(submission_id);
