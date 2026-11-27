import type { Env } from '../env';
import { readSession } from './session';
import { findUserById } from '../db/users';
import { fail } from '../lib/http';
import type { UserRow } from '../db/types';
import { maskEmail } from '../../shared/naming';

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

/** 最高权限者：管理员 + 一票通过/否决权 + 题库管理权。角色不足一律 404。 */
export async function requireOwner(env: Env, request: Request): Promise<UserRow> {
  const user = await requireUser(env, request);
  if (user.is_owner !== 1) fail(404, 'NOT_FOUND');
  return user;
}

/** 临时身份：浏览不受限，提交资料前必须先通过入门答题 */
export function isProbation(user: UserRow): boolean {
  return user.probation === 1 && user.role === 'student' && user.is_owner === 0;
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    edu_email: maskEmail(user.edu_email),
    github_login: user.github_login,
    display_name: user.display_name,
    avatar: user.avatar,
    role: user.role,
    status: user.status,
    is_owner: user.is_owner === 1,
    probation: user.probation === 1,
    has_password: Boolean(user.password_hash),
    created_at: user.created_at,
    last_login_at: user.last_login_at,
  };
}
