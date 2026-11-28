import type { UserRow } from './types';

interface CreateUserArgs {
  email: string;
  studentId: string;
  enrollYear: number | null;
  now: number;
  role?: 'student' | 'reviewer' | 'admin';
}

export function parseStudentId(email: string): { studentId: string; enrollYear: number | null } {
  const studentId = email.split('@')[0] ?? email;
  const m = /^(\d{4})/.exec(studentId);
  const year = m ? Number(m[1]) : NaN;
  const enrollYear = Number.isFinite(year) && year >= 2000 && year <= 2100 ? year : null;
  return { studentId, enrollYear };
}

export async function findUserByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE edu_email = ?').bind(email).first<UserRow>();
}

export async function findUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
}

export async function createUser(db: D1Database, args: CreateUserArgs): Promise<UserRow> {
  const id = crypto.randomUUID();
  // 新注册一律是临时身份；管理员/审核员是手动授予的，不受答题限制
  const probation = (args.role ?? 'student') === 'student' ? 1 : 0;
  await db
    .prepare(
      `INSERT INTO users (id, edu_email, student_id, github_login, enroll_year, college_code, role, status, is_owner, probation, created_at, last_login_at)
       VALUES (?, ?, ?, NULL, ?, NULL, ?, 'active', 0, ?, ?, ?)`,
    )
    .bind(id, args.email, args.studentId, args.enrollYear, args.role ?? 'student', probation, args.now, args.now)
    .run();
  const row = await findUserById(db, id);
  if (!row) throw new Error('user insert failed');
  return row;
}

export async function setProbation(db: D1Database, id: string, probation: boolean): Promise<void> {
  await db.prepare('UPDATE users SET probation = ? WHERE id = ?').bind(probation ? 1 : 0, id).run();
}

/**
 * 只在用户仍是「临时学生」时转正，返回是否真的发生了变更。
 * 用于题库为空时的自动转正：并发请求只有一个会写审计。
 */
export async function promoteIfProbation(db: D1Database, id: string): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE users SET probation = 0 WHERE id = ? AND probation = 1 AND role = 'student' AND is_owner = 0",
    )
    .bind(id)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

export async function touchLogin(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now, id).run();
}

export async function setGithubLogin(db: D1Database, id: string, login: string): Promise<void> {
  await db.prepare('UPDATE users SET github_login = ? WHERE id = ?').bind(login, id).run();
}

/** 写入用户自设密码的哈希（PBKDF2） */
export async function setPasswordHash(db: D1Database, id: string, hash: string): Promise<void> {
  await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, id).run();
}

export async function listUsers(
  db: D1Database,
  args: { q?: string | null; limit: number; offset: number },
): Promise<{ items: UserRow[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.q) {
    where.push('(edu_email LIKE ? OR display_name LIKE ? OR student_id LIKE ?)');
    const like = `%${args.q}%`;
    binds.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM users ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`SELECT * FROM users ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .bind(...binds, args.limit, args.offset)
    .all<UserRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function setUserRole(db: D1Database, id: string, role: 'student' | 'reviewer' | 'admin'): Promise<void> {
  await db.prepare('UPDATE users SET role = ? WHERE id = ?').bind(role, id).run();
}

export async function setUserStatus(db: D1Database, id: string, status: 'active' | 'suspended'): Promise<void> {
  await db.prepare('UPDATE users SET status = ? WHERE id = ?').bind(status, id).run();
}

export async function countUsers(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return r?.n ?? 0;
}
