-- 0016：学院从单值扩展为“可能学院”多值。
-- college 继续保存第一个可能学院（兼容旧客户端/旧接口/课程归属），
-- colleges 保存完整 JSON 数组。旧行按原 college 回填为单元素数组。
-- 查询层对 colleges 为空的历史/部分写入行仍回退到 college，迁移期间可平滑读取。
ALTER TABLE submissions ADD COLUMN colleges TEXT;

UPDATE submissions
SET colleges = json_array(college)
WHERE college IS NOT NULL AND trim(college) != '';
