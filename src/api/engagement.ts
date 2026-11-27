import type { ApiContext } from '../env';
import { fail, json } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { findSubmissionById } from '../db/submissions';
import { getQuota } from '../quota';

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

/** 下载计数 + 302 跳转到分享者的链接；同一用户对同一资料只计一次，但每次成功下载都消耗额度 */
export async function download(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row || row.status !== 'published') fail(404, 'NOT_FOUND');
  const target = targetUrl(row.content_kind, row.source_url, row.download_url);
  if (!target) fail(404, 'NOT_FOUND');

  const now = nowSec();
  const quota = await getQuota(c.env.DB, user.id, now);
  const quotaMessage = quota.enabled
    ? (() => {
        if (quota.daily_remaining <= 0) {
          return `今日下载额度已用完（${quota.daily_used}/${quota.daily_limit}），北京时间每天 0 点重置。`;
        }
        if (quota.monthly_remaining <= 0) {
          return `本月下载额度已用完（${quota.monthly_used}/${quota.monthly_limit}），每月 1 日重置。`;
        }
        return null;
      })()
    : null;
  const wantsJson =
    c.url.searchParams.get('format') === 'json' || c.url.searchParams.get('json') === '1';
  if (quotaMessage) {
    return json(
      {
        error: { code: 'DOWNLOAD_LIMIT', message: quotaMessage },
        quota,
      },
      429,
    );
  }

  if (quota.enabled) {
    await c.env.DB.prepare(
      'INSERT INTO download_events (user_id, submission_id, created_at) VALUES (?, ?, ?)',
    )
      .bind(user.id, row.id, now)
      .run();
  }
  const inserted = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO material_downloads (submission_id, user_id, created_at) VALUES (?, ?, ?)',
  )
    .bind(row.id, user.id, now)
    .run();
  if ((inserted.meta.changes ?? 0) > 0) {
    await c.env.DB.prepare('UPDATE submissions SET download_count = download_count + 1 WHERE id = ?')
      .bind(row.id)
      .run();
  }

  const nextQuota = quota.enabled
    ? {
        ...quota,
        daily_used: quota.daily_used + 1,
        daily_remaining: Math.max(0, quota.daily_remaining - 1),
        monthly_used: quota.monthly_used + 1,
        monthly_remaining: Math.max(0, quota.monthly_remaining - 1),
      }
    : quota;
  if (wantsJson) {
    return json({ ok: true, url: target, quota: nextQuota });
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
