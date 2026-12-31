import type { ApiContext } from '../env';
import { OTP_LOCK_SEC, OTP_MAX_ATTEMPTS, OTP_TTL_SEC } from '../env';
import { fail, json, readJson, clientIp, str } from '../lib/http';
import { devAuthBypass } from '../lib/dev';
import { generateOtp, hashOtp, constantTimeEqual } from '../lib/crypto';
import { nowSec } from '../lib/time';
import { normalizeEduEmail, requireMailConfig, sendOtpEmail } from '../auth/email';
import { createSession, destroySession, readSession } from '../auth/session';
import { loadUser, publicUser, requireUser } from '../auth/guard';
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN, verifyPassword } from '../auth/password';
import { consume, isLocked, lock, unlock } from '../lib/rate-limit';
import { getCode, putCode, deleteCode, bumpAttempts } from '../db/email-codes';
import { createUser, findUserByEmail, setPasswordHash, touchLogin } from '../db/users';
import { parseStudentId } from '../db/users';
import { writeAudit } from '../db/audit';

const CODE_RE = /^\d{6}$/;

export async function requestCode(c: ApiContext): Promise<Response> {
  const body = await readJson<{ email?: unknown; turnstileToken?: unknown }>(c.request);
  const email = normalizeEduEmail(body.email);
  if (!email) fail(400, 'BAD_REQUEST', '请使用 @stu.xmu.edu.cn 或 @xmu.edu.cn 校园邮箱');
  const ip = clientIp(c.request);
  const bypass = devAuthBypass(c.env, c.url);

  // 登录不挂 Turnstile（用户拍板的方案 A）：
  // 能收到校园邮箱验证码，已经同时证明了"真人"与"邮箱所有权"；
  // Turnstile 仍然放在提交资料与权利投诉两处，挡刷量与匿名滥用。

  if (await isLocked(c.env, `login:${email}`)) {
    fail(429, 'DEVICE_LOCKED');
  }
  const perMinute = await consume(c.env, `code:min:${email}`, 1, 60);
  if (!perMinute.allowed) fail(429, 'RATE_LIMITED', '请 1 分钟后再试');
  const perHour = await consume(c.env, `code:hour:${email}`, 5, 3600);
  if (!perHour.allowed) fail(429, 'RATE_LIMITED', '该邮箱 1 小时内最多 5 次，请稍后再试');
  // 按 IP 的限额是给公网用的；本地开发/E2E 会在一小时内用很多邮箱登录，
  // 开发模式下跳过 IP 维度的计数，邮箱维度照旧（生产环境不受影响）。
  if (!bypass) {
    const perIp = await consume(c.env, `code:ip:${ip}`, 20, 3600);
    if (!perIp.allowed) fail(429, 'RATE_LIMITED', '请求过于频繁，请稍后再试');
  }

  const code = generateOtp();
  const secret = c.env.SESSION_SECRET || 'chuandeng-dev-secret';
  const now = nowSec();
  await putCode(c.env.DB, {
    email,
    purpose: 'login',
    codeHash: await hashOtp(secret, email, code),
    expiresAt: now + OTP_TTL_SEC,
    now,
  });

  if (bypass) {
    console.log(`[dev] 登录验证码 ${email} -> ${code}`);
    return json({ ok: true, dev_code: code, note: '本地开发模式：验证码直接返回，生产环境不会这样。' });
  }

  requireMailConfig(c.env);
  const { sent } = await sendOtpEmail(c.env, email, code);
  if (!sent) {
    await deleteCode(c.env.DB, email, 'login');
    fail(502, 'INTERNAL', '验证码邮件发送失败，请稍后重试或联系管理员');
  }
  return json({ ok: true });
}

