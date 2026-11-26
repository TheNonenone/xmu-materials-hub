import type { RightsClaimRow } from './types';
import { auditStatement } from './audit';

export interface ClaimWithSubmission extends RightsClaimRow {
  submission_title: string | null;
  submission_status: string | null;
  submitter_id: string | null;
}

function year(now: number): number {
  return new Date(now * 1000).getFullYear();
}

/** 工单号 R-2026-0001，用 counters 表自增，避免并发下取号重复 */
export async function nextTicketId(db: D1Database, now: number): Promise<string> {
  const key = `rights-${year(now)}`;
  const row = await db
    .prepare(
      `INSERT INTO counters (name, value) VALUES (?, 1)
       ON CONFLICT (name) DO UPDATE SET value = value + 1
       RETURNING value`,
    )
    .bind(key)
    .first<{ value: number }>();
  const n = row?.value ?? 1;
  return `R-${year(now)}-${String(n).padStart(4, '0')}`;
}

export async function findClaim(db: D1Database, id: string): Promise<ClaimWithSubmission | null> {
  return db
    .prepare(
      `SELECT c.*, s.title AS submission_title, s.status AS submission_status, s.submitter_id
       FROM rights_claims c LEFT JOIN submissions s ON s.id = c.submission_id
       WHERE c.id = ?`,
    )
    .bind(id)
    .first<ClaimWithSubmission>();
}

/**
 * INV-6：写入工单的同一个事务里把条目下架。
 * 不做"先核实再决定要不要下架"。
 */
export async function createClaimAndSuspend(
  db: D1Database,
  args: {
    submissionId: string;
    claimType: string;
    evidenceUrl: string | null;
    contactEmail: string;
    statement: string;
    now: number;
  },
): Promise<string> {
  const ticket = await nextTicketId(db, args.now);
  await db.batch([
    db
      .prepare(
        `INSERT INTO rights_claims (id, submission_id, claim_type, evidence_url, contact_email, statement, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .bind(ticket, args.submissionId, args.claimType, args.evidenceUrl, args.contactEmail, args.statement, args.now),
    db
      .prepare(
        `UPDATE submissions SET status = 'suspended', updated_at = ?
         WHERE id = ? AND status IN ('published','pending')`,
      )
      .bind(args.now, args.submissionId),
    auditStatement(db, {
      actorId: null,
      action: 'rights_claim_auto_suspend',
      targetType: 'submission',
      targetId: args.submissionId,
      payload: { ticket, claim_type: args.claimType },
      now: args.now,
    }),
  ]);
  return ticket;
}

export async function listClaims(
  db: D1Database,
  args: { status?: string | null; limit: number; offset: number },
): Promise<{ items: ClaimWithSubmission[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.status) {
    where.push('c.status = ?');
    binds.push(args.status);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM rights_claims c ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(
      `SELECT c.*, s.title AS submission_title, s.status AS submission_status, s.submitter_id
       FROM rights_claims c LEFT JOIN submissions s ON s.id = c.submission_id
       ${whereSql} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, args.limit, args.offset)
    .all<ClaimWithSubmission>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export interface ResolveResult {
  claimId: string;
  decision: 'upheld' | 'rejected';
  submissionStatus: string | null;
  strikes: number;
  banned: boolean;
}

export async function resolveClaim(
  db: D1Database,
  args: { claimId: string; decision: 'upheld' | 'rejected'; resolution: string; adminId: string; now: number },
): Promise<ResolveResult | null> {
  const claim = await findClaim(db, args.claimId);
  if (!claim) return null;
  const sub = await db
    .prepare('SELECT id, submitter_id, status FROM submissions WHERE id = ?')
    .bind(claim.submission_id)
    .first<{ id: string; submitter_id: string; status: string }>();
  if (!sub) return null;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE rights_claims SET status = ?, resolved_at = ?, resolved_by = ?, resolution = ? WHERE id = ?`,
      )
      .bind(args.decision, args.now, args.adminId, args.resolution, args.claimId),
  ];

  let submissionStatus: string | null = sub.status;
  if (args.decision === 'upheld') {
    submissionStatus = 'removed';
    statements.push(
      db
        .prepare("UPDATE submissions SET status = 'removed', updated_at = ? WHERE id = ?")
        .bind(args.now, sub.id),
    );
  } else if (sub.status === 'suspended') {
    submissionStatus = 'published';
    statements.push(
      db
        .prepare("UPDATE submissions SET status = 'published', updated_at = ? WHERE id = ?")
        .bind(args.now, sub.id),
    );
  }

  let strikes = 0;
  let banned = false;
  if (args.decision === 'upheld') {
    const standing = await db
      .prepare('SELECT strikes, banned FROM submitter_standing WHERE user_id = ?')
      .bind(sub.submitter_id)
      .first<{ strikes: number; banned: number }>();
    strikes = (standing?.strikes ?? 0) + 1;
    banned = strikes >= 3;
    const suspendedUntil = strikes === 2 ? args.now + 90 * 24 * 60 * 60 : null;
    statements.push(
      db
        .prepare(
          `INSERT INTO submitter_standing (user_id, strikes, suspended_until, banned, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET
             strikes = excluded.strikes,
             suspended_until = COALESCE(excluded.suspended_until, submitter_standing.suspended_until),
             banned = excluded.banned,
             updated_at = excluded.updated_at`,
        )
        .bind(sub.submitter_id, strikes, suspendedUntil, banned ? 1 : 0, args.now),
    );
  }

  statements.push(
    auditStatement(db, {
      actorId: args.adminId,
      action: args.decision === 'upheld' ? 'rights_claim_upheld' : 'rights_claim_rejected',
      targetType: 'rights_claim',
      targetId: args.claimId,
      payload: {
        submission_id: sub.id,
        submission_status: submissionStatus,
        resolution: args.resolution,
        strikes,
        banned,
      },
      now: args.now,
    }),
  );

  await db.batch(statements);
  return { claimId: args.claimId, decision: args.decision, submissionStatus, strikes, banned };
}

export async function countOpenClaims(db: D1Database): Promise<number> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM rights_claims WHERE status = 'open'")
    .first<{ n: number }>();
  return r?.n ?? 0;
}
