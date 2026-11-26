import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson, str, clientIp } from '../lib/http';
import { devAuthBypass } from '../lib/dev';
import { nowSec } from '../lib/time';
import { consume, isLocked, lock, unlock } from '../lib/rate-limit';
import { assertTurnstile } from '../auth/turnstile';
import { findSubmissionById, findSubmissionJoined } from '../db/submissions';
import { createClaimAndSuspend, findClaim } from '../db/rights';
import { sendRightsReceipt, sendSubmitterNotice } from '../auth/email';
import { getCode, putCode, deleteCode, bumpAttempts } from '../db/email-codes';
import { generateOtp, hashOtp, constantTimeEqual } from '../lib/crypto';
import { OTP_LOCK_SEC, OTP_MAX_ATTEMPTS, OTP_TTL_SEC } from '../env';
import { RIGHTS_CLAIM_TYPES } from '../../shared/types';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const CLAIM_TYPES = RIGHTS_CLAIM_TYPES.map((t) => t.value) as string[];

/** 免登录的权利人通道。INV-6：提交即下架。 */
export async function create(c: ApiContext): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(c.request);
  const ip = clientIp(c.request);
  const bypass = devAuthBypass(c.env, c.url);

  await assertTurnstile(
    c.env,
    typeof body.turnstileToken === 'string' ? body.turnstileToken : null,
    ip,
    bypass,
  );

  // 开发模式下不做 IP 维度限流：E2E 会从同一个 localhost 打很多次请求
  if (!bypass) {
    const perIp = await consume(c.env, `rights:ip:${ip}`, 5, 3600);
    if (!perIp.allowed) fail(429, 'RATE_LIMITED', '投诉提交过于频繁，请稍后再试');
  }

  const submissionId = str(body.submission_id, 'submission_id', { min: 1, max: 64 });
  const claimType = String(body.claim_type ?? '');
  if (!CLAIM_TYPES.includes(claimType)) fail(400, 'BAD_REQUEST', '请选择权利类型');
  const contactEmail = String(body.contact_email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(contactEmail)) fail(400, 'BAD_REQUEST', '请填写可用的联系邮箱');
  const statement = str(body.statement, 'statement', { min: 10, max: 2000 });
  const evidenceUrl = optionalStr(body.evidence_url, 'evidence_url', 500);
  if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl)) {
    fail(400, 'BAD_REQUEST', '凭证链接需为 http(s) 地址');
  }

  const target = await findSubmissionById(c.env.DB, submissionId);
  if (!target) fail(404, 'NOT_FOUND', '找不到这个条目，请确认链接是否正确');

  const now = nowSec();
  const ticket = await createClaimAndSuspend(c.env.DB, {
    submissionId,
    claimType,
    evidenceUrl,
    contactEmail,
    statement,
    now,
  });

  const title = target.title;
  // 邮件是尽力而为：发不出去也不影响"已下架"这个事实
  const tasks: Promise<unknown>[] = [
    sendRightsReceipt(c.env, contactEmail, ticket, title).catch(() => false),
  ];
  const submitter = await c.env.DB.prepare('SELECT edu_email FROM users WHERE id = ?')
    .bind(target.submitter_id)
    .first<{ edu_email: string }>();
  if (submitter?.edu_email) {
    tasks.push(sendSubmitterNotice(c.env, submitter.edu_email, { title, ticket }).catch(() => false));
  }
  c.ctx.waitUntil(Promise.all(tasks));

  return json(
    {
      ok: true,
      ticket,
      notice: '该条目已立即暂时下架。我们会在 24 小时内响应，48 小时内处置完毕。',
      tracking_note: '请用这个工单号 + 联系邮箱查询进度。',
    },
    201,
  );
}

/** 投诉表单用来确认条目存在，只回标题/课程，不回下载链接 */
export async function target(c: ApiContext): Promise<Response> {
  const ip = clientIp(c.request);
  if (!devAuthBypass(c.env, c.url)) {
    await consume(c.env, `rights:lookup:${ip}`, 60, 3600);
  }
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND', '找不到这个条目');
  return json({
    id: row.id,
    title: row.title,
    course_code: row.course_code,
    status: row.status,
  });
}

