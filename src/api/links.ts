import type { ApiContext } from '../env';
import { clientIp, fail, json, optionalStr, readJson, str } from '../lib/http';
import { devAuthBypass } from '../lib/dev';
import { assertTurnstile } from '../auth/turnstile';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { sha256Hex } from '../lib/crypto';
import { deriveCourseCode, slugify } from '../../shared/naming';
import { detectLinkForm } from '../../shared/link-form';
import { DEFAULT_COLLEGE, MATERIAL_TYPE_VALUES, type MaterialType } from '../../shared/types';
import { parseCollegesFromBody, parseCommitments } from './metadata';
import { scanText } from '../db/blocklist';
import { ensureCourse } from '../db/courses';
import { findSubmissionBySourceUrl, findSubmissionBySha, insertSubmission } from '../db/submissions';
import { writeAudit } from '../db/audit';
import { usedLinksToday } from './link-limits';

const MAX_LINKS = 100;

interface LinkRow {
  url: string;
  title: string | null;
  meta: LinkMeta;
}

interface LinkMeta {
  title: string;
  courseName: string | null;
  materialType: MaterialType;
  college: string | null;
  colleges: string[];
  department: string | null;
  description: string | null;
  tags: string[];
  previewUrl: string | null;
}

function normalizeLink(raw: unknown): { url: string; title: string | null } | null {
  if (typeof raw === 'string') raw = { url: raw };
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { url?: unknown; title?: unknown };
  if (typeof o.url !== 'string') return null;
  const text = o.url.trim();
  if (!text || text.length > 500) return null;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    !host.includes('.') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return null;
  }
  const title = typeof o.title === 'string' ? o.title.trim().slice(0, 120) : null;
  return { url: u.toString(), title: title || null };
}

function guessExt(url: string, title: string): string {
  const fromTitle = /\.([a-z0-9]{1,10})$/i.exec(title);
  if (fromTitle) return fromTitle[1]!.toLowerCase();
  try {
    const pathname = new URL(url).pathname;
    const m = /\.([a-z0-9]{1,10})$/i.exec(pathname);
    if (m) return m[1]!.toLowerCase();
  } catch {
    /* ignore */
  }
  return 'pdf';
}

function currentTerm(now: number): string {
  const d = new Date(now * 1000);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  if (m >= 8) return `${y}f`;
  if (m >= 2) return `${y}s`;
  return `${y - 1}f`;
}

function parseLinkMeta(body: Record<string, unknown>): LinkMeta {
  const title = str(body.title, 'title', { min: 2, max: 120 });
  const materialType = String(body.material_type ?? '');
  if (!(MATERIAL_TYPE_VALUES as readonly string[]).includes(materialType)) {
    fail(400, 'BAD_REQUEST', '请选择资料类型');
  }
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
  const previewUrl = optionalStr(body.preview_url, 'preview_url', 500);
  if (previewUrl && !/^https?:\/\//i.test(previewUrl) && !previewUrl.startsWith('/api/images/preview_')) {
    fail(400, 'BAD_REQUEST', '预览图地址不合法');
  }
  const parsedColleges = parseCollegesFromBody(body);
  const colleges = parsedColleges.length > 0 ? parsedColleges : [DEFAULT_COLLEGE];
  return {
    title,
    courseName: optionalStr(body.course_name, 'course_name', 80),
    materialType: materialType as MaterialType,
    college: colleges[0] ?? DEFAULT_COLLEGE,
    colleges,
    department: optionalStr(body.department, 'department', 60),
    description: optionalStr(body.description, 'description', 2000),
    tags,
    previewUrl,
  };
}

