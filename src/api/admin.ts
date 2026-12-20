import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireAdmin } from '../auth/guard';
import {
  findSubmissionById,
  findSubmissionJoined,
  listArbitrations,
  listForAdmin,
  setSubmissionStatus,
} from '../db/submissions';
import { listReviews } from '../db/reviews';
import { listAudit, recentAudit, writeAudit } from '../db/audit';
import { adminOverview } from '../db/stats';
import { listClaims, resolveClaim } from '../db/rights';
import {
  createWhitelist,
  listWhitelist,
  findActiveWhitelist,
  revokeWhitelist,
} from '../db/whitelist';
import { listUsers, setUserRole, setUserStatus, findUserById } from '../db/users';
import { maskEmail, normalizeCourseCode } from '../../shared/naming';
import { materialTypeFromDb, parseJsonArray, parseJsonObject } from '../db/map';
import { STATUSES } from '../../shared/types';
import { normalizeCollegeList } from '../../shared/colleges';
import { getQuota, getQuotasForUsers } from '../quota';

function paging(c: ApiContext): { limit: number; offset: number } {
  const q = c.url.searchParams;
  const limit = Math.min(100, Math.max(1, Number(q.get('limit') ?? 20) || 20));
  const offset = Math.max(0, Number(q.get('offset') ?? 0) || 0);
  return { limit, offset };
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** 审计里的旧邮箱也脱敏，避免学号出现在后台历史记录 */
function redactPayload(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(EMAIL_RE, (m) => maskEmail(m));
  if (Array.isArray(value)) return value.map(redactPayload);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactPayload(v);
    }
    return out;
  }
  return value;
}

export async function overview(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const [stats, audits] = await Promise.all([adminOverview(c.env.DB), recentAudit(c.env.DB, 8)]);
  return json({
    stats,
    recent_audit: audits.map((a) => ({
      id: a.id,
      actor_id: a.actor_id,
      action: a.action,
      target_type: a.target_type,
      target_id: a.target_id,
      created_at: a.created_at,
      payload: redactPayload(parseJsonObject(a.payload)),
    })),
  });
}

export async function arbitrations(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const { items, total } = await listArbitrations(c.env.DB, limit, offset);
  return json({
    items: items.map((r) => ({
      id: r.id,
      title: r.title,
      course_code: r.course_code,
      term: r.term,
      material_type: materialTypeFromDb(r.material_type),
      submitter_github: r.submitter_github,
      created_at: r.created_at,
      asset_size: r.asset_size,
      content_kind: r.content_kind,
      source_type: r.source_type,
    })),
    total,
    limit,
    offset,
  });
}

