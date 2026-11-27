-- 0011：新增「集合」类型。
-- SQLite/D1 无法安全地在线修改 submissions.material_type 的 CHECK；
-- 因此集合在数据库内部复用已停用的 textbook_notes 值，API/前端统一映射为 collection。
-- 不重建表，避免破坏 reviews/reports 等子表外键。
SELECT 1;
