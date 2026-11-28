-- 0012：为已有用户补默认用户名 userN（按注册时间排序，第三个注册的人是 user3）。
-- 只补 display_name 为空的用户；已经有名字的用户保持原样。
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn
  FROM users
)
UPDATE users
SET display_name = 'user' || (
  SELECT ranked.rn FROM ranked WHERE ranked.id = users.id
)
WHERE display_name IS NULL OR TRIM(display_name) = '';
