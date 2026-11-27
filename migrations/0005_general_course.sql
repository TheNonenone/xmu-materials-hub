-- 0005：无课程名的资料归入「未分类」，避免 /c/general 404
INSERT OR IGNORE INTO courses (code, name, college, aliases, created_at)
VALUES ('general', '未分类', NULL, NULL, CAST(strftime('%s', 'now') AS INTEGER));
