import type { QuizAttemptJoinedRow, QuizAttemptRow, QuizQuestionRow } from './types';

export function parseOptions(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function listActiveQuestions(db: D1Database): Promise<QuizQuestionRow[]> {
  const rows = await db
    .prepare('SELECT * FROM quiz_questions WHERE active = 1 ORDER BY position ASC, created_at ASC')
    .all<QuizQuestionRow>();
  return rows.results ?? [];
}

export async function listAllQuestions(db: D1Database): Promise<QuizQuestionRow[]> {
  const rows = await db
    .prepare('SELECT * FROM quiz_questions ORDER BY position ASC, created_at ASC')
    .all<QuizQuestionRow>();
  return rows.results ?? [];
}

export async function findQuestion(db: D1Database, id: string): Promise<QuizQuestionRow | null> {
  return db.prepare('SELECT * FROM quiz_questions WHERE id = ?').bind(id).first<QuizQuestionRow>();
}

export interface QuestionInput {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  position: number;
  active: boolean;
}

export async function createQuestion(
  db: D1Database,
  args: QuestionInput & { id: string; now: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO quiz_questions (id, question, options, correct_index, explanation, position, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      args.id,
      args.question,
      JSON.stringify(args.options),
      args.correctIndex,
      args.explanation,
      args.position,
      args.active ? 1 : 0,
      args.now,
      args.now,
    )
    .run();
}

export async function updateQuestion(
  db: D1Database,
  id: string,
  args: QuestionInput & { now: number },
): Promise<void> {
  await db
    .prepare(
      `UPDATE quiz_questions SET question = ?, options = ?, correct_index = ?, explanation = ?,
        position = ?, active = ?, updated_at = ? WHERE id = ?`,
    )
    .bind(
      args.question,
      JSON.stringify(args.options),
      args.correctIndex,
      args.explanation,
      args.position,
      args.active ? 1 : 0,
      args.now,
      id,
    )
    .run();
}

export async function deleteQuestion(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM quiz_questions WHERE id = ?').bind(id).run();
}

export async function recordAttempt(
  db: D1Database,
  args: {
    id: string;
    userId: string;
    answers: number[];
    score: number;
    total: number;
    passed: boolean;
    now: number;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO quiz_attempts (id, user_id, answers, score, total, passed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(args.id, args.userId, JSON.stringify(args.answers), args.score, args.total, args.passed ? 1 : 0, args.now)
    .run();
}

export async function lastAttemptForUser(db: D1Database, userId: string): Promise<QuizAttemptRow | null> {
  return db
    .prepare('SELECT * FROM quiz_attempts WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(userId)
    .first<QuizAttemptRow>();
}

export async function countAttemptsForUser(db: D1Database, userId: string): Promise<number> {
  const r = await db
    .prepare('SELECT COUNT(*) AS n FROM quiz_attempts WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

export async function listRecentAttempts(db: D1Database, limit = 100): Promise<QuizAttemptJoinedRow[]> {
  const rows = await db
    .prepare(
      `SELECT a.*, u.edu_email, u.github_login
       FROM quiz_attempts a LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all<QuizAttemptJoinedRow>();
  return rows.results ?? [];
}

export async function countProbationUsers(db: D1Database): Promise<number> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE probation = 1 AND role = 'student' AND is_owner = 0")
    .first<{ n: number }>();
  return r?.n ?? 0;
}
