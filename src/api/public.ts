import type { ApiContext } from '../env';
import { json } from '../lib/http';
import { nowSec } from '../lib/time';
import type { PublicSummary } from '../../shared/types';
import { materialTypeFromDb } from '../db/map';

/**
 * 游客可见的聚合摘要（用户拍板的方案 B）：
 * 只有「课程 + 类型 + 数量」，没有标题、没有链接、没有提交者。
 */
export async function summary(c: ApiContext): Promise<Response> {
  const [courses, types, total] = await Promise.all([
    c.env.DB.prepare(
      `SELECT s.course_code AS code, c.name AS name, COUNT(*) AS count
       FROM submissions s LEFT JOIN courses c ON c.code = s.course_code
       WHERE s.status = 'published'
       GROUP BY s.course_code
       ORDER BY count DESC, s.course_code ASC
       LIMIT 60`,
    ).all<{ code: string; name: string | null; count: number }>(),
    c.env.DB.prepare(
      `SELECT material_type, COUNT(*) AS count
       FROM submissions WHERE status = 'published'
       GROUP BY material_type ORDER BY count DESC`,
    ).all<{ material_type: string; count: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'published'").first<{ n: number }>(),
  ]);

  const payload: PublicSummary = {
    total: total?.n ?? 0,
    courses: (courses.results ?? []).map((r) => ({ code: r.code, name: r.name, count: r.count })),
    types: (types.results ?? []).map((r) => ({
      material_type: materialTypeFromDb(r.material_type),
      count: r.count,
    })),
    generated_at: nowSec(),
  };
  // 聚合数据可以短缓存；条目本身仍然要登录
  return json(payload, 200, { 'cache-control': 'public, max-age=60' });
}
