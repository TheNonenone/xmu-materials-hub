import type { ReviewJoinedRow, ReviewRow } from './types';

export async function insertReview(
  db: D1Database,
  args: {
    id: string;
    submissionId: string;
    reviewerId: string;
    decision: 'approve' | 'reject';
    reasonCodes: string[] | null;
    notes: string | null;
    suggestedCategory: string | null;
    now: number;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO reviews (id, submission_id, reviewer_id, decision, reason_codes, notes, suggested_category, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      args.id,
      args.submissionId,
      args.reviewerId,
      args.decision,
      args.reasonCodes ? JSON.stringify(args.reasonCodes) : null,
      args.notes,
      args.suggestedCategory,
      args.now,
    )
    .run();
}

export async function listReviews(db: D1Database, submissionId: string): Promise<ReviewJoinedRow[]> {
  const rows = await db
    .prepare(
      `SELECT r.*, u.github_login AS reviewer_github
       FROM reviews r LEFT JOIN users u ON u.id = r.reviewer_id
       WHERE r.submission_id = ? ORDER BY r.created_at ASC`,
    )
    .bind(submissionId)
    .all<ReviewJoinedRow>();
  return rows.results ?? [];
}

export async function findMyReview(
  db: D1Database,
  submissionId: string,
  reviewerId: string,
): Promise<ReviewRow | null> {
  return db
    .prepare('SELECT * FROM reviews WHERE submission_id = ? AND reviewer_id = ?')
    .bind(submissionId, reviewerId)
    .first<ReviewRow>();
}

export async function deleteReviews(db: D1Database, submissionId: string): Promise<void> {
  await db.prepare('DELETE FROM reviews WHERE submission_id = ?').bind(submissionId).run();
}

export async function countReviews(db: D1Database, submissionId: string): Promise<number> {
  const r = await db
    .prepare('SELECT COUNT(*) AS n FROM reviews WHERE submission_id = ?')
    .bind(submissionId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}
