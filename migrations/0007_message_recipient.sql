-- 0007：站内信息支持定向通知（NULL = 全站广播）
ALTER TABLE messages ADD COLUMN recipient_id TEXT;

CREATE INDEX idx_messages_recipient ON messages(recipient_id, created_at DESC);