/** 查询进度第一步：只对"工单号 + 联系邮箱"匹配的情况发验证码，但响应恒定，避免枚举 */
export async function trackRequest(c: ApiContext): Promise<Response> {
  const body = await readJson<{ ticket?: unknown; email?: unknown }>(c.request);
  const ticket = String(body.ticket ?? '').trim().toUpperCase();
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!ticket || !EMAIL_RE.test(email)) fail(400, 'BAD_REQUEST', '请填写工单号与联系邮箱');

  const ip = clientIp(c.request);
  if (!devAuthBypass(c.env, c.url)) {
    const perIp = await consume(c.env, `rights:track:ip:${ip}`, 20, 3600);
    if (!perIp.allowed) fail(429, 'RATE_LIMITED');
  }

  if (await isLocked(c.env, `rights:track:${ticket}`)) fail(429, 'DEVICE_LOCKED');

  const claim = await findClaim(c.env.DB, ticket);
  if (claim && claim.contact_email.toLowerCase() === email) {
    const code = generateOtp();
    const secret = c.env.SESSION_SECRET || 'chuandeng-dev-secret';
    const now = nowSec();
    await putCode(c.env.DB, {
      email,
      purpose: 'rights_track',
      codeHash: await hashOtp(secret, email, code),
      expiresAt: now + OTP_TTL_SEC,
      now,
    });
    if (devAuthBypass(c.env, c.url)) {
      console.log(`[dev] 工单查询验证码 ${ticket} ${email} -> ${code}`);
      return json({ ok: true, dev_code: code, note: '本地开发模式：验证码直接返回。' });
    }
    const { sendOtpEmail } = await import('../auth/email');
    const { sent } = await sendOtpEmail(c.env, email, code);
    if (!sent) fail(502, 'INTERNAL', '邮件发送失败，请稍后重试');
  }
  return json({ ok: true, note: '如果工单号与邮箱匹配，我们会发一封验证码邮件。' });
}

export async function trackVerify(c: ApiContext): Promise<Response> {
  const body = await readJson<{ ticket?: unknown; email?: unknown; code?: unknown }>(c.request);
  const ticket = String(body.ticket ?? '').trim().toUpperCase();
  const email = String(body.email ?? '').trim().toLowerCase();
  const code = String(body.code ?? '').trim();
  if (!ticket || !EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
    fail(400, 'CODE_INVALID');
  }
  if (await isLocked(c.env, `rights:track:${ticket}`)) fail(429, 'DEVICE_LOCKED');

  const claim = await findClaim(c.env.DB, ticket);
  if (!claim || claim.contact_email.toLowerCase() !== email) {
    fail(404, 'RIGHTS_EMAIL_MISMATCH');
  }
  const row = await getCode(c.env.DB, email, 'rights_track');
  if (!row || row.expires_at < nowSec()) fail(400, 'CODE_INVALID', '验证码已过期');
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await lock(c.env, `rights:track:${ticket}`, OTP_LOCK_SEC);
    await deleteCode(c.env.DB, email, 'rights_track');
    fail(429, 'DEVICE_LOCKED');
  }
  const secret = c.env.SESSION_SECRET || 'chuandeng-dev-secret';
  const expected = await hashOtp(secret, email, code);
  if (!constantTimeEqual(expected, row.code_hash)) {
    const attempts = await bumpAttempts(c.env.DB, email, 'rights_track');
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await lock(c.env, `rights:track:${ticket}`, OTP_LOCK_SEC);
      await deleteCode(c.env.DB, email, 'rights_track');
      fail(429, 'DEVICE_LOCKED');
    }
    fail(400, 'CODE_INVALID');
  }
  await deleteCode(c.env.DB, email, 'rights_track');
  await unlock(c.env, `rights:track:${ticket}`);

  const full = await findSubmissionJoined(c.env.DB, claim.submission_id);
  return json({
    ticket: claim.id,
    claim_type: claim.claim_type,
    status: claim.status,
    created_at: claim.created_at,
    resolved_at: claim.resolved_at,
    resolution: claim.resolution,
    submission: full
      ? { id: full.id, title: full.title, course_code: full.course_code, status: full.status }
      : null,
  });
}
