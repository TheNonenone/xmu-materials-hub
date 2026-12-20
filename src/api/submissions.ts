import type { ApiContext } from '../env';
import { clientIp, fail, HttpError, json, optionalStr, readJson, str } from '../lib/http';
import { devAuthBypass, devGithubMock } from '../lib/dev';
import { assertTurnstile } from '../auth/turnstile';
import { nowSec } from '../lib/time';
import { consume } from '../lib/rate-limit';
import { requireUser } from '../auth/guard';
import {
  ASSET_RE,
  MAX_ASSET_BYTES,
  REPO_RE,
  SHA256_RE,
  TAG_RE,
  ALLOWED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  buildNaming,
  buildPrefillLinks,
  fileExtension,
  isValidAssetSize,
  normalizeAssetFileName,
  normalizeCourseCode,
  normalizeExtension,
  normalizeTerm,
  parseReleaseUrl,
} from '../../shared/naming';
import { MATERIAL_TYPE_VALUES } from '../../shared/types';
import { normalizeCollegeList } from '../../shared/colleges';
import { parseCollegesFromBody, parseCommitments, parseSubmissionMeta, type SubmissionMeta } from './metadata';
import { materialTypeFromDb } from '../db/map';
import { verifyRelease, type VerifyInput, type VerifyResult } from '../github/validate';
import { releasePageUrl } from '../github/client';
import {
  findSubmissionBySha,
  findSubmissionBySourceUrl,
  findSubmissionById,
  insertSubmission,
  listMine,
  updateSubmissionMeta,
} from '../db/submissions';
import { findActiveWhitelist } from '../db/whitelist';
import { scanText } from '../db/blocklist';
import { ensureCourse } from '../db/courses';
import { writeAudit } from '../db/audit';
import { deleteReviews, listReviews } from '../db/reviews';
import { setGithubLogin } from '../db/users';
import { parseJsonArray } from '../db/map';

interface FileRef {
  repo_owner: string;
  repo_name: string;
  tag: string;
  asset_name: string;
  asset_size: number;
  sha256: string;
}

const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function parseFileRef(body: Record<string, unknown>): FileRef {
  const repo_owner = str(body.repo_owner, 'repo_owner', { min: 1, max: 39 });
  const repo_name = str(body.repo_name, 'repo_name', { min: 1, max: 100 });
  const tag = str(body.tag, 'tag', { min: 1, max: 64 });
  const asset_name = str(body.asset_name, 'asset_name', { min: 1, max: 200 });
  const asset_size = body.asset_size;
  const sha256 = String(body.sha256 ?? '').toLowerCase();

  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(repo_owner)) fail(400, 'REPO_NOT_FOUND', 'GitHub 用户名不合法');
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo_name)) fail(400, 'REPO_NOT_FOUND', '仓库名不合法');
  if (!TAG_RE.test(tag)) fail(400, 'NAME_INVALID', 'tag 不符合规范，请用页面生成的名称');
  if (!ASSET_RE.test(asset_name)) fail(400, 'NAME_INVALID', '资产名不符合规范，请用页面生成的名称');
  if (!isValidAssetSize(asset_size)) fail(400, 'BAD_REQUEST', '文件大小不合法（上限 2GiB）');
  if (!SHA256_RE.test(sha256)) fail(400, 'BAD_REQUEST', '文件哈希不合法');
  return { repo_owner, repo_name, tag, asset_name, asset_size, sha256 };
}

function toVerifyInput(f: FileRef): VerifyInput {
  return {
    repoOwner: f.repo_owner,
    repoName: f.repo_name,
    tag: f.tag,
    assetName: f.asset_name,
    assetSize: f.asset_size,
    sha256: f.sha256,
  };
}

