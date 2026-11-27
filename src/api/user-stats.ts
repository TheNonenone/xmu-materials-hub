import type { ApiContext } from '../env';
import { json } from '../lib/http';
import { requireUser } from '../auth/guard';
import { badgeFor } from '../../shared/badges';

export async function myStats(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS uploads,
       COALESCE(SUM(like_count), 0) AS likes,
       COALESCE(SUM(download_count), 0) AS downloads
     FROM submissions WHERE submitter_id = ? AND status = 'published'`,
  )
    .bind(user.id)
    .first<{ uploads: number; likes: number; downloads: number }>();
  const stats = { uploads: row?.uploads ?? 0, likes: row?.likes ?? 0, downloads: row?.downloads ?? 0 };
  return json({ ...stats, badge: badgeFor(stats.uploads, stats.likes) });
}

/** 详情页展示整理者徽章 */
export async function submitterStats(db: D1Database, userId: string): Promise<{ badge: { key: string; name: string } | null }> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS uploads, COALESCE(SUM(like_count), 0) AS likes
       FROM submissions WHERE submitter_id = ? AND status = 'published'`,
    )
    .bind(userId)
    .first<{ uploads: number; likes: number }>();
  return { badge: badgeFor(row?.uploads ?? 0, row?.likes ?? 0) };
}