export async function verifyCode(c: ApiContext): Promise<Response> {
  const body = await readJson<{ email?: unknown; code?: unknown }>(c.request);
  const email = normalizeEduEmail(body.email);
  if (!email) fail(400, 'BAD_REQUEST', '请使用 @stu.xmu.edu.cn 或 @xmu.edu.cn 校园邮箱');
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!CODE_RE.test(code)) fail(400, 'CODE_INVALID');

  if (await isLocked(c.env, `login:${email}`)) fail(429, 'DEVICE_LOCKED');

  const now = nowSec();
  const row = await getCode(c.env.DB, email, 'login');
  if (!row || row.expires_at < now) {
    fail(400, 'CODE_INVALID', '验证码已过期，请重新获取');
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await lock(c.env, `login:${email}`, OTP_LOCK_SEC);
    await deleteCode(c.env.DB, email, 'login');
    fail(429, 'DEVICE_LOCKED');
  }

  const secret = c.env.SESSION_SECRET || 'chuandeng-dev-secret';
  const expected = await hashOtp(secret, email, code);
  if (!constantTimeEqual(expected, row.code_hash)) {
    const attempts = await bumpAttempts(c.env.DB, email, 'login');
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await lock(c.env, `login:${email}`, OTP_LOCK_SEC);
      await deleteCode(c.env.DB, email, 'login');
      fail(429, 'DEVICE_LOCKED');
    }
    fail(400, 'CODE_INVALID');
  }

  await deleteCode(c.env.DB, email, 'login');
  await unlock(c.env, `login:${email}`);

  let user = await findUserByEmail(c.env.DB, email);
  if (!user) {
    const { studentId, enrollYear } = parseStudentId(email);
    user = await createUser(c.env.DB, { email, studentId, enrollYear, now });
    await writeAudit(c.env.DB, {
      actorId: user.id,
      action: 'user_created',
      targetType: 'user',
      targetId: user.id,
      payload: { method: 'edu_email' },
      now,
    });
  }

  const standing = await c.env.DB.prepare(
    'SELECT strikes, suspended_until, banned FROM submitter_standing WHERE user_id = ?',
  )
    .bind(user.id)
    .first<{ strikes: number; suspended_until: number | null; banned: number }>();
  if (user.status !== 'active' || standing?.banned === 1) {
    fail(403, 'ACCOUNT_SUSPENDED');
  }
  if (standing?.suspended_until && standing.suspended_until > now) {
    fail(403, 'ACCOUNT_SUSPENDED', '提交权限已被暂停，登录暂不可用');
  }

  await touchLogin(c.env.DB, user.id, now);
  const secure = c.url.protocol === 'https:';
  const cookie = await createSession(c.env, user.id, user.role, secure, 'code');
  return json(
    { user: publicUser({ ...user, last_login_at: now }) },
    200,
    { 'set-cookie': cookie },
  );
}

/**
 * 密码登录：所有"设置过密码"的账号都能用，不再只限预置测试账号。
 * 首次登录不能走这里——密码只有在登录后（先用邮箱验证码登录）才能设置，
 * 所以没有 password_hash 的账号在这里必然失败，结构上保证了"首次必须用验证码"。
 * 另做账号 / IP 限流与失败锁定。
 */
export async function passwordLogin(c: ApiContext): Promise<Response> {
  const body = await readJson<{ email?: unknown; password?: unknown }>(c.request);
  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!email || !password) fail(400, 'BAD_REQUEST', '请输入账号和密码');

  if (await isLocked(c.env, `login:${email}`)) fail(429, 'DEVICE_LOCKED');
  const perAccount = await consume(c.env, `pw:acct:${email}`, 10, 60);
  if (!perAccount.allowed) fail(429, 'RATE_LIMITED', '尝试过于频繁，请稍后再试');
  const perIp = await consume(c.env, `pw:ip:${clientIp(c.request)}`, 60, 3600);
  if (!perIp.allowed) fail(429, 'RATE_LIMITED', '请求过于频繁，请稍后再试');

  const user = await findUserByEmail(c.env.DB, email);
  const ok = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !ok) {
    const failures = await consume(c.env, `pw:fail:${email}`, 5, 15 * 60);
    if (failures.count >= 5) await lock(c.env, `login:${email}`, 30 * 60);
    // 不区分"账号不存在"与"还没设置密码"，避免被用来枚举账号；
    // 首次登录的提示由登录页常驻文案给出。
    fail(401, 'ACCOUNT_INVALID', '邮箱或密码不正确。首次登录请使用邮箱验证码，登录后可在「我的」设置密码。');
  }

  const now = nowSec();
  const standing = await c.env.DB.prepare(
    'SELECT strikes, suspended_until, banned FROM submitter_standing WHERE user_id = ?',
  )
    .bind(user.id)
    .first<{ strikes: number; suspended_until: number | null; banned: number }>();
  if (user.status !== 'active' || standing?.banned === 1) {
    fail(403, 'ACCOUNT_SUSPENDED');
  }
  if (standing?.suspended_until && standing.suspended_until > now) {
    fail(403, 'ACCOUNT_SUSPENDED', '提交权限已被暂停，登录暂不可用');
  }

  await touchLogin(c.env.DB, user.id, now);
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'login_password',
    targetType: 'user',
    targetId: user.id,
    payload: { method: 'password' },
    now,
  });
  const secure = c.url.protocol === 'https:';
  const cookie = await createSession(c.env, user.id, user.role, secure, 'password');
  return json(
    { user: publicUser({ ...user, last_login_at: now }) },
    200,
    { 'set-cookie': cookie },
  );
}