function checkExtension(filename: string): { ext: string } {
  const ext = normalizeExtension(filename) || fileExtension(filename);
  if (!ext) fail(400, 'NAME_INVALID', '文件需要带扩展名');
  if ((BLOCKED_EXTENSIONS as readonly string[]).includes(ext)) {
    fail(400, 'NAME_INVALID', `不允许的文件类型：.${ext}`);
  }
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    fail(400, 'NAME_INVALID', `不支持的扩展名：.${ext}。允许：${ALLOWED_EXTENSIONS.join(' ')}`);
  }
  return { ext };
}

async function assertCanSubmit(env: ApiContext['env'], userId: string): Promise<void> {
  const standing = await env.DB.prepare(
    'SELECT u.role, u.is_owner, u.probation, s.strikes, s.suspended_until, s.banned FROM users u LEFT JOIN submitter_standing s ON s.user_id = u.id WHERE u.id = ?',
  )
    .bind(userId)
    .first<{
      role: string;
      is_owner: number;
      probation: number;
      strikes: number | null;
      suspended_until: number | null;
      banned: number | null;
    }>();
  if (standing && standing.probation === 1 && standing.role === 'student' && standing.is_owner === 0) {
    fail(403, 'QUIZ_REQUIRED');
  }
  if (standing?.banned === 1) fail(403, 'ACCOUNT_SUSPENDED', '账号已被封禁');
  if (standing?.suspended_until && standing.suspended_until > nowSec()) {
    const until = new Date(standing.suspended_until * 1000).toLocaleDateString('zh-CN');
    fail(403, 'ACCOUNT_SUSPENDED', `提交权限暂停至 ${until}`);
  }
}

async function teacherCheck(
  env: ApiContext['env'],
  meta: Pick<SubmissionMeta, 'material_type' | 'course_code' | 'teacher'>,
): Promise<boolean> {
  if (meta.material_type !== 'teacher_slides') return false;
  if (!meta.teacher) fail(400, 'NO_TEACHER_AUTH', '教师课件必须填写授课教师');
  const wl = await findActiveWhitelist(env.DB, meta.course_code, meta.teacher);
  if (!wl) fail(400, 'NO_TEACHER_AUTH');
  return true;
}

