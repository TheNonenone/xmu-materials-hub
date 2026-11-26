import type { Env } from '../env';
import { readSession } from './session';
import { findUserById } from '../db/users';
import { fail } from '../lib/http';
import type { UserRow } from '../db/types';

export async function loadUser(env: Env, request: Request): Promise<UserRow | null> {
  const session = await readSession(env, request);
  if (!session) return null;
  const user = await findUserById(env.DB, session.data.userId);
  if (!user) return null;
  return user;
}

export async function requireUser(env: Env, request: Request): Promise<UserRow> {
  const user = await loadUser(env, request);
  if (!user) fail(401, 'UNAUTHORIZED');
  if (user.status !== 'active') fail(403, 'ACCOUNT_SUSPENDED');
  return user;
}

/** 角色不足一律当作不存在：不暴露页面/接口的存在性 */
export async function requireReviewer(env: Env, request: Request): Promise<UserRow> {
  const user = await requireUser(env, request);
  if (user.role !== 'reviewer' && user.role !== 'admin') fail(404, 'NOT_FOUND');
  return user;
}

export async function requireAdmin(env: Env, request: Request): Promise<UserRow> {
  const user = await requireUser(env, request);
  if (user.role !== 'admin') fail(404, 'NOT_FOUND');
  return user;
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    edu_email: user.edu_email,
    github_login: user.github_login,
    role: user.role,
    status: user.status,
    created_at: user.created_at,
    last_login_at: user.last_login_at,
  };
}
