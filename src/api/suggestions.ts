import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireAdmin, requireUser } from '../auth/guard';
import { consume } from '../lib/rate-limit';
import { writeAudit } from '../db/audit';
import { maskEmail } from '../../shared/naming';

export async function createSuggestion(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<{ content?: unknown; contact?: unknown }>(c.request);
  const content = str(body.content, 'content', { min: 4, max: 2000 });
  const contact = optionalStr(body.contact, 'contact', 100);
  const limit = await consume(c.env, `suggestion:${user.id}`, 3, 3600);
  if (!limit.allowed) fail(429, 'RATE_LIMITED', '建议提交太频繁，请稍后再试。');
  const id = crypto.randomUUID();
  const now = nowSec();
  await c.env.DB.prepare(
    'INSERT INTO suggestions (id, user_id, content, contact, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, user.id, content, contact, 'new', now)
    .run();
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'suggestion_created',
    targetType: 'suggestion',
    targetId: id,
    payload: { length: content.length },
    now,
  });
  return json({ ok: true, id }, 201);
}

export async function adminSuggestions(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const status = c.url.searchParams.get('status');
  const where = status === 'new' || status === 'read' ? 'WHERE s.status = ?' : '';
  const binds: unknown[] = where ? [status] : [];
  const rows = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.content, s.contact, s.status, s.created_at,
       s.handled_at, u.edu_email, u.github_login
     FROM suggestions s JOIN users u ON u.id = s.user_id
     ${where}
     ORDER BY s.created_at DESC LIMIT 100`,
  )
    .bind(...binds)
    .all<{
      id: string;
      user_id: string;
      content: string;
      contact: string | null;
      status: string;
      created_at: number;
      handled_at: number | null;
      edu_email: string;
      github_login: string | null;
    }>();
  return json({
    items: (rows.results ?? []).map((r) => ({
      ...r,
      edu_email: maskEmail(r.edu_email),
    })),
  });
}

export async function markSuggestion(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<{ status?: unknown }>(c.request);
  const status = String(body.status ?? '');
  if (status !== 'new' && status !== 'read') fail(400, 'BAD_REQUEST', '状态不合法');
  const id = c.params.id ?? '';
  const exists = await c.env.DB.prepare('SELECT 1 AS x FROM suggestions WHERE id = ?').bind(id).first();
  if (!exists) fail(404, 'NOT_FOUND');
  const now = nowSec();
  await c.env.DB.prepare(
    'UPDATE suggestions SET status = ?, handled_at = ?, handled_by = ? WHERE id = ?',
  )
    .bind(status, status === 'read' ? now : null, status === 'read' ? admin.id : null, id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: 'suggestion_handled',
    targetType: 'suggestion',
    targetId: id,
    payload: { status },
    now,
  });
  return json({ ok: true, status });
}
