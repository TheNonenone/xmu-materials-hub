import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner, requireUser } from '../auth/guard';
import { writeAudit } from '../db/audit';
import { shanghaiDayStart } from '../quota';

export const DEFAULT_DAILY_LINK_LIMIT = 100;
export const MIN_DAILY_LINK_LIMIT = 1;
export const MAX_DAILY_LINK_LIMIT = 1000;
const KEY = 'daily_link_limit';

async function loadLimit(db: D1Database): Promise<{ limit: number; custom: boolean; updated_at: number | null }> {
  const row = await db
    .prepare('SELECT value, updated_at FROM site_settings WHERE key = ?')
    .bind(KEY)
    .first<{ value: string; updated_at: number }>();
  const parsed = row ? Number(row.value) : NaN;
  if (!Number.isInteger(parsed) || parsed < MIN_DAILY_LINK_LIMIT || parsed > MAX_DAILY_LINK_LIMIT) {
    return { limit: DEFAULT_DAILY_LINK_LIMIT, custom: false, updated_at: null };
  }
  return { limit: parsed, custom: true, updated_at: row?.updated_at ?? null };
}

function normalizeLimit(raw: unknown): number {
  const n = Number(raw);
  if (
    !Number.isInteger(n) ||
    n < MIN_DAILY_LINK_LIMIT ||
    n > MAX_DAILY_LINK_LIMIT
  ) {
    fail(400, 'BAD_REQUEST', `每天提交链接数必须是 ${MIN_DAILY_LINK_LIMIT}–${MAX_DAILY_LINK_LIMIT} 的整数`);
  }
  return n;
}

export async function getLinkLimit(c: ApiContext): Promise<Response> {
  const data = await loadLimit(c.env.DB);
  return json({ ...data, default_limit: DEFAULT_DAILY_LINK_LIMIT });
}

export async function myLinkQuota(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const now = nowSec();
  const [{ limit }, used] = await Promise.all([
    loadLimit(c.env.DB),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM submissions
       WHERE submitter_id = ? AND content_kind = 'link' AND created_at >= ?`,
    )
      .bind(user.id, shanghaiDayStart(now))
      .first<{ n: number }>(),
  ]);
  const usedCount = used?.n ?? 0;
  return json({
    limit,
    used: usedCount,
    remaining: Math.max(0, limit - usedCount),
  });
}

export async function setLinkLimit(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const body = await readJson<{ limit?: unknown }>(c.request);
  const limit = normalizeLimit(body.limit);
  const now = nowSec();
  await c.env.DB.prepare(
    `INSERT INTO site_settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(KEY, String(limit), now, owner.id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'link_limit_updated',
    targetType: 'setting',
    targetId: KEY,
    payload: { limit },
    now,
  });
  return json({ ok: true, limit, custom: true, updated_at: now, default_limit: DEFAULT_DAILY_LINK_LIMIT });
}

export async function resetLinkLimit(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  await c.env.DB.prepare('DELETE FROM site_settings WHERE key = ?').bind(KEY).run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'link_limit_reset',
    targetType: 'setting',
    targetId: KEY,
    payload: {},
    now: nowSec(),
  });
  return json({
    ok: true,
    limit: DEFAULT_DAILY_LINK_LIMIT,
    custom: false,
    updated_at: null,
    default_limit: DEFAULT_DAILY_LINK_LIMIT,
  });
}

/** links.ts 用：提交前检查今日剩余额度 */
export async function usedLinksToday(
  db: D1Database,
  userId: string,
  now: number,
): Promise<{ limit: number; used: number; remaining: number }> {
  const [{ limit }, row] = await Promise.all([
    loadLimit(db),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM submissions
         WHERE submitter_id = ? AND content_kind = 'link' AND created_at >= ?`,
      )
      .bind(userId, shanghaiDayStart(now))
      .first<{ n: number }>(),
  ]);
  const used = row?.n ?? 0;
  return { limit, used, remaining: Math.max(0, limit - used) };
}
