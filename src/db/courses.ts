import type { CourseRow } from './types';
import { normalizeCourseCode } from '../../shared/naming';

export async function getCourse(db: D1Database, code: string): Promise<CourseRow | null> {
  return db.prepare('SELECT * FROM courses WHERE code = ?').bind(code).first<CourseRow>();
}

/**
 * 课程联想：代码精确 > 代码前缀 > 名称/别名包含。
 * 课程代码先按任意字符串处理（AGENTS §4），这里只做归一化，不猜格式。
 */
export async function searchCourses(db: D1Database, q: string, limit = 10): Promise<CourseRow[]> {
  const kw = q.trim();
  if (!kw) {
    const rows = await db.prepare('SELECT * FROM courses ORDER BY code LIMIT ?').bind(limit).all<CourseRow>();
    return rows.results ?? [];
  }
  const norm = normalizeCourseCode(kw);
  const like = `%${kw}%`;
  const prefix = `${norm}%`;
  const rows = await db
    .prepare(
      `SELECT * FROM courses
       WHERE code = ? OR code LIKE ? OR name LIKE ? OR aliases LIKE ?
       ORDER BY CASE WHEN code = ? THEN 0 WHEN code LIKE ? THEN 1 ELSE 2 END, code
       LIMIT ?`,
    )
    .bind(norm, prefix, like, like, norm, prefix, limit)
    .all<CourseRow>();
  return rows.results ?? [];
}

export async function ensureCourse(
  db: D1Database,
  code: string,
  name: string,
  college: string | null,
  now: number,
): Promise<void> {
  const existing = await getCourse(db, code);
  if (!existing) {
    await db
      .prepare('INSERT INTO courses (code, name, college, aliases, created_at) VALUES (?, ?, ?, NULL, ?)')
      .bind(code, name, college, now)
      .run();
    return;
  }
  // 课程名后来者补全：只有原值为空或与提交不同且提交非空时才更新，避免被随手写坏
  if (name && existing.name !== name) {
    await db.prepare('UPDATE courses SET name = ? WHERE code = ? AND (name IS NULL OR name = \'\')').bind(name, code).run();
  }
}

export async function countCourses(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM courses').first<{ n: number }>();
  return r?.n ?? 0;
}