/** 仲裁详情：管理员可以看到双方结论 */
export async function arbitrationDetail(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const row = await findSubmissionJoined(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  const reviews = await listReviews(c.env.DB, row.id);
  const audits = await listAudit(c.env.DB, {
    targetType: 'submission',
    targetId: row.id,
    limit: 30,
    offset: 0,
  });
  return json({
    item: {
      id: row.id,
      title: row.title,
      description: row.description,
      course_code: row.course_code,
      course_name: row.course_name,
      teacher: row.teacher,
      term: row.term,
      material_type: materialTypeFromDb(row.material_type),
      tags: parseJsonArray(row.tags),
      quoted_sources: parseJsonObject(row.quoted_sources),
      source_type: row.source_type,
      evidence_url: row.evidence_url,
      download_url: row.download_url,
      asset_name: row.asset_name,
      asset_size: row.asset_size,
      sha256: row.sha256,
      repo_owner: row.repo_owner,
      repo_name: row.repo_name,
      tag: row.tag,
      submitter_github: row.submitter_github,
      status: row.status,
      created_at: row.created_at,
      declared_at: row.declared_at,
      declared_ip: row.declared_ip,
      verify_warnings: parseJsonArray(row.verify_warnings),
      verify_mocked: row.verify_mocked,
      needs_arbitration: row.needs_arbitration,
      teacher_authorized: row.teacher_authorized === 1,
      content_kind: row.content_kind,
      source_url: row.source_url,
      college: row.college,
      colleges: normalizeCollegeList(row.colleges, row.college),
      department: row.department,
      preview_url: row.preview_url,
    },
    reviews: reviews.map((r) => ({
      id: r.id,
      reviewer_github: r.reviewer_github,
      decision: r.decision,
      reason_codes: parseJsonArray(r.reason_codes),
      notes: r.notes,
      suggested_category: r.suggested_category,
      created_at: r.created_at,
    })),
    audit: audits.items.map((a) => ({
      id: a.id,
      actor_id: a.actor_id,
      action: a.action,
      created_at: a.created_at,
      payload: redactPayload(parseJsonObject(a.payload)),
    })),
  });
}

export async function arbitrate(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.status !== 'pending' || row.needs_arbitration !== 1) {
    fail(400, 'BAD_REQUEST', '这条不在待仲裁状态');
  }
  const body = await readJson<{ decision?: unknown; notes?: unknown }>(c.request);
  const decision = body.decision === 'publish' ? 'publish' : body.decision === 'reject' ? 'reject' : null;
  if (!decision) fail(400, 'BAD_REQUEST', 'decision 只能是 publish 或 reject');
  const notes = optionalStr(body.notes, 'notes', 2000);
  if (!notes) fail(400, 'BAD_REQUEST', '仲裁必须写明理由');

  const now = nowSec();
  const nextStatus = decision === 'publish' ? 'published' : 'rejected';
  await setSubmissionStatus(c.env.DB, row.id, nextStatus, now, { publishedAt: decision === 'publish' ? now : null });
  await c.env.DB.prepare(
    'UPDATE submissions SET needs_arbitration = 0, arbitrated_at = ?, arbitrated_by = ? WHERE id = ?',
  )
    .bind(now, admin.id, row.id)
    .run();

  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: decision === 'publish' ? 'arbitrate_publish' : 'arbitrate_reject',
    targetType: 'submission',
    targetId: row.id,
    payload: { notes, status: nextStatus },
    now,
  });
  return json({ ok: true, status: nextStatus });
}

export async function submissions(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const data = await listForAdmin(c.env.DB, {
    q: c.url.searchParams.get('q'),
    status: c.url.searchParams.get('status'),
    limit,
    offset,
  });
  return json({
    items: data.items.map((r) => ({
      id: r.id,
      title: r.title,
      course_code: r.course_code,
      term: r.term,
      material_type: materialTypeFromDb(r.material_type),
      status: r.status,
      submitter_github: r.submitter_github,
      created_at: r.created_at,
      published_at: r.published_at,
      needs_arbitration: r.needs_arbitration,
      asset_size: r.asset_size,
      content_kind: r.content_kind,
    })),
    total: data.total,
    limit,
    offset,
  });
}

export async function submissionDetail(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  return arbitrationDetail(c);
}

export async function forceStatus(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  const body = await readJson<{ status?: unknown; reason?: unknown }>(c.request);
  const status = String(body.status ?? '');
  if (!(STATUSES as readonly string[]).includes(status)) fail(400, 'BAD_REQUEST', '状态不合法');
  const reason = optionalStr(body.reason, 'reason', 500);
  if ((status === 'removed' || status === 'suspended') && !reason) {
    fail(400, 'BAD_REQUEST', '下架或挂起必须写明理由');
  }
  const now = nowSec();
  await setSubmissionStatus(c.env.DB, row.id, status, now, { publishedAt: status === 'published' ? now : null });
  if (row.needs_arbitration === 1) {
    await c.env.DB.prepare('UPDATE submissions SET needs_arbitration = 0, arbitrated_at = ?, arbitrated_by = ? WHERE id = ?')
      .bind(now, admin.id, row.id)
      .run();
  }
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: 'force_status',
    targetType: 'submission',
    targetId: row.id,
    payload: { from: row.status, to: status, reason },
    now,
  });
  return json({ ok: true, status });
}

