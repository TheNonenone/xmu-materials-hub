-- 0013：链接形式（Release / 仓库首页 / 其他直链）。
-- 与资料类型分开：笔记/试卷/课件/合集仍是内容类型，link_form 只描述链接形态。
ALTER TABLE submissions ADD COLUMN link_form TEXT;

-- 站内文件提交都是 GitHub Release 资产
UPDATE submissions SET link_form = 'release' WHERE content_kind = 'github';

-- GitHub Release 页面或资产地址
UPDATE submissions
SET link_form = 'release'
WHERE content_kind = 'link'
  AND link_form IS NULL
  AND download_url LIKE '%github.com%/releases/%';

-- 恰好是 github.com/{owner}/{repo}（仓库首页）
UPDATE submissions
SET link_form = 'repo'
WHERE content_kind = 'link'
  AND link_form IS NULL
  AND instr(download_url, 'github.com/') > 0
  AND (
    length(substr(rtrim(download_url, '/'), instr(download_url, 'github.com/') + 11)) -
    length(replace(substr(rtrim(download_url, '/'), instr(download_url, 'github.com/') + 11), '/', ''))
  ) = 1;

-- 其余链接（网盘、普通 PDF、raw 文件等）都算其他直链
UPDATE submissions SET link_form = 'direct' WHERE link_form IS NULL;

CREATE INDEX IF NOT EXISTS idx_submissions_link_form ON submissions(link_form);
