import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { devAuthBypass } from '../lib/dev';
import { nowSec } from '../lib/time';
import { normalizeEduEmail } from '../auth/email';
import { requireUser } from '../auth/guard';
import { findUserByEmail, setUserRole } from '../db/users';
import { writeAudit } from '../db/audit';

/**
 * 仅本地开发：把某个已登录用户提升为 reviewer/admin。
 * 用途：E2E 每次用全新邮箱跑，避免撞上「同邮箱 1 分钟 1 次」的验证码限流，
 * 同时不把开发用的固定账号写进种子数据。
 *
 * 三道闸门：ENVIRONMENT != production、DEV_AUTH_BYPASS=1、请求来自 localhost；
 * 另外只允许把**自己**的邮箱改角色，避免本机任何进程随手提权。
 */
export async function setRole(c: ApiContext): Promise<Response> {
  if (!devAuthBypass(c.env, c.url)) fail(404, 'NOT_FOUND');
  const caller = await requireUser(c.env, c.request);
  const body = await readJson<{ email?: unknown; role?: unknown }>(c.request);
  const email = normalizeEduEmail(body.email);
  if (!email) fail(400, 'BAD_REQUEST', '需要校园邮箱');
  if (caller.edu_email !== email) fail(403, 'FORBIDDEN', '本地开发接口只允许改自己的角色');
  const role = String(body.role ?? '');
  if (!['student', 'reviewer', 'admin'].includes(role)) fail(400, 'BAD_REQUEST', '角色不合法');
  const user = await findUserByEmail(c.env.DB, email);
  if (!user) fail(404, 'NOT_FOUND', '这个邮箱还没登录过');
  await setUserRole(c.env.DB, user.id, role as 'student' | 'reviewer' | 'admin');
  // 本地测试用：授予角色的同时解除临时身份；admin 视为 owner，方便测一票否决与题库管理
  await c.env.DB.prepare('UPDATE users SET probation = 0, is_owner = ? WHERE id = ?')
    .bind(role === 'admin' ? 1 : 0, user.id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'dev_set_role',
    targetType: 'user',
    targetId: user.id,
    payload: { role, user_id: caller.id, probation: false, is_owner: role === 'admin' },
    now: nowSec(),
  });
  console.log(`[dev] 已将 ${email} 设为 ${role}（probation=0${role === 'admin' ? ', owner=1' : ''}）`);
  return json({ ok: true, role });
}