export async function whitelist(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const data = await listWhitelist(c.env.DB, {
    q: c.url.searchParams.get('q'),
    status: c.url.searchParams.get('status'),
    limit,
    offset,
  });
  return json({ items: data.items, total: data.total, limit, offset });
}

export async function addWhitelist(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const courseCode = normalizeCourseCode(str(body.course_code, 'course_code', { min: 1, max: 64 }));
  const teacherName = str(body.teacher_name, 'teacher_name', { min: 1, max: 60 });
  const evidenceUrl = optionalStr(body.evidence_url, 'evidence_url', 500);
  const evidenceNote = optionalStr(body.evidence_note, 'evidence_note', 500);
  if (!evidenceUrl && !evidenceNote) {
    fail(400, 'BAD_REQUEST', '必须留下授权凭证：链接，或"谁、何时、在哪说的"的记录');
  }
  if (evidenceUrl && !/^https?:\/\//i.test(evidenceUrl)) {
    fail(400, 'BAD_REQUEST', '凭证链接需为 http(s) 地址');
  }
  const existing = await findActiveWhitelist(c.env.DB, courseCode, teacherName);
  if (existing) fail(400, 'BAD_REQUEST', '这门课的这个教师已经授权过了');

  const now = nowSec();
  const id = crypto.randomUUID();
  await createWhitelist(c.env.DB, {
    id,
    courseCode,
    teacherName,
    evidenceUrl,
    evidenceNote,
    grantedBy: admin.id,
    now,
  });
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: 'grant_teacher_auth',
    targetType: 'teacher_whitelist',
    targetId: id,
    payload: { course_code: courseCode, teacher_name: teacherName, evidence_url: evidenceUrl, evidence_note: evidenceNote },
    now,
  });
  return json({ ok: true, id }, 201);
}

export async function revokeAuth(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<{ reason?: unknown }>(c.request).catch(() => ({ reason: undefined }));
  const reason = optionalStr(body.reason, 'reason', 500);
  const result = await revokeWhitelist(c.env.DB, {
    id: c.params.id ?? '',
    adminId: admin.id,
    now: nowSec(),
    reason,
  });
  if (!result.row) fail(404, 'NOT_FOUND');
  return json({ ok: true, affected_submissions: result.affected, course_code: result.row?.course_code, teacher_name: result.row?.teacher_name });
}

export async function rights(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const data = await listClaims(c.env.DB, {
    status: c.url.searchParams.get('status'),
    limit,
    offset,
  });
  return json({
    items: data.items.map((r) => ({
      id: r.id,
      submission_id: r.submission_id,
      submission_title: r.submission_title,
      submission_status: r.submission_status,
      claim_type: r.claim_type,
      evidence_url: r.evidence_url,
      contact_email: r.contact_email,
      statement: r.statement,
      status: r.status,
      created_at: r.created_at,
      resolved_at: r.resolved_at,
      resolution: r.resolution,
    })),
    total: data.total,
    limit,
    offset,
  });
}

export async function resolveRights(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<{ decision?: unknown; resolution?: unknown }>(c.request);
  const decision = body.decision === 'upheld' ? 'upheld' : body.decision === 'rejected' ? 'rejected' : null;
  if (!decision) fail(400, 'BAD_REQUEST', 'decision 只能是 upheld 或 rejected');
  const resolution = str(body.resolution, 'resolution', { min: 2, max: 2000 });
  const result = await resolveClaim(c.env.DB, {
    claimId: c.params.id ?? '',
    decision,
    resolution,
    adminId: admin.id,
    now: nowSec(),
  });
  if (!result) fail(404, 'NOT_FOUND');
  return json({ ok: true, ...result });
}

