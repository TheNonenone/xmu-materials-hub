-- 多路召回：已发布资料的公开画像语义向量缓存（由 Workers AI embedding 生成，按内容文本校验新鲜度）。
CREATE TABLE IF NOT EXISTS material_embeddings (
  submission_id TEXT NOT NULL,
  model TEXT NOT NULL,
  dims INTEGER NOT NULL,
  vector TEXT NOT NULL,
  content_text TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (submission_id, model)
);
CREATE INDEX IF NOT EXISTS idx_material_embeddings_model ON material_embeddings(model);

-- Worker AI 免费通道日预算：D1 原子预留，低于 Cloudflare 每日 10,000 Neurons 免费上限，避免任何超额花费。
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  day TEXT PRIMARY KEY,
  reserved_neurons INTEGER NOT NULL DEFAULT 0,
  spent_neurons INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
