import type { AuditRow } from './types';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  payload?: Record<string, unknown> | null;
  now: number;
}

export function auditStatement(db: D1Database, e: AuditEntry): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, payload, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      e.actorId,
      e.action,
      e.targetType ?? null,
      e.targetId ?? null,
      e.payload ? JSON.stringify(e.payload) : null,
      e.now,
    );
}

/** INV-9：每个写操作都必须留下这一行。 */
export async function writeAudit(db: D1Database, e: AuditEntry): Promise<void> {
  await auditStatement(db, e).run();
}

export async function listAudit(
  db: D1Database,
  args: {
    targetType?: string | null;
    targetId?: string | null;
    actorId?: string | null;
    action?: string | null;
    limit: number;
    offset: number;
  },
): Promise<{ items: AuditRow[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.targetType) {
    where.push('target_type = ?');
    binds.push(args.targetType);
  }
  if (args.targetId) {
    where.push('target_id = ?');
    binds.push(args.targetId);
  }
  if (args.actorId) {
    where.push('actor_id = ?');
    binds.push(args.actorId);
  }
  if (args.action) {
    where.push('action = ?');
    binds.push(args.action);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM audit_log ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`SELECT * FROM audit_log ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, args.limit, args.offset)
    .all<AuditRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function recentAudit(db: D1Database, limit = 8): Promise<AuditRow[]> {
  const rows = await db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').bind(limit).all<AuditRow>();
  return rows.results ?? [];
}
