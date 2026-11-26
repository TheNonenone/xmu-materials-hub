import { countPublished } from './submissions';
import { countReviews } from './reviews';
import { countProbationUsers } from './quiz';

export interface AdminOverview {
  pending: number;
  arbitrations: number;
  openClaims: number;
  published: number;
  suspended: number;
  users: number;
  probation: number;
  whitelistActive: number;
}

async function scalar(db: D1Database, sql: string, ...binds: unknown[]): Promise<number> {
  const r = await db
    .prepare(sql)
    .bind(...binds)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

export async function adminOverview(db: D1Database): Promise<AdminOverview> {
  const [pending, arbitrations, openClaims, published, suspended, users, probation, whitelistActive] =
    await Promise.all([
      scalar(db, "SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'"),
      scalar(db, "SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending' AND needs_arbitration = 1"),
      scalar(db, "SELECT COUNT(*) AS n FROM rights_claims WHERE status = 'open'"),
      countPublished(db),
      scalar(db, "SELECT COUNT(*) AS n FROM submissions WHERE status = 'suspended'"),
      scalar(db, 'SELECT COUNT(*) AS n FROM users'),
      countProbationUsers(db),
      scalar(db, "SELECT COUNT(*) AS n FROM teacher_whitelist WHERE status = 'active'"),
    ]);
  return { pending, arbitrations, openClaims, published, suspended, users, probation, whitelistActive };
}

export async function publicStats(db: D1Database): Promise<{ published: number; courses: number }> {
  const [published, courses] = await Promise.all([
    countPublished(db),
    scalar(db, 'SELECT COUNT(DISTINCT course_code) AS n FROM submissions WHERE status = \'published\''),
  ]);
  return { published, courses };
}

export { countReviews };
