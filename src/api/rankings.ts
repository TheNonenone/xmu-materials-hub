import type { ApiContext } from '../env';
import { json } from '../lib/http';
import { MATERIAL_TYPE_VALUES, type MaterialType, type RankItem, type RankingResponse } from '../../shared/types';
import { materialTypeFromDb, materialTypeToDb } from '../db/map';

/**
 * 排行榜：下载榜 / 点赞榜，总榜 / 院榜，并按 笔记 / 试卷 / 课件 分类。
 * 公开可读（只给标题与计数，不给下载链接，下载仍要登录）。
 */
export async function rankings(c: ApiContext): Promise<Response> {
  const q = c.url.searchParams;
  const metric: RankingResponse['metric'] = q.get('metric') === 'likes' ? 'likes' : 'downloads';
  const scope: RankingResponse['scope'] = q.get('scope') === 'college' ? 'college' : 'all';
  const typeParam = q.get('type') ?? 'lecture_notes';
  const type = (MATERIAL_TYPE_VALUES as readonly string[]).includes(typeParam)
    ? (typeParam as MaterialType)
    : 'lecture_notes';
  const college = (q.get('college') ?? '').trim().slice(0, 60);
  const orderCol = metric === 'likes' ? 's.like_count' : 's.download_count';
  const dbType = materialTypeToDb(type);

  const where: string[] = ["s.status = 'published'", 's.material_type = ?'];
  const binds: unknown[] = [dbType];
  if (scope === 'college' && college) {
    where.push('s.college = ?');
    binds.push(college);
  }

  const rows = await c.env.DB.prepare(
    `SELECT s.id, s.title, s.course_code, s.course_name, s.teacher, s.material_type,
            s.college, s.preview_url, s.download_count, s.like_count,
            u.display_name AS submitter_name, u.github_login AS submitter_github
     FROM submissions s JOIN users u ON u.id = s.submitter_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderCol} DESC, s.published_at DESC
     LIMIT 50`,
  )
    .bind(...binds)
    .all<{
      id: string;
      title: string;
      course_code: string;
      course_name: string | null;
      teacher: string | null;
      material_type: string;
      college: string | null;
      preview_url: string | null;
      download_count: number;
      like_count: number;
      submitter_name: string | null;
      submitter_github: string | null;
    }>();

  const colleges = await c.env.DB.prepare(
    `SELECT college, SUM(${orderCol}) AS total, COUNT(*) AS count
     FROM submissions s
     WHERE s.status = 'published' AND s.material_type = ? AND s.college IS NOT NULL AND s.college != ''
     GROUP BY s.college
     ORDER BY total DESC, count DESC
     LIMIT 30`,
  )
    .bind(dbType)
    .all<{ college: string; total: number; count: number }>();

  // 各分类的已发布数量：前端用于页签角标和自动落到非空分类
  const countWhere = ["status = 'published'"];
  const countBinds: unknown[] = [];
  if (scope === 'college' && college) {
    countWhere.push('college = ?');
    countBinds.push(college);
  }
  const typeCountRows = await c.env.DB.prepare(
    `SELECT material_type, COUNT(*) AS count FROM submissions WHERE ${countWhere.join(' AND ')} GROUP BY material_type`,
  )
    .bind(...countBinds)
    .all<{ material_type: string; count: number }>();
  const typeCounts = Object.fromEntries(MATERIAL_TYPE_VALUES.map((t) => [t, 0])) as Record<MaterialType, number>;
  for (const row of typeCountRows.results ?? []) {
    const t = materialTypeFromDb(row.material_type);
    if (t in typeCounts) typeCounts[t] += row.count;
  }

  const items: RankItem[] = (rows.results ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    course_code: r.course_code,
    course_name: r.course_name,
    teacher: r.teacher,
    material_type: materialTypeFromDb(r.material_type),
    college: r.college,
    preview_url: r.preview_url,
    download_count: r.download_count,
    like_count: r.like_count,
    submitter_name: r.submitter_name ?? r.submitter_github,
  }));

  const payload: RankingResponse = {
    metric,
    scope,
    type,
    college: scope === 'college' ? college || null : null,
    items,
    colleges: colleges.results ?? [],
    type_counts: typeCounts,
  };
  return json(payload, 200, { 'cache-control': 'public, max-age=30' });
}