export async function users(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const data = await listUsers(c.env.DB, { q: c.url.searchParams.get('q'), limit, offset });
  const quotas = await getQuotasForUsers(c.env.DB, data.items, nowSec());
  return json({
    items: data.items.map((u) => ({
      id: u.id,
      edu_email: u.edu_email,
      display_name: u.display_name,
      role: u.role,
      status: u.status,
      is_owner: u.is_owner === 1,
      probation: u.probation === 1,
      created_at: u.created_at,
      last_login_at: u.last_login_at,
      quota: quotas.get(u.id) ?? null,
    })),
    total: data.total,
    limit,
    offset,
  });
}

export async function changeQuota(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const target = c.params.id ?? '';
  const targetUser = await findUserById(c.env.DB, target);
  if (!targetUser) fail(404, 'NOT_FOUND');
  const body = await readJson<{ daily_limit?: unknown; monthly_limit?: unknown }>(c.request);
  const parseLimit = (raw: unknown, field: string): number | null => {
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 10000) {
      fail(400, 'BAD_REQUEST', `${field} 必须是 0–10000 的整数，留空表示自动`);
    }
    return n;
  };
  const daily = parseLimit(body.daily_limit, '每日额度');
  const monthly = parseLimit(body.monthly_limit, '每月额度');
  await c.env.DB.prepare(
    'UPDATE users SET quota_daily_limit = ?, quota_monthly_limit = ? WHERE id = ?',
  )
    .bind(daily, monthly, target)
    .run();
  const quota = await getQuota(c.env.DB, target, nowSec());
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: 'set_quota',
    targetType: 'user',
    targetId: target,
    payload: { daily_limit: daily, monthly_limit: monthly },
    now: nowSec(),
  });
  return json({ ok: true, quota });
}

export async function changeRole(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<{ role?: unknown }>(c.request);
  const role = String(body.role ?? '');
  if (!['student', 'reviewer', 'admin'].includes(role)) fail(400, 'BAD_REQUEST', '角色不合法');
  const target = c.params.id ?? '';
  if (target === admin.id && role !== 'admin') {
    fail(400, 'BAD_REQUEST', '不能撤销自己的管理员权限，请让另一位管理员操作');
  }
  await setUserRole(c.env.DB, target, role as 'student' | 'reviewer' | 'admin');
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: 'grant_role',
    targetType: 'user',
    targetId: target,
    payload: { role },
    now: nowSec(),
  });
  return json({ ok: true, role });
}

export async function changeUserStatus(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const body = await readJson<{ status?: unknown; reason?: unknown }>(c.request);
  const status = String(body.status ?? '');
  if (!['active', 'suspended'].includes(status)) fail(400, 'BAD_REQUEST', '状态不合法');
  const target = c.params.id ?? '';
  if (target === admin.id) fail(400, 'BAD_REQUEST', '不能封禁自己');
  const reason = optionalStr(body.reason, 'reason', 500);
  await setUserStatus(c.env.DB, target, status as 'active' | 'suspended');
  await writeAudit(c.env.DB, {
    actorId: admin.id,
    action: status === 'suspended' ? 'ban_user' : 'unban_user',
    targetType: 'user',
    targetId: target,
    payload: { reason },
    now: nowSec(),
  });
  return json({ ok: true, status });
}

export async function auditLog(c: ApiContext): Promise<Response> {
  await requireAdmin(c.env, c.request);
  const { limit, offset } = paging(c);
  const q = c.url.searchParams;
  const data = await listAudit(c.env.DB, {
    targetType: q.get('target_type'),
    targetId: q.get('target_id'),
    actorId: q.get('actor_id'),
    action: q.get('action'),
    q: q.get('q'),
    limit,
    offset,
  });
  return json({
    items: data.items.map((a) => ({
      id: a.id,
      actor_id: a.actor_id,
      actor_label: a.actor_label,
      action: a.action,
      target_type: a.target_type,
      target_id: a.target_id,
      target_label: a.target_label,
      payload: redactPayload(parseJsonObject(a.payload)),
      created_at: a.created_at,
    })),
    total: data.total,
    limit,
    offset,
  });
}
