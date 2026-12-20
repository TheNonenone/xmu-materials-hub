import type { MaterialType } from '../../shared/types';
import { materialTypeToDb, SUBMISSION_SELECT, type SubmissionListRow } from './map';
import type { SubmissionJoinedRow, SubmissionRow } from './types';
import { collegeMemberExistsSql } from './college-sql';

export interface MaterialFilters {
  q?: string | null;
  course?: string | null;
  term?: string | null;
  type?: string | null;
  tag?: string | null;
  college?: string | null;
  form?: string | null;
  sort?: string | null;
  page: number;
  size: number;
}

export async function findSubmissionById(db: D1Database, id: string): Promise<SubmissionRow | null> {
  return db.prepare('SELECT * FROM submissions WHERE id = ?').bind(id).first<SubmissionRow>();
}

export async function findSubmissionJoined(db: D1Database, id: string): Promise<SubmissionListRow | null> {
  return db.prepare(`${SUBMISSION_SELECT} WHERE s.id = ?`).bind(id).first<SubmissionListRow>();
}

export async function findSubmissionBySha(db: D1Database, sha256: string): Promise<SubmissionJoinedRow | null> {
  return db.prepare('SELECT * FROM submissions WHERE sha256 = ?').bind(sha256).first<SubmissionJoinedRow>();
}

export async function countPublished(db: D1Database): Promise<number> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'published'").first<{ n: number }>();
  return r?.n ?? 0;
}

function buildPublicFilters(f: MaterialFilters): {
  where: string;
  binds: unknown[];
  order: string;
  orderBinds: unknown[];
} {
  const where: string[] = ["s.status = 'published'"];
  const binds: unknown[] = [];

  if (f.q) {
    const kw = f.q.trim();
    where.push(
      "(s.course_code = ? OR s.title LIKE ? OR s.course_name LIKE ? OR s.teacher LIKE ? OR s.tags LIKE ? OR COALESCE(s.colleges, s.college, '') LIKE ? OR COALESCE(s.description, '') LIKE ?)",
    );
    binds.push(kw.toLowerCase(), `%${kw}%`, `%${kw}%`, `%${kw}%`, `%${kw}%`, `%${kw}%`, `%${kw}%`);
  }
  if (f.course) {
    where.push('s.course_code = ?');
    binds.push(f.course.toLowerCase());
  }
  if (f.term) {
    where.push('s.term = ?');
    binds.push(f.term);
  }
  if (f.type) {
    where.push('s.material_type = ?');
    binds.push(materialTypeToDb(f.type));
  }
  if (f.tag) {
    where.push('s.tags LIKE ?');
    binds.push(`%"${f.tag}"%`);
  }
  if (f.college) {
    // 学院支持部分匹配：输入「信息」也能过滤出「信息学院」；任意一个可能学院命中即可。
    where.push(collegeMemberExistsSql('instr(CAST(jc.value AS TEXT), ?) > 0'));
    binds.push(f.college.trim().slice(0, 60));
  }
  if (f.form) {
    where.push('s.link_form = ?');
    binds.push(f.form);
  }

  // 课程代码精确匹配优先；参数走 bind，不拼进 SQL
  const exact = f.q ? f.q.trim().toLowerCase() : '';
  let order = 'ORDER BY s.published_at DESC';
  const orderBinds: unknown[] = [];
  if (f.sort === 'old') {
    order = 'ORDER BY s.published_at ASC';
  } else if (f.sort === 'downloads') {
    order = 'ORDER BY s.download_count DESC, s.published_at DESC';
  } else if (f.sort === 'likes') {
    order = 'ORDER BY s.like_count DESC, s.published_at DESC';
  } else if (exact) {
    order =
      'ORDER BY CASE WHEN s.course_code = ? THEN 0 WHEN s.course_code LIKE ? THEN 1 ELSE 2 END, s.published_at DESC';
    orderBinds.push(exact, `${exact}%`);
  }

  return { where: where.join(' AND '), binds, order, orderBinds };
}

export async function listPublished(
  db: D1Database,
  f: MaterialFilters,
): Promise<{ items: SubmissionListRow[]; total: number }> {
  const { where, binds, order, orderBinds } = buildPublicFilters(f);
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM submissions s WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`${SUBMISSION_SELECT} WHERE ${where} ${order} LIMIT ? OFFSET ?`)
    .bind(...binds, ...orderBinds, f.size, (f.page - 1) * f.size)
    .all<SubmissionListRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function listMine(db: D1Database, userId: string): Promise<SubmissionRow[]> {
  const rows = await db
    .prepare('SELECT * FROM submissions WHERE submitter_id = ? ORDER BY created_at DESC LIMIT 200')
    .bind(userId)
    .all<SubmissionRow>();
  return rows.results ?? [];
}

