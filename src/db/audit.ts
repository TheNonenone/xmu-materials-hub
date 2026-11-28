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

export interface AuditListRow extends AuditRow {
  actor_label: string | null;
  target_label: string | null;
}

const AUDIT_FROM = `
  FROM audit_log a
  LEFT JOIN users au ON au.id = a.actor_id
  LEFT JOIN submissions ts ON a.target_type = 'submission' AND ts.id = a.target_id
  LEFT JOIN users tu ON a.target_type = 'user' AND tu.id = a.target_id
  LEFT JOIN quiz_questions qq ON a.target_type = 'quiz_question' AND qq.id = a.target_id
  LEFT JOIN teacher_whitelist tw ON a.target_type = 'teacher_whitelist' AND tw.id = a.target_id
`;

const AUDIT_SELECT = `
  a.*,
  COALESCE(au.display_name, au.github_login, au.edu_email) AS actor_label,
  CASE
    WHEN a.target_type = 'submission' THEN COALESCE(
      ts.title,
      (SELECT s2.title FROM submissions s2 WHERE s2.batch_id = a.target_id LIMIT 1)
    )
    WHEN a.target_type = 'user' THEN COALESCE(tu.display_name, tu.github_login, tu.edu_email)
    WHEN a.target_type = 'quiz_question' THEN qq.question
    WHEN a.target_type = 'teacher_whitelist'
      THEN COALESCE(tw.course_code, '') || ' · ' || COALESCE(tw.teacher_name, '')
    ELSE NULL
  END AS target_label
`;

export async function listAudit(
  db: D1Database,
  args: {
    targetType?: string | null;
    targetId?: string | null;
    actorId?: string | null;
    action?: string | null;
    q?: string | null;
    limit: number;
    offset: number;
  },
): Promise<{ items: AuditListRow[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.targetType) {
    where.push('a.target_type = ?');
    binds.push(args.targetType);
  }
  if (args.targetId) {
    where.push('a.target_id = ?');
    binds.push(args.targetId);
  }
  if (args.actorId) {
    where.push('a.actor_id = ?');
    binds.push(args.actorId);
  }
  if (args.action) {
    where.push('a.action = ?');
    binds.push(args.action);
  }
  if (args.q) {
    const like = `%${args.q}%`;
    where.push(`(
      a.action LIKE ? OR a.target_id LIKE ? OR a.actor_id LIKE ? OR a.payload LIKE ? OR
      au.display_name LIKE ? OR au.github_login LIKE ? OR au.edu_email LIKE ? OR
      ts.title LIKE ? OR tu.display_name LIKE ? OR tu.github_login LIKE ? OR tu.edu_email LIKE ?
    )`);
    binds.push(like, like, like, like, like, like, like, like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n ${AUDIT_FROM} ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`SELECT ${AUDIT_SELECT} ${AUDIT_FROM} ${whereSql} ORDER BY a.id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, args.limit, args.offset)
    .all<AuditListRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function recentAudit(db: D1Database, limit = 8): Promise<AuditRow[]> {
  const rows = await db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').bind(limit).all<AuditRow>();
  return rows.results ?? [];
}
