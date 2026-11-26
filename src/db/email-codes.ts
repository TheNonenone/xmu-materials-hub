import type { EmailCodeRow } from './types';

export async function putCode(
  db: D1Database,
  args: { email: string; purpose: string; codeHash: string; expiresAt: number; now: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO email_codes (email, purpose, code_hash, expires_at, attempts, created_at)
       VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT (email, purpose) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         created_at = excluded.created_at`,
    )
    .bind(args.email, args.purpose, args.codeHash, args.expiresAt, args.now)
    .run();
}

export async function getCode(db: D1Database, email: string, purpose: string): Promise<EmailCodeRow | null> {
  return db
    .prepare('SELECT * FROM email_codes WHERE email = ? AND purpose = ?')
    .bind(email, purpose)
    .first<EmailCodeRow>();
}

export async function bumpAttempts(db: D1Database, email: string, purpose: string): Promise<number> {
  await db
    .prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? AND purpose = ?')
    .bind(email, purpose)
    .run();
  const row = await getCode(db, email, purpose);
  return row?.attempts ?? 0;
}

export async function deleteCode(db: D1Database, email: string, purpose: string): Promise<void> {
  await db.prepare('DELETE FROM email_codes WHERE email = ? AND purpose = ?').bind(email, purpose).run();
}

export async function purgeExpired(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM email_codes WHERE expires_at < ?').bind(now).run();
}
