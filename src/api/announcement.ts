import type { ApiContext } from '../env';
import { json, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner } from '../auth/guard';
import { writeAudit } from '../db/audit';

const KEY = 'home_announcement';

interface Announcement {
  title: string;
  body: string;
  updated_at: number;
}

async function load(db: D1Database): Promise<Announcement | null> {
  const row = await db
    .prepare('SELECT value, updated_at FROM site_settings WHERE key = ?')
    .bind(KEY)
    .first<{ value: string; updated_at: number }>();
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as { title?: unknown; body?: unknown };
    if (typeof parsed.title !== 'string' || typeof parsed.body !== 'string') return null;
    return { title: parsed.title, body: parsed.body, updated_at: row.updated_at };
  } catch {
    return null;
  }
}

export async function getAnnouncement(c: ApiContext): Promise<Response> {
  return json({ announcement: await load(c.env.DB) });
}

export async function setAnnouncement(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const body = await readJson<{ title?: unknown; body?: unknown }>(c.request);
  const title = str(body.title, 'title', { min: 1, max: 80 });
  const content = str(body.body, 'body', { min: 1, max: 4000 });
  const now = nowSec();
  await c.env.DB.prepare(
    `INSERT INTO site_settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(KEY, JSON.stringify({ title, body: content }), now, owner.id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'announcement_updated',
    targetType: 'setting',
    targetId: KEY,
    payload: { title },
    now,
  });
  return json({ ok: true, announcement: { title, body: content, updated_at: now } });
}

export async function clearAnnouncement(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  await c.env.DB.prepare('DELETE FROM site_settings WHERE key = ?').bind(KEY).run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'announcement_cleared',
    targetType: 'setting',
    targetId: KEY,
    payload: {},
    now: nowSec(),
  });
  return json({ ok: true });
}