/** 第 2 步：生成规范名与两个预填链接 */
export async function naming(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);
  const body = await readJson<Record<string, unknown>>(c.request);
  const courseCode = str(body.course_code, 'course_code', { min: 1, max: 64 });
  const term = normalizeTerm(str(body.term, 'term', { min: 2, max: 10 }));
  if (!term) fail(400, 'BAD_REQUEST', '学期需形如 2024f');
  const materialType = String(body.material_type ?? '');
  if (!(MATERIAL_TYPE_VALUES as readonly string[]).includes(materialType)) {
    fail(400, 'BAD_REQUEST', '请选择资料类型');
  }
  const title = optionalStr(body.title, 'title', 120) ?? 'material';
  const teacher = optionalStr(body.teacher, 'teacher', 60);
  const rawExt = optionalStr(body.extension, 'extension', 12) ?? 'pdf';
  const ext = normalizeExtension(rawExt) || rawExt.toLowerCase().replace(/[^a-z0-9]/g, '');
  checkExtension(`x.${ext}`);

  const seqRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM submissions
     WHERE submitter_id = ? AND course_code = ? AND term = ? AND material_type = ?`,
  )
    .bind(user.id, normalizeCourseCode(courseCode), term, materialType)
    .first<{ n: number }>();
  const seq = (seqRow?.n ?? 0) + 1;

  const built = buildNaming({ courseCode, term, materialType, title, extension: ext, seq });
  const links = buildPrefillLinks({
    owner: user.github_login,
    repoName: built.repoName,
    tag: built.tag,
    title: title,
  });
  let teacher_authorized = false;
  if (materialType === 'teacher_slides' && teacher) {
    teacher_authorized = !!(await findActiveWhitelist(c.env.DB, built.courseCode, teacher));
  }

  return json({
    naming: built,
    links,
    github_login: user.github_login,
    need_github_login: !user.github_login,
    teacher_authorized,
    suggested_asset_name: normalizeAssetFileName(built.assetName, 'material').name,
  });
}

/** 第 4 步的前半段：调 GitHub 逐项比对（写入库在 POST /api/submissions） */
export async function verify(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);
  try {
    return await doVerify(c);
  } catch (err) {
    // 输入格式/授权前置问题也按 §6.3 的错误码返回，让前端能画出一致的检查清单
    if (err instanceof HttpError && err.status === 400) {
      return json({
        result: { ok: false, code: err.code, message: err.message, warnings: [] },
        duplicate: null,
      });
    }
    throw err;
  }
}

async function doVerify(c: ApiContext): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(c.request);
  const file = parseFileRef(body);
  checkExtension(file.asset_name);

  const materialType = optionalStr(body.material_type, 'material_type', 40);
  const courseCode = optionalStr(body.course_code, 'course_code', 64);
  const teacher = optionalStr(body.teacher, 'teacher', 60);
  if (materialType === 'teacher_slides' && courseCode) {
    await teacherCheck(c.env, {
      material_type: 'teacher_slides',
      course_code: normalizeCourseCode(courseCode),
      teacher,
    });
  }

  const result: VerifyResult = await verifyRelease(c.env, toVerifyInput(file), {
    mock: devGithubMock(c.env, c.url),
  });
  let duplicate: Record<string, unknown> | null = null;
  if (result.ok) {
    const existing = await findSubmissionBySha(c.env.DB, file.sha256);
    if (existing) {
      duplicate = {
        id: existing.id,
        title: existing.title,
        status: existing.status,
        created_at: existing.created_at,
      };
    }
  }
  return json({ result, duplicate });
}

/** 创建提交：服务端再校验一次，前端说什么都不算数 */
export async function create(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);

  const limit = await consume(c.env, `submit:${user.id}`, 3, 24 * 60 * 60);
  if (!limit.allowed) fail(429, 'RATE_LIMITED', '每天最多提交 3 条，请明天再来');

  const body = await readJson<Record<string, unknown>>(c.request);
  await assertTurnstile(
    c.env,
    typeof body.turnstileToken === 'string' ? body.turnstileToken : null,
    clientIp(c.request),
    devAuthBypass(c.env, c.url),
  );
  const meta = parseSubmissionMeta(body);
  const file = parseFileRef((body.file as Record<string, unknown>) ?? body);
  const commitments = parseCommitments(body.commitments);
  checkExtension(file.asset_name);

  // 首次提交顺便收 GitHub 用户名（拼 release 预填链接需要 owner）
  const githubLogin = optionalStr(body.github_login, 'github_login', 39);
  if (githubLogin) {
    const login = githubLogin.replace(/^@/, '');
    if (!GITHUB_LOGIN_RE.test(login)) fail(400, 'BAD_REQUEST', 'GitHub 用户名不合法');
    if (login !== user.github_login) await setGithubLogin(c.env.DB, user.id, login);
  }

  await teacherCheck(c.env, meta);

  const blockHit = await scanText(
    c.env.DB,
    [meta.title, meta.description, meta.course_code, meta.course_name, meta.teacher, file.asset_name]
      .filter(Boolean)
      .join(' '),
    user.github_login,
  );
  if (blockHit) {
    await writeAudit(c.env.DB, {
      actorId: user.id,
      action: 'blocklist_hit',
      targetType: 'submission',
      targetId: null,
      payload: { kind: blockHit.kind, value: blockHit.value, title: meta.title },
      now: nowSec(),
    });
    fail(400, 'FORBIDDEN', '这条资料命中了来源黑名单，本站不收录这类内容');
  }

  const existing = await findSubmissionBySha(c.env.DB, file.sha256);
  if (existing) {
    fail(409, 'DUPLICATE', undefined, {
      existing_id: existing.id,
      existing_title: existing.title,
      existing_status: existing.status,
      existing_created_at: existing.created_at,
    });
  }

  const result = await verifyRelease(c.env, toVerifyInput(file), { mock: devGithubMock(c.env, c.url) });
  if (!result.ok) {
    fail(400, result.code ?? 'UPSTREAM_ERROR', result.message, { warnings: result.warnings });
  }

  const now = nowSec();
  const id = crypto.randomUUID();
  const actualName = result.asset?.name ?? file.asset_name;
  try {
    await insertSubmission(c.env.DB, {
      id,
      submitter_id: user.id,
      status: 'pending',
      repo_owner: file.repo_owner,
      repo_name: file.repo_name,
      tag: result.release?.tag ?? file.tag,
      asset_id: result.asset?.id ?? null,
      asset_name: actualName,
      asset_size: file.asset_size,
      sha256: file.sha256,
      download_url: releasePageUrl(file.repo_owner, file.repo_name, result.release?.tag ?? file.tag),
      title: meta.title,
      description: meta.description,
      course_code: meta.course_code,
      course_name: meta.course_name,
      teacher: meta.teacher,
      term: meta.term,
      material_type: meta.material_type,
      quoted_sources: meta.quoted_sources ? JSON.stringify(meta.quoted_sources) : null,
      tags: meta.tags.length ? JSON.stringify(meta.tags) : null,
      source_type: meta.source_type,
      evidence_url: meta.evidence_url,
      license_declared: 1,
      declared_at: now,
      declared_ip: clientIp(c.request),
      claim_token: null,
      claimed_at: null,
      review_deadline: now + 7 * 24 * 60 * 60,
      needs_arbitration: 0,
      created_at: now,
      updated_at: now,
      verify_warnings: JSON.stringify(result.warnings),
      verify_mocked: result.mocked ? 1 : 0,
      verified_at: now,
      content_kind: 'github',
      link_form: 'release',
      source_url: releasePageUrl(file.repo_owner, file.repo_name, result.release?.tag ?? file.tag),
      college: meta.college,
      colleges: JSON.stringify(meta.colleges),
      department: null,
      preview_url: null,
      download_count: 0,
      like_count: 0,
      batch_id: null,
    });
  } catch (err) {
    const msg = String(err);
    if (msg.includes('UNIQUE') || msg.includes('constraint failed')) {
      fail(409, 'DUPLICATE');
    }
    throw err;
  }

  if (meta.course_name) {
    await ensureCourse(c.env.DB, meta.course_code, meta.course_name, meta.college, now);
  }
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'submit',
    targetType: 'submission',
    targetId: id,
    payload: {
      title: meta.title,
      material_type: meta.material_type,
      source_type: meta.source_type,
      commitments,
      sha256: file.sha256,
      warnings: result.warnings.map((w) => w.code),
      mocked: result.mocked ?? false,
      user_agent: c.request.headers.get('user-agent') ?? null,
    },
    now,
  });

  return json(
    {
      ok: true,
      id,
      status: 'pending',
      warnings: result.warnings,
      download_url: releasePageUrl(file.repo_owner, file.repo_name, result.release?.tag ?? file.tag),
      review_deadline: now + 7 * 24 * 60 * 60,
    },
    201,
  );
}

export async function mine(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const rows = await listMine(c.env.DB, user.id);
  const items = [];
  for (const row of rows) {
    const reviews = row.status === 'rejected' ? await listReviews(c.env.DB, row.id) : [];
    items.push({
      id: row.id,
      title: row.title,
      course_code: row.course_code,
      course_name: row.course_name,
      teacher: row.teacher,
      term: row.term,
      material_type: materialTypeFromDb(row.material_type),
      status: row.status,
      asset_name: row.asset_name,
      asset_size: row.asset_size,
      download_url: row.download_url,
      sha256: row.sha256,
      tags: parseJsonArray(row.tags),
      source_type: row.source_type,
      created_at: row.created_at,
      updated_at: row.updated_at,
      published_at: row.published_at,
      needs_arbitration: row.needs_arbitration,
      content_kind: row.content_kind,
      link_form: row.link_form,
      source_url: row.source_url,
      college: row.college,
      colleges: normalizeCollegeList(row.colleges, row.college),
      department: row.department,
      preview_url: row.preview_url,
      download_count: row.download_count,
      like_count: row.like_count,
      reject_reasons: reviews
        .filter((r) => r.decision === 'reject')
        .map((r) => ({ reason_codes: parseJsonArray(r.reason_codes), notes: r.notes, created_at: r.created_at })),
    });
  }
  return json({ items });
}

/** 驳回后修改重提：文件字节没变，所以不需要重新校验 GitHub */
export async function patch(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.submitter_id !== user.id) fail(404, 'NOT_FOUND');
  if (row.status !== 'pending' && row.status !== 'rejected') {
    fail(400, 'BAD_REQUEST', '只有待审核或已驳回的条目可以修改');
  }
  if (row.status === 'pending' && row.needs_arbitration === 1) {
    fail(400, 'BAD_REQUEST', '条目正在仲裁中，不能修改');
  }

  const body = await readJson<Record<string, unknown>>(c.request);
  const title = str(body.title, 'title', { min: 1, max: 120 });
  const materialType = String(body.material_type ?? '');
  if (!(MATERIAL_TYPE_VALUES as readonly string[]).includes(materialType)) {
    fail(400, 'BAD_REQUEST', '请选择类型：笔记 / 试卷 / 课件');
  }
  const courseName = optionalStr(body.course_name, 'course_name', 80);
  const description = optionalStr(body.description, 'description', 2000);
  const teacher = optionalStr(body.teacher, 'teacher', 40) ?? row.teacher;
  const evidence = optionalStr(body.evidence_url, 'evidence_url', 500) ?? row.evidence_url;
  const sourceType =
    typeof body.source_type === 'string' && body.source_type.trim() ? body.source_type.trim() : row.source_type;
  const rowColleges = normalizeCollegeList(row.colleges, row.college);
  const colleges = parseCollegesFromBody(body, rowColleges);
  const college = colleges[0] ?? null;
  const department = body.department !== undefined ? optionalStr(body.department, 'department', 60) : row.department;
  const previewUrl = body.preview_url !== undefined ? optionalStr(body.preview_url, 'preview_url', 500) : row.preview_url;
  const tagsRaw = body.tags;
  const tags: string[] = [];
  if (Array.isArray(tagsRaw)) {
    for (const t of tagsRaw) {
      if (typeof t !== 'string') continue;
      const v = t.trim().replace(/^#/, '').slice(0, 24);
      if (v && !tags.includes(v)) tags.push(v);
      if (tags.length >= 8) break;
    }
  }
  const now = nowSec();

  await updateSubmissionMeta(c.env.DB, row.id, {
    title,
    description,
    course_code: row.course_code,
    course_name: courseName,
    teacher,
    term: row.term,
    material_type: materialType as SubmissionMeta['material_type'],
    quoted_sources: null,
    tags: tags.length ? JSON.stringify(tags) : null,
    source_type: sourceType,
    evidence_url: evidence,
    college,
    colleges: colleges.length > 0 ? JSON.stringify(colleges) : null,
    department,
    preview_url: previewUrl,
    updated_at: now,
  });
  await deleteReviews(c.env.DB, row.id);
  if (courseName) await ensureCourse(c.env.DB, row.course_code, courseName, college, now);

  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'resubmit',
    targetType: 'submission',
    targetId: row.id,
    payload: { from_status: row.status, title },
    now,
  });
  return json({ ok: true, id: row.id, status: 'pending' });
}

/** 粘贴 Release 链接 → owner/repo/tag，供第 4 步自动填充 */
export async function parseUrl(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<{ url?: unknown }>(c.request);
  const raw = typeof body.url === 'string' ? body.url : '';
  const parsed = parseReleaseUrl(raw);
  if (!parsed) fail(400, 'BAD_REQUEST', '这不是一个 GitHub Release 链接');
  if (!REPO_RE.test(parsed.repo.toLowerCase())) fail(400, 'BAD_REQUEST', '仓库名不合法');
  return json({ ...parsed, max_asset_bytes: MAX_ASSET_BYTES });
}
