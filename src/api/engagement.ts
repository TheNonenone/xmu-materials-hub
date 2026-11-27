import type { ApiContext } from '../env';
import { fail, json } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { findSubmissionById } from '../db/submissions';

function targetUrl(kind: string, sourceUrl: string | null, downloadUrl: string): string | null {
  const candidate = kind === 'link' ? sourceUrl : downloadUrl;
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** 下载计数 + 302 跳转到分享者的链接；同一用户重复下载不再计数 */
export async function download(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row || row.status !== 'published') fail(404, 'NOT_FOUND');
  const target = targetUrl(row.content_kind, row.source_url, row.download_url);
  if (!target) fail(404, 'NOT_FOUND');

  if (row.submitter_id !== user.id) {
    const inserted = await c.env.DB.prepare(
      'INSERT OR IGNORE INTO material_downloads (submission_id, user_id, created_at) VALUES (?, ?, ?)',
    )
      .bind(row.id, user.id, nowSec())
      .run();
    if ((inserted.meta.changes ?? 0) > 0) {
      await c.env.DB.prepare('UPDATE submissions SET download_count = download_count + 1 WHERE id = ?')
        .bind(row.id)
        .run();
    }
  }
  return Response.redirect(target, 302);
}

/** 点赞 / 取消点赞（每人每份资料一次） */
export async function toggleLike(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row || row.status !== 'published') fail(404, 'NOT_FOUND');

  const existing = await c.env.DB.prepare(
    'SELECT 1 AS x FROM material_likes WHERE submission_id = ? AND user_id = ?',
  )
    .bind(row.id, user.id)
    .first<{ x: number }>();

  const now = nowSec();
  if (existing) {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM material_likes WHERE submission_id = ? AND user_id = ?').bind(row.id, user.id),
      c.env.DB.prepare('UPDATE submissions SET like_count = MAX(like_count - 1, 0) WHERE id = ?').bind(row.id),
    ]);
  } else {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO material_likes (submission_id, user_id, created_at) VALUES (?, ?, ?)')
        .bind(row.id, user.id, now),
      c.env.DB.prepare('UPDATE submissions SET like_count = like_count + 1 WHERE id = ?').bind(row.id),
    ]);
  }
  const fresh = await c.env.DB.prepare('SELECT like_count FROM submissions WHERE id = ?')
    .bind(row.id)
    .first<{ like_count: number }>();
  return json({ ok: true, liked: !existing, like_count: fresh?.like_count ?? 0 });
}
