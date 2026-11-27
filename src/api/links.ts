import type { ApiContext } from '../env';
import { clientIp, fail, json, optionalStr, readJson } from '../lib/http';
import { devAuthBypass } from '../lib/dev';
import { assertTurnstile } from '../auth/turnstile';
import { nowSec } from '../lib/time';
import { consume } from '../lib/rate-limit';
import { requireUser } from '../auth/guard';
import { sha256Hex } from '../lib/crypto';
import { slugify } from '../../shared/naming';
import { parseCommitments, parseSubmissionMeta, type SubmissionMeta } from './metadata';
import { findActiveWhitelist } from '../db/whitelist';
import { scanText } from '../db/blocklist';
import { ensureCourse } from '../db/courses';
import { findSubmissionBySourceUrl, findSubmissionBySha, insertSubmission } from '../db/submissions';
import { writeAudit } from '../db/audit';

const MAX_LINKS = 20;

interface LinkRow {
  url: string;
  title: string | null;
}

function normalizeLink(raw: unknown): LinkRow | null {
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

async function teacherCheck(
  env: ApiContext['env'],
  meta: Pick<SubmissionMeta, 'material_type' | 'course_code' | 'teacher'>,
): Promise<void> {
  if (meta.material_type !== 'teacher_slides') return;
  if (!meta.teacher) fail(400, 'NO_TEACHER_AUTH', '教师课件必须填写授课教师');
  const wl = await findActiveWhitelist(env.DB, meta.course_code, meta.teacher);
  if (!wl) fail(400, 'NO_TEACHER_AUTH');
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
 * 每个链接生成一条 pending 记录，共用课程/类型/来源等元数据。
 */
export async function createLinks(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  await assertCanSubmit(c.env, user.id);

  const window = await consume(c.env, `links:batch:${user.id}`, 5, 24 * 60 * 60);
  if (!window.allowed) fail(429, 'RATE_LIMITED', '每天最多提交 5 批链接');

  const body = await readJson<Record<string, unknown>>(c.request);
  await assertTurnstile(
    c.env,
    typeof body.turnstileToken === 'string' ? body.turnstileToken : null,
    clientIp(c.request),
    devAuthBypass(c.env, c.url),
  );

  const meta = parseSubmissionMeta((body.meta as Record<string, unknown>) ?? body);
  parseCommitments(body.commitments);
  const previewUrl = optionalStr(body.preview_url, 'preview_url', 500);
  if (previewUrl && !/^https?:\/\//i.test(previewUrl) && !previewUrl.startsWith('/api/images/preview_')) {
    fail(400, 'BAD_REQUEST', '预览图地址不合法');
  }

  const rawLinks = body.links;
  if (!Array.isArray(rawLinks) || rawLinks.length === 0) fail(400, 'LINK_INVALID', '请至少填写一个链接');
  if (rawLinks.length > MAX_LINKS) fail(400, 'BULK_LIMIT', `一次最多 ${MAX_LINKS} 个链接`);

  const normalized: LinkRow[] = [];
  const skipped: { url: string; reason: string }[] = [];
  for (const raw of rawLinks) {
    const link = normalizeLink(raw);
    if (!link) {
      skipped.push({ url: typeof raw === 'string' ? raw.slice(0, 200) : '(无效链接)', reason: '链接格式不合法或指向内网' });
      continue;
    }
    if (normalized.some((x) => x.url === link.url)) {
      skipped.push({ url: link.url, reason: '本批次内重复' });
      continue;
    }
    normalized.push(link);
  }
  if (normalized.length === 0) {
    return json({ ok: false, created: [], skipped }, 400);
  }

  await teacherCheck(c.env, meta);

  const hit = await scanText(c.env.DB, [meta.title, meta.description, meta.course_code, meta.teacher, ...normalized.map((l) => l.url)].filter(Boolean).join(' '), user.github_login);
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
  const batchId = crypto.randomUUID();
  const created: { id: string; title: string; url: string }[] = [];

  for (let i = 0; i < normalized.length; i += 1) {
    const link = normalized[i]!;
    const exists = await findSubmissionBySourceUrl(c.env.DB, link.url);
    if (exists) {
      skipped.push({ url: link.url, reason: '这个链接已经被收录过' });
      continue;
    }
    const title = link.title || (normalized.length === 1 ? meta.title : `${meta.title} · ${i + 1}`);
    const syntheticSha = await sha256Hex(`link:${link.url}`);
    if (await findSubmissionBySha(c.env.DB, syntheticSha)) {
      skipped.push({ url: link.url, reason: '这个链接已经被收录过' });
      continue;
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
        verify_warnings: JSON.stringify([
          { code: 'LINK_UPLOAD', message: '链接上传：审核员需要打开链接下载文件核对内容。' },
        ]),
        verify_mocked: 0,
        verified_at: now,
        content_kind: 'link',
        source_url: link.url,
        college: meta.college,
        department: meta.department,
        preview_url: previewUrl,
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

  if (meta.course_name) await ensureCourse(c.env.DB, meta.course_code, meta.course_name, meta.college, now);
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'submit_links',
    targetType: 'submission',
    targetId: batchId,
    payload: {
      count: created.length,
      skipped: skipped.length,
      batch_id: batchId,
      material_type: meta.material_type,
      source_type: meta.source_type,
      college: meta.college,
    },
    now,
  });

  return json({ ok: true, batch_id: batchId, created, skipped }, 201);
}
