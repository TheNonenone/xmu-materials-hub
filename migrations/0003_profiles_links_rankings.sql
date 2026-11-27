-- 0003：用户资料、链接式上传、下载/点赞与榜单
-- 只增补，不删除任何 INV 相关字段。

ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN avatar TEXT;

-- github = 老的四步 GitHub Release 上传；link = 直接填文件链接（支持批量）
ALTER TABLE submissions ADD COLUMN content_kind TEXT NOT NULL DEFAULT 'github';
ALTER TABLE submissions ADD COLUMN source_url TEXT;
ALTER TABLE submissions ADD COLUMN college TEXT;
ALTER TABLE submissions ADD COLUMN department TEXT;
ALTER TABLE submissions ADD COLUMN preview_url TEXT;
ALTER TABLE submissions ADD COLUMN download_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN batch_id TEXT;

UPDATE submissions SET source_url = download_url WHERE source_url IS NULL;
UPDATE submissions
SET college = (SELECT c.college FROM courses c WHERE c.code = submissions.course_code)
WHERE college IS NULL;

-- 下载去重：同一用户对同一份资料只记一次
CREATE TABLE material_downloads (
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (submission_id, user_id)
);

CREATE INDEX idx_dl_submission ON material_downloads(submission_id);
CREATE INDEX idx_dl_user ON material_downloads(user_id, created_at DESC);

CREATE TABLE material_likes (
  submission_id TEXT NOT NULL REFERENCES submissions(id),
  user_id       TEXT NOT NULL REFERENCES users(id),
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (submission_id, user_id)
);

CREATE INDEX idx_like_submission ON material_likes(submission_id);
CREATE INDEX idx_like_user ON material_likes(user_id, created_at DESC);

CREATE INDEX idx_sub_college ON submissions(college, status);
CREATE INDEX idx_sub_downloads ON submissions(download_count DESC);
CREATE INDEX idx_sub_likes ON submissions(like_count DESC);
