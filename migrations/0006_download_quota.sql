-- 0006：下载额度（每日/每月）+ 管理员覆盖 + 下载事件流水
ALTER TABLE users ADD COLUMN quota_daily_limit INTEGER;
ALTER TABLE users ADD COLUMN quota_monthly_limit INTEGER;

CREATE TABLE download_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL REFERENCES users(id),
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  created_at    INTEGER NOT NULL
);

CREATE INDEX idx_download_events_user_time ON download_events(user_id, created_at);
