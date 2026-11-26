import type { WhitelistRow } from './types';
import { auditStatement } from './audit';

export async function listWhitelist(
  db: D1Database,
  args: { q?: string | null; status?: string | null; limit: number; offset: number },
): Promise<{ items: WhitelistRow[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.q) {
    where.push('(course_code LIKE ? OR teacher_name LIKE ?)');
    const like = `%${args.q}%`;
    binds.push(like, like);
  }
  if (args.status) {
    where.push('status = ?');
    binds.push(args.status);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM teacher_whitelist ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`SELECT * FROM teacher_whitelist ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .bind(...binds, args.limit, args.offset)
    .all<WhitelistRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function findActiveWhitelist(
  db: D1Database,
  courseCode: string,
  teacherName: string,
): Promise<WhitelistRow | null> {
  return db
    .prepare(
      "SELECT * FROM teacher_whitelist WHERE course_code = ? AND teacher_name = ? AND status = 'active'",
    )
    .bind(courseCode, teacherName.trim())
    .first<WhitelistRow>();
}

export async function createWhitelist(
  db: D1Database,
  args: {
    id: string;
    courseCode: string;
    teacherName: string;
    evidenceUrl: string | null;
    evidenceNote: string | null;
    grantedBy: string;
    now: number;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO teacher_whitelist (id, course_code, teacher_name, evidence_url, evidence_note, granted_by, created_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
    )
    .bind(args.id, args.courseCode, args.teacherName, args.evidenceUrl, args.evidenceNote, args.grantedBy, args.now)
    .run();
}

export async function countActiveWhitelistForSlice(
  db: D1Database,
  courseCode: string,
  teacherName: string,
): Promise<number> {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM submissions
       WHERE material_type = 'teacher_slides' AND course_code = ? AND teacher = ? AND status = 'published'`,
    )
    .bind(courseCode, teacherName)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

/**
 * 撤销教师授权：只影响该 (课程, 教师) 的课件，不连带同课程其他老师的条目。
 * D1 的 batch 是一个事务，状态变更与审计日志同时生效。
 */
export async function revokeWhitelist(
  db: D1Database,
  args: { id: string; adminId: string; now: number; reason: string | null },
): Promise<{ affected: number; row: WhitelistRow | null }> {
  const row = await db.prepare('SELECT * FROM teacher_whitelist WHERE id = ?').bind(args.id).first<WhitelistRow>();
  if (!row) return { affected: 0, row: null };
  const affected = await countActiveWhitelistForSlice(db, row.course_code, row.teacher_name);
  const statements = [
    db
      .prepare("UPDATE teacher_whitelist SET status = 'revoked', revoked_at = ? WHERE id = ?")
      .bind(args.now, args.id),
    db
      .prepare(
        `UPDATE submissions SET status = 'suspended', updated_at = ?
         WHERE material_type = 'teacher_slides' AND course_code = ? AND teacher = ? AND status = 'published'`,
      )
      .bind(args.now, row.course_code, row.teacher_name),
    auditStatement(db, {
      actorId: args.adminId,
      action: 'revoke_teacher_auth',
      targetType: 'teacher_whitelist',
      targetId: args.id,
      payload: {
        course_code: row.course_code,
        teacher_name: row.teacher_name,
        suspended_submissions: affected,
        reason: args.reason,
      },
      now: args.now,
    }),
  ];
  await db.batch(statements);
  return { affected, row };
}
