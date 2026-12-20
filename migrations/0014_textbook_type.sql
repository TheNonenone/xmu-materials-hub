-- 0014：新增「教材」资料类型。
-- material_type 的 CHECK 是建表时写死的，必须重建 submissions 才能加入 textbook。
-- 使用标准重建流程：新表 → 复制数据 → 删旧表 → 改名；子表外键按名称继续指向 submissions。

-- 旧表重建期间先移除依赖 submissions 的 trigger，建完新表后原样恢复
DROP TRIGGER IF EXISTS trg_reviews_not_self;

CREATE TABLE submissions_new (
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
                CHECK (material_type IN ('lecture_notes','textbook_notes','exam_notes','teacher_slides','textbook')),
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

  needs_arbitration INTEGER NOT NULL DEFAULT 0,
  arbitrated_at     INTEGER,
  arbitrated_by     TEXT,

  verify_warnings TEXT,
  verify_mocked   INTEGER NOT NULL DEFAULT 0,
  verified_at     INTEGER,

  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  published_at  INTEGER,
  content_kind  TEXT NOT NULL DEFAULT 'github',
  source_url    TEXT,
  college       TEXT,
  department    TEXT,
  preview_url   TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  like_count    INTEGER NOT NULL DEFAULT 0,
  batch_id      TEXT,
  link_form     TEXT,

  UNIQUE (repo_owner, repo_name, tag, asset_name)
);

INSERT INTO submissions_new (
  id, submitter_id, status, repo_owner, repo_name, tag, asset_id, asset_name, asset_size, sha256, download_url,
  title, description, course_code, course_name, teacher, term, material_type, quoted_sources, tags,
  source_type, evidence_url, license_declared, declared_at, declared_ip, claim_token, claimed_at,
  review_deadline, needs_arbitration, arbitrated_at, arbitrated_by, verify_warnings, verify_mocked, verified_at,
  created_at, updated_at, published_at, content_kind, source_url, college, department, preview_url,
  download_count, like_count, batch_id, link_form
)
SELECT
  id, submitter_id, status, repo_owner, repo_name, tag, asset_id, asset_name, asset_size, sha256, download_url,
  title, description, course_code, course_name, teacher, term, material_type, quoted_sources, tags,
  source_type, evidence_url, license_declared, declared_at, declared_ip, claim_token, claimed_at,
  review_deadline, needs_arbitration, arbitrated_at, arbitrated_by, verify_warnings, verify_mocked, verified_at,
  created_at, updated_at, published_at, content_kind, source_url, college, department, preview_url,
  download_count, like_count, batch_id, link_form
FROM submissions;

-- 旧表被 8 个子表引用；先把子表数据暂存并清空，重建父表后再恢复。
-- 这样不需要关闭外键，也不会改动子表结构。
CREATE TABLE _bak_reviews AS SELECT * FROM reviews;
DELETE FROM reviews;
CREATE TABLE _bak_reports AS SELECT * FROM reports;
DELETE FROM reports;
CREATE TABLE _bak_link_checks AS SELECT * FROM link_checks;
DELETE FROM link_checks;
CREATE TABLE _bak_rights_claims AS SELECT * FROM rights_claims;
DELETE FROM rights_claims;
CREATE TABLE _bak_material_downloads AS SELECT * FROM material_downloads;
DELETE FROM material_downloads;
CREATE TABLE _bak_material_likes AS SELECT * FROM material_likes;
DELETE FROM material_likes;
CREATE TABLE _bak_broken_reports AS SELECT * FROM broken_reports;
DELETE FROM broken_reports;
CREATE TABLE _bak_download_events AS SELECT * FROM download_events;
DELETE FROM download_events;

DROP TABLE submissions;
ALTER TABLE submissions_new RENAME TO submissions;

INSERT INTO reviews SELECT * FROM _bak_reviews;
DROP TABLE _bak_reviews;
INSERT INTO reports SELECT * FROM _bak_reports;
DROP TABLE _bak_reports;
INSERT INTO link_checks SELECT * FROM _bak_link_checks;
DROP TABLE _bak_link_checks;
INSERT INTO rights_claims SELECT * FROM _bak_rights_claims;
DROP TABLE _bak_rights_claims;
INSERT INTO material_downloads SELECT * FROM _bak_material_downloads;
DROP TABLE _bak_material_downloads;
INSERT INTO material_likes SELECT * FROM _bak_material_likes;
DROP TABLE _bak_material_likes;
INSERT INTO broken_reports SELECT * FROM _bak_broken_reports;
DROP TABLE _bak_broken_reports;
INSERT INTO download_events SELECT * FROM _bak_download_events;
DROP TABLE _bak_download_events;

CREATE UNIQUE INDEX idx_sub_sha256 ON submissions(sha256);
CREATE INDEX idx_sub_status ON submissions(status, created_at);
CREATE INDEX idx_sub_published ON submissions(status, published_at DESC);
CREATE INDEX idx_sub_course ON submissions(course_code, status);
CREATE INDEX idx_sub_submitter ON submissions(submitter_id);
CREATE INDEX idx_sub_term ON submissions(term);
CREATE INDEX idx_sub_arbitration ON submissions(needs_arbitration, status);
CREATE INDEX idx_sub_college ON submissions(college, status);
CREATE INDEX idx_sub_downloads ON submissions(download_count DESC);
CREATE INDEX idx_sub_likes ON submissions(like_count DESC);
CREATE INDEX idx_submissions_link_form ON submissions(link_form);

CREATE TRIGGER trg_reviews_not_self
BEFORE INSERT ON reviews
FOR EACH ROW
WHEN (SELECT submitter_id FROM submissions WHERE id = NEW.submission_id) = NEW.reviewer_id
BEGIN
  SELECT RAISE(ABORT, 'submitter cannot review own submission');
END;