export async function listForAdmin(
  db: D1Database,
  args: { q?: string | null; status?: string | null; limit: number; offset: number },
): Promise<{ items: SubmissionListRow[]; total: number }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (args.status) {
    where.push('s.status = ?');
    binds.push(args.status);
  }
  if (args.q) {
    where.push('(s.title LIKE ? OR s.course_code LIKE ? OR s.teacher LIKE ? OR s.repo_owner LIKE ?)');
    const like = `%${args.q}%`;
    binds.push(like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM submissions s ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`${SUBMISSION_SELECT} ${whereSql} ORDER BY s.created_at DESC LIMIT ? OFFSET ?`)
    .bind(...binds, args.limit, args.offset)
    .all<SubmissionListRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

/** 审核队列：待审、不是自己的、自己还没投过票、且没进仲裁 */
export async function listReviewQueue(
  db: D1Database,
  reviewerId: string,
  limit: number,
  offset: number,
  includeOwn = false,
): Promise<{ items: SubmissionListRow[]; total: number }> {
  // 普通审核员看不到自己的提交；站点所有者例外，否则自己上传后审核页里找不到
  const ownFilter = includeOwn ? '' : 'AND s.submitter_id != ?';
  const where = `
    s.status = 'pending' AND s.needs_arbitration = 0
    ${ownFilter}
    AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.submission_id = s.id AND r.reviewer_id = ?)
  `;
  const params: unknown[] = includeOwn ? [reviewerId] : [reviewerId, reviewerId];
  const total = await db
    .prepare(`SELECT COUNT(*) AS n FROM submissions s WHERE ${where}`)
    .bind(...params)
    .first<{ n: number }>();
  const rows = await db
    .prepare(`${SUBMISSION_SELECT} WHERE ${where} ORDER BY s.created_at ASC LIMIT ? OFFSET ?`)
    .bind(...params, limit, offset)
    .all<SubmissionListRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export async function listArbitrations(
  db: D1Database,
  limit: number,
  offset: number,
): Promise<{ items: SubmissionListRow[]; total: number }> {
  const total = await db
    .prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending' AND needs_arbitration = 1")
    .first<{ n: number }>();
  const rows = await db
    .prepare(
      `${SUBMISSION_SELECT} WHERE s.status = 'pending' AND s.needs_arbitration = 1 ORDER BY s.created_at ASC LIMIT ? OFFSET ?`,
    )
    .bind(limit, offset)
    .all<SubmissionListRow>();
  return { items: rows.results ?? [], total: total?.n ?? 0 };
}

export interface NewSubmission extends Omit<SubmissionRow, 'published_at' | 'arbitrated_at' | 'arbitrated_by'> {}

export async function insertSubmission(db: D1Database, s: NewSubmission): Promise<void> {
  await db
    .prepare(
      `INSERT INTO submissions (
        id, submitter_id, status, repo_owner, repo_name, tag, asset_id, asset_name, asset_size, sha256, download_url,
        title, description, course_code, course_name, teacher, term, material_type, quoted_sources, tags,
        source_type, evidence_url, license_declared, declared_at, declared_ip, claim_token, claimed_at,
        review_deadline, needs_arbitration, verify_warnings, verify_mocked, verified_at,
        content_kind, link_form, source_url, college, colleges, department, preview_url, download_count, like_count, batch_id,
        created_at, updated_at, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      s.id,
      s.submitter_id,
      s.status,
      s.repo_owner,
      s.repo_name,
      s.tag,
      s.asset_id,
      s.asset_name,
      s.asset_size,
      s.sha256,
      s.download_url,
      s.title,
      s.description,
      s.course_code,
      s.course_name,
      s.teacher,
      s.term,
      materialTypeToDb(s.material_type),
      s.quoted_sources,
      s.tags,
      s.source_type,
      s.evidence_url,
      s.license_declared,
      s.declared_at,
      s.declared_ip,
      s.claim_token,
      s.claimed_at,
      s.review_deadline,
      s.needs_arbitration,
      s.verify_warnings,
      s.verify_mocked,
      s.verified_at,
      s.content_kind,
      s.link_form,
      s.source_url,
      s.college,
      s.colleges,
      s.department,
      s.preview_url,
      s.download_count,
      s.like_count,
      s.batch_id,
      s.created_at,
      s.updated_at,
    )
    .run();
}

export async function findSubmissionBySourceUrl(db: D1Database, url: string): Promise<SubmissionRow | null> {
  return db
    .prepare("SELECT * FROM submissions WHERE source_url = ? AND status != 'removed' LIMIT 1")
    .bind(url)
    .first<SubmissionRow>();
}

export async function updateSubmissionMeta(
  db: D1Database,
  id: string,
  fields: {
    title: string;
    description: string | null;
    course_code: string;
    course_name: string | null;
    teacher: string | null;
    term: string;
    material_type: MaterialType;
    quoted_sources: string | null;
    tags: string | null;
    source_type: string;
    evidence_url: string | null;
    college?: string | null;
    colleges?: string | null;
    department?: string | null;
    preview_url?: string | null;
    updated_at: number;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET
        title = ?, description = ?, course_code = ?, course_name = ?, teacher = ?, term = ?, material_type = ?,
        quoted_sources = ?, tags = ?, source_type = ?, evidence_url = ?, college = ?, colleges = ?, department = ?, preview_url = ?,
        updated_at = ?,
        status = 'pending', needs_arbitration = 0, arbitrated_at = NULL, arbitrated_by = NULL, review_deadline = NULL
      WHERE id = ?`,
    )
    .bind(
      fields.title,
      fields.description,
      fields.course_code,
      fields.course_name,
      fields.teacher,
      fields.term,
      materialTypeToDb(fields.material_type),
      fields.quoted_sources,
      fields.tags,
      fields.source_type,
      fields.evidence_url,
      fields.college ?? null,
      fields.colleges ?? null,
      fields.department ?? null,
      fields.preview_url ?? null,
      fields.updated_at,
      id,
    )
    .run();
}

export async function updateSubmissionEditableMeta(
  db: D1Database,
  id: string,
  fields: {
    title: string;
    description: string | null;
    course_code: string;
    course_name: string | null;
    material_type: MaterialType;
    tags: string | null;
    college: string | null;
    colleges: string | null;
    department: string | null;
    preview_url: string | null;
    updated_at: number;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET
        title = ?, description = ?, course_code = ?, course_name = ?, material_type = ?,
        tags = ?, college = ?, colleges = ?, department = ?, preview_url = ?, updated_at = ?
      WHERE id = ?`,
    )
    .bind(
      fields.title,
      fields.description,
      fields.course_code,
      fields.course_name,
      materialTypeToDb(fields.material_type),
      fields.tags,
      fields.college,
      fields.colleges,
      fields.department,
      fields.preview_url,
      fields.updated_at,
      id,
    )
    .run();
}

export async function resetSubmissionReview(
  db: D1Database,
  id: string,
  reviewDeadline: number | null,
): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET
        needs_arbitration = 0, arbitrated_at = NULL, arbitrated_by = NULL,
        review_deadline = ?, updated_at = updated_at
      WHERE id = ?`,
    )
    .bind(reviewDeadline, id)
    .run();
}

export async function setSubmissionStatus(
  db: D1Database,
  id: string,
  status: string,
  now: number,
  extra?: { publishedAt?: number | null; needsArbitration?: number },
): Promise<void> {
  const publishedAt = status === 'published' ? (extra?.publishedAt ?? now) : null;
  await db
    .prepare(
      `UPDATE submissions SET status = ?, updated_at = ?, published_at = COALESCE(?, published_at),
       needs_arbitration = COALESCE(?, needs_arbitration) WHERE id = ?`,
    )
    .bind(status, now, publishedAt, extra?.needsArbitration ?? null, id)
    .run();
}

/** 审核投票后的状态结算，用单条 UPDATE 保证并发下不会漏发布。 */
export async function settleAfterReview(db: D1Database, submissionId: string, now: number): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions SET needs_arbitration = 1, updated_at = ?
       WHERE id = ? AND status = 'pending'
         AND EXISTS (SELECT 1 FROM reviews r WHERE r.submission_id = ? AND r.decision = 'reject')`,
    )
    .bind(now, submissionId, submissionId)
    .run();

  await db
    .prepare(
      `UPDATE submissions SET status = 'published', published_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending' AND needs_arbitration = 0
         AND (SELECT COUNT(*) FROM reviews r WHERE r.submission_id = ? AND r.decision = 'approve') >= 2
         AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.submission_id = ? AND r.decision = 'reject')`,
    )
    .bind(now, now, submissionId, submissionId, submissionId)
    .run();
}

export async function countByStatus(db: D1Database): Promise<Record<string, number>> {
  const rows = await db.prepare('SELECT status, COUNT(*) AS n FROM submissions GROUP BY status').all<{ status: string; n: number }>();
  const out: Record<string, number> = {};
  for (const r of rows.results ?? []) out[r.status] = r.n;
  return out;
}