async function assertCanSubmit(env: ApiContext['env'], userId: string): Promise<void> {
  const row = await env.DB.prepare(
    'SELECT u.role, u.is_owner, u.probation, s.banned, s.suspended_until FROM users u LEFT JOIN submitter_standing s ON s.user_id = u.id WHERE u.id = ?',
  )
    .bind(userId)
    .first<{ role: string; is_owner: number; probation: number; banned: number | null; suspended_until: number | null }>();
  if (row && row.probation === 1 && row.role === 'student' && row.is_owner === 0) fail(403, 'QUIZ_REQUIRED');
  if (row?.banned === 1) fail(403, 'ACCOUNT_SUSPENDED', '账号已被封禁');
  if (row?.suspended_until && row.suspended_until > nowSec()) fail(403, 'ACCOUNT_SUSPENDED', '提交权限已暂停');
}

/**
 * 批量链接提交：只登记链接，不接收文件字节。
 * 每条链接可带自己的类型 / 课程 / 学院 / 系别 / 标签 / 简介 / 预览图；顶层字段作为兜底。
 */
export async function createLinks(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);

  const body = await readJson<Record<string, unknown>>(c.request);
  await assertTurnstile(
    c.env,
    typeof body.turnstileToken === 'string' ? body.turnstileToken : null,
    clientIp(c.request),
    devAuthBypass(c.env, c.url),
  );

  const meta = parseLinkMeta(body);
  parseCommitments(body.commitments);

  const rawLinks = body.links;
  if (!Array.isArray(rawLinks) || rawLinks.length === 0) fail(400, 'LINK_INVALID', '请至少填写一个链接');
  if (rawLinks.length > MAX_LINKS) fail(400, 'BULK_LIMIT', `一次最多 ${MAX_LINKS} 个链接`);

  const normalized: LinkRow[] = [];
  const skipped: { url: string; reason: string }[] = [];
  for (const raw of rawLinks) {
    const link = normalizeLink(raw);
    if (!link) {
      skipped.push({
        url: typeof raw === 'string' ? raw.slice(0, 200) : '(无效链接)',
        reason: '链接格式不合法或指向内网',
      });
      continue;
    }
    if (normalized.some((x) => x.url === link.url)) {
      skipped.push({ url: link.url, reason: '本批次内重复' });
      continue;
    }
    const rawMeta = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const linkMeta = parseLinkMeta({
      ...body,
      ...rawMeta,
      title: link.title ?? meta.title,
    });
    normalized.push({ ...link, meta: linkMeta });
  }
  if (normalized.length === 0) {
    return json({ ok: false, created: [], skipped }, 400);
  }

  const quota = await usedLinksToday(c.env.DB, user.id, nowSec());
  if (quota.remaining <= 0) {
    fail(
      429,
      'LINK_LIMIT',
      `今天最多提交 ${quota.limit} 个链接，你已经提交了 ${quota.used} 个。`,
    );
  }
  if (normalized.length > quota.remaining) {
    fail(
      429,
      'LINK_LIMIT',
      `今天最多提交 ${quota.limit} 个链接，已提交 ${quota.used} 个，还剩 ${quota.remaining} 个；本次填了 ${normalized.length} 个。`,
    );
  }

  const hit = await scanText(
    c.env.DB,
    [
      ...normalized.flatMap((l) => [l.meta.title, l.meta.description, l.meta.courseName]),
      ...normalized.map((l) => l.url),
    ]
      .filter(Boolean)
      .join(' '),
    user.github_login,
  );
  if (hit) {
    await writeAudit(c.env.DB, {
      actorId: user.id,
      action: 'blocklist_hit',
      targetType: 'submission',
      targetId: null,
      payload: { kind: hit.kind, value: hit.value, via: 'links' },
      now: nowSec(),
    });
    fail(400, 'FORBIDDEN', '这条资料命中了来源黑名单，本站不收录这类内容');
  }

  const now = nowSec();
  const term = currentTerm(now);
  const batchId = crypto.randomUUID();
  const created: { id: string; title: string; url: string }[] = [];
  const courseCache = new Map<string, string>();
  let generalEnsured = false;

  for (const link of normalized) {
    const exists = await findSubmissionBySourceUrl(c.env.DB, link.url);
    if (exists) {
      skipped.push({ url: link.url, reason: '这个链接已经被收录过' });
      continue;
    }
    const title = link.title || link.meta.title;
    const syntheticSha = await sha256Hex(`link:${link.url}`);
    if (await findSubmissionBySha(c.env.DB, syntheticSha)) {
      skipped.push({ url: link.url, reason: '这个链接已经被收录过' });
      continue;
    }
    let courseCode = 'general';
    if (link.meta.courseName) {
      const cached = courseCache.get(link.meta.courseName);
      if (cached) {
        courseCode = cached;
      } else {
        const existing = await c.env.DB.prepare('SELECT code FROM courses WHERE name = ? LIMIT 1')
          .bind(link.meta.courseName)
          .first<{ code: string }>();
        courseCode = existing?.code ?? deriveCourseCode(link.meta.courseName);
        await ensureCourse(c.env.DB, courseCode, link.meta.courseName, link.meta.college, now);
        courseCache.set(link.meta.courseName, courseCode);
      }
    } else if (!generalEnsured) {
      await ensureCourse(c.env.DB, 'general', '未分类', null, now);
      generalEnsured = true;
    }
    const host = new URL(link.url).hostname.toLowerCase().replace(/[^a-z0-9.-]/g, '').slice(0, 80) || 'link';
    const ext = guessExt(link.url, title);
    const assetName = `${slugify(title, 48) || 'link'}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    const id = crypto.randomUUID();
    try {
      await insertSubmission(c.env.DB, {
        id,
        submitter_id: user.id,
        status: 'pending',
        repo_owner: 'link',
        repo_name: host,
        tag: `link-${Math.random().toString(36).slice(2, 8)}`,
        asset_id: null,
        asset_name: assetName,
        asset_size: 0,
        sha256: syntheticSha,
        download_url: link.url,
        title,
        description: link.meta.description,
        course_code: courseCode,
        course_name: link.meta.courseName,
        teacher: null,
        term,
        material_type: link.meta.materialType,
        quoted_sources: null,
        tags: link.meta.tags.length ? JSON.stringify(link.meta.tags) : null,
        source_type: 'self_authored',
        evidence_url: null,
        license_declared: 1,
        declared_at: now,
        declared_ip: clientIp(c.request),
        claim_token: null,
        claimed_at: null,
        review_deadline: now + 7 * 24 * 60 * 60,
        needs_arbitration: 0,
        verify_warnings: JSON.stringify([
          { code: 'LINK_UPLOAD', message: '链接上传：审核员需要打开链接下载文件核对内容。' },
        ]),
        verify_mocked: 0,
        verified_at: now,
        content_kind: 'link',
        link_form: detectLinkForm(link.url),
        source_url: link.url,
        college: link.meta.college,
        colleges: JSON.stringify(link.meta.colleges),
        department: link.meta.department,
        preview_url: link.meta.previewUrl,
        download_count: 0,
        like_count: 0,
        batch_id: batchId,
        created_at: now,
        updated_at: now,
      });
      created.push({ id, title, url: link.url });
    } catch (err) {
      const msg = String(err);
      if (msg.includes('UNIQUE') || msg.includes('constraint failed')) {
        skipped.push({ url: link.url, reason: '这个链接已经被收录过' });
      } else {
        console.error('link insert failed', err);
        skipped.push({ url: link.url, reason: '写入失败，请稍后重试' });
      }
    }
  }

  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'submit_links',
    targetType: 'submission',
    targetId: batchId,
    payload: {
      count: created.length,
      skipped: skipped.length,
      batch_id: batchId,
      material_types: [...new Set(normalized.map((l) => l.meta.materialType))],
      colleges: [...new Set(normalized.flatMap((l) => l.meta.colleges).filter(Boolean))],
    },
    now,
  });

  return json({ ok: true, batch_id: batchId, created, skipped }, 201);
}
