import type { ApiContext } from '../env';
import { fail, json, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner, requireUser } from '../auth/guard';
import { writeAudit } from '../db/audit';
import type { MessageItem } from '../../shared/types';

interface MessageRow {
  id: string;
  title: string;
  body: string;
  created_at: number;
  read: number;
}

export async function listMessages(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.title, m.body, m.created_at,
       EXISTS (SELECT 1 FROM message_reads r WHERE r.message_id = m.id AND r.user_id = ?) AS read
     FROM messages m
     WHERE m.recipient_id IS NULL OR m.recipient_id = ?
     ORDER BY m.created_at DESC LIMIT 50`,
  )
    .bind(user.id, user.id)
    .all<MessageRow>();
  const unread = await countUnread(c.env.DB, user.id);
  const items: MessageItem[] = (rows.results ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    created_at: r.created_at,
    read: r.read === 1,
  }));
  return json({ items, unread });
}

export async function countUnread(db: D1Database, userId: string): Promise<number> {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m
       WHERE (m.recipient_id IS NULL OR m.recipient_id = ?)
         AND NOT EXISTS (SELECT 1 FROM message_reads r WHERE r.message_id = m.id AND r.user_id = ?)`,
    )
    .bind(userId, userId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

export async function unreadCount(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  return json({ unread: await countUnread(c.env.DB, user.id) });
}

export async function markRead(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const id = c.params.id ?? '';
  const exists = await c.env.DB.prepare(
    'SELECT 1 AS x FROM messages WHERE id = ? AND (recipient_id IS NULL OR recipient_id = ?)',
  )
    .bind(id, user.id)
    .first();
  if (!exists) fail(404, 'NOT_FOUND');
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO message_reads (message_id, user_id, read_at) VALUES (?, ?, ?)',
  )
    .bind(id, user.id, nowSec())
    .run();
  return json({ ok: true, unread: await countUnread(c.env.DB, user.id) });
}

/** 站点所有者发站内信息（广播给所有登录用户） */
export async function createMessage(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const body = await readJson<{ title?: unknown; body?: unknown }>(c.request);
  const title = str(body.title, 'title', { min: 1, max: 80 });
  const content = str(body.body, 'body', { min: 1, max: 2000 });
  const now = nowSec();
  const id = crypto.randomUUID();
  await c.env.DB.prepare('INSERT INTO messages (id, title, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, title, content, owner.id, now)
    .run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'message_created',
    targetType: 'message',
    targetId: id,
    payload: { title },
    now,
  });
  return json({ ok: true, id }, 201);
}

export async function ownerMessages(c: ApiContext): Promise<Response> {
  await requireOwner(c.env, c.request);
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.title, m.body, m.created_at,
       (SELECT COUNT(*) FROM message_reads r WHERE r.message_id = m.id) AS read_count
     FROM messages m WHERE m.recipient_id IS NULL
     ORDER BY m.created_at DESC LIMIT 50`,
  ).all<{ id: string; title: string; body: string; created_at: number; read_count: number }>();
  return json({ items: rows.results ?? [] });
}

/** 给单个用户发一条站内通知（不经过广播） */
export async function notifyUser(
  db: D1Database,
  args: { userId: string; title: string; body: string; createdBy: string | null; now: number },
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      'INSERT INTO messages (id, title, body, created_by, created_at, recipient_id) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(id, args.title, args.body, args.createdBy, args.now, args.userId)
    .run();
  return id;
}