/** 设置 / 修改登录密码：必须已登录；首次登录仍然只能走邮箱验证码 */
export async function setPassword(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const session = await readSession(c.env, c.request);
  const body = await readJson<{ current_password?: unknown; new_password?: unknown }>(c.request);
  const next = typeof body.new_password === 'string' ? body.new_password : '';
  if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX) {
    fail(400, 'BAD_REQUEST', `密码长度需为 ${PASSWORD_MIN}–${PASSWORD_MAX} 位`);
  }

  const perUser = await consume(c.env, `pw:set:${user.id}`, 10, 10 * 60);
  if (!perUser.allowed) fail(429, 'RATE_LIMITED', '操作过于频繁，请 10 分钟后再试');

  const hasPassword = Boolean(user.password_hash);
  // 验证码登录的会话本身就是"邮箱在手"的证明：忘记密码时可以不带旧密码直接重设。
  // 密码登录的会话必须提供当前密码，避免会话被借走后被改掉密码。
  const viaCode = session?.data.method === 'code';
  if (hasPassword && !viaCode) {
    const current = typeof body.current_password === 'string' ? body.current_password : '';
    if (!current) {
      fail(400, 'BAD_REQUEST', '请输入当前密码；忘记密码请退出后用邮箱验证码登录，再回来重设');
    }
    const failures = await consume(c.env, `pw:set:fail:${user.id}`, 5, 15 * 60);
    if (!failures.allowed) fail(429, 'DEVICE_LOCKED');
    if (!(await verifyPassword(current, user.password_hash ?? null))) {
      fail(400, 'ACCOUNT_INVALID', '当前密码不正确');
    }
  }

  const now = nowSec();
  await setPasswordHash(c.env.DB, user.id, await hashPassword(next));
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: hasPassword ? 'password_changed' : 'password_set',
    targetType: 'user',
    targetId: user.id,
    payload: { method: viaCode ? 'code' : 'password' },
    now,
  });
  return json({ ok: true, has_password: true });
}

export async function logout(c: ApiContext): Promise<Response> {
  const secure = c.url.protocol === 'https:';
  const cookie = await destroySession(c.env, c.request, secure);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

export async function me(c: ApiContext): Promise<Response> {
  const user = await loadUser(c.env, c.request);
  if (!user) return json({ error: { code: 'UNAUTHORIZED', message: '请先登录' } }, 401);
  return json({ user: publicUser(user) });
}

export async function config(c: ApiContext): Promise<Response> {
  return json({
    edu_domain: 'stu.xmu.edu.cn',
    turnstile_site_key: c.env.TURNSTILE_SITE_KEY ?? null,
    dev_mode: devAuthBypass(c.env, c.url),
  });
}

/** 更新 GitHub 用户名（release 预填链接需要 owner） */
export async function updateProfile(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<{ github_login?: unknown }>(c.request);
  const raw = str(body.github_login, 'github_login', { min: 1, max: 39 });
  const login = raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login)) {
    fail(400, 'BAD_REQUEST', 'GitHub 用户名只允许字母、数字与连字符');
  }
  await c.env.DB.prepare('UPDATE users SET github_login = ? WHERE id = ?').bind(login, user.id).run();
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'update_github_login',
    targetType: 'user',
    targetId: user.id,
    payload: { github_login: login },
    now: nowSec(),
  });
  return json({ ok: true, github_login: login });
}
