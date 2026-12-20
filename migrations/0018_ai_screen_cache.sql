-- AI 智筛共享缓存：同一规范化查询 + 硬筛选只保留最近一次成功结果（主键冲突时覆盖，不保存历史版本）。
-- matches_json 仅保存白名单资料的 id 与清洗后的简短依据；读取时按当前仍已发布的资料回填卡片。
CREATE TABLE IF NOT EXISTS ai_screen_cache (
  cache_key TEXT PRIMARY KEY,
  query_text TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  matches_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  eligible INTEGER NOT NULL,
  recalled INTEGER NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  generated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_screen_cache_generated_at ON ai_screen_cache(generated_at);
