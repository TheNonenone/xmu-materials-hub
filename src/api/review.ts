import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireReviewer } from '../auth/guard';
import { findSubmissionById, findSubmissionJoined, listReviewQueue, settleAfterReview } from '../db/submissions';
import { countReviews, findMyReview, insertReview, listReviews } from '../db/reviews';
import { writeAudit } from '../db/audit';
import { parseJsonArray, parseJsonObject } from '../db/map';
import { REASON_CODES, MATERIAL_TYPE_VALUES, type ReasonCode } from '../../shared/types';
import { normalizeCollegeList } from '../../shared/colleges';
import { materialTypeFromDb } from '../db/map';

const REASON_VALUES = REASON_CODES.map((r) => r.value) as string[];

export async function queue(c: ApiContext): Promise<Response> {
  const user = await requireReviewer(c.env, c.request);
  const limit = Math.min(50, Math.max(1, Number(c.url.searchParams.get('limit') ?? 20) || 20));
  const offset = Math.max(0, Number(c.url.searchParams.get('offset') ?? 0) || 0);
  const { items, total } = await listReviewQueue(c.env.DB, user.id, limit, offset, user.is_owner === 1);
  return json({
    items: items.map((row) => ({
      id: row.id,
      title: row.title,
      course_code: row.course_code,
      course_name: row.course_name,
      teacher: row.teacher,
      term: row.term,
      material_type: materialTypeFromDb(row.material_type),
      asset_size: row.asset_size,
      content_kind: row.content_kind,
      source_type: row.source_type,
      submitter_github: row.submitter_github,
      created_at: row.created_at,
      review_deadline: row.review_deadline,
      verified_at: row.verified_at,
      verify_mocked: row.verify_mocked,
      verify_warnings: parseJsonArray(row.verify_warnings),
    })),
    total,
    limit,
    offset,
  });
}

/** 盲审：只返回我自己的结论，不返回别人的 */
export async function detail(c: ApiContext): Promise<Response> {
  const user = await requireReviewer(c.env, c.request);
  const row = await findSubmissionJoined(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.submitter_id === user.id && !user.is_owner) {
    fail(403, 'FORBIDDEN', '不能审核自己提交的条目');
  }
  if (row.status !== 'pending') {
    fail(400, 'BAD_REQUEST', '这条已经不在待审队列里了');
  }
  const [myReview, count] = await Promise.all([
    findMyReview(c.env.DB, row.id, user.id),
    countReviews(c.env.DB, row.id),
  ]);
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
      is_mine: row.submitter_id === user.id,
      created_at: row.created_at,
      declared_at: row.declared_at,
      verify_warnings: parseJsonArray(row.verify_warnings),
      verify_mocked: row.verify_mocked,
      verified_at: row.verified_at,
      teacher_authorized: row.teacher_authorized === 1,
      needs_arbitration: row.needs_arbitration,
      content_kind: row.content_kind,
      source_url: row.source_url,
      college: row.college,
      colleges: normalizeCollegeList(row.colleges, row.college),
      department: row.department,
      preview_url: row.preview_url,
      review_count: count,
    },
    my_review: myReview
      ? {
          decision: myReview.decision,
          reason_codes: parseJsonArray(myReview.reason_codes),
          notes: myReview.notes,
          suggested_category: myReview.suggested_category,
          created_at: myReview.created_at,
        }
      : null,
  });
}

export async function decide(c: ApiContext): Promise<Response> {
  const user = await requireReviewer(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.submitter_id === user.id) fail(403, 'FORBIDDEN', '不能审核自己提交的条目');
  if (row.status !== 'pending' || row.needs_arbitration === 1) {
    fail(400, 'BAD_REQUEST', '这条已经不在待审队列里了');
  }

  const body = await readJson<Record<string, unknown>>(c.request);
  const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
  if (!decision) fail(400, 'BAD_REQUEST', 'decision 只能是 approve 或 reject');

  const rawReasons = Array.isArray(body.reason_codes) ? body.reason_codes : [];
  const reasonCodes: ReasonCode[] = [];
  for (const r of rawReasons) {
    if (typeof r === 'string' && REASON_VALUES.includes(r) && !reasonCodes.includes(r as ReasonCode)) {
      reasonCodes.push(r as ReasonCode);
    }
  }
  if (decision === 'reject' && reasonCodes.length === 0) {
    fail(400, 'BAD_REQUEST', '驳回必须至少选一个理由');
  }
  const notes = optionalStr(body.notes, 'notes', 2000);
  const suggested = optionalStr(body.suggested_category, 'suggested_category', 40);
  if (suggested && !(MATERIAL_TYPE_VALUES as readonly string[]).includes(suggested)) {
    fail(400, 'BAD_REQUEST', '建议分类不合法');
  }
  if (decision === 'reject' && !notes) {
    fail(400, 'BAD_REQUEST', '驳回请写一句具体原因，方便提交者修改');
  }

  const existing = await findMyReview(c.env.DB, row.id, user.id);
  if (existing) fail(400, 'BAD_REQUEST', '你已经对这条投过票了');

  const now = nowSec();
  const reviewId = crypto.randomUUID();
  try {
    await insertReview(c.env.DB, {
      id: reviewId,
      submissionId: row.id,
      reviewerId: user.id,
      decision,
      reasonCodes: decision === 'reject' ? reasonCodes : null,
      notes,
      suggestedCategory: suggested,
      now,
    });
  } catch (err) {
    const msg = String(err);
    if (msg.includes('submitter cannot review own submission')) {
      fail(403, 'FORBIDDEN', '不能审核自己提交的条目');
    }
    if (msg.includes('UNIQUE') || msg.includes('constraint failed')) {
      fail(400, 'BAD_REQUEST', '你已经对这条投过票了');
    }
    throw err;
  }

  await settleAfterReview(c.env.DB, row.id, now);
  const updated = await findSubmissionById(c.env.DB, row.id);

  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: decision === 'approve' ? 'review_approve' : 'review_reject',
    targetType: 'submission',
    targetId: row.id,
    payload: {
      review_id: reviewId,
      reason_codes: reasonCodes,
      notes,
      suggested_category: suggested,
      result_status: updated?.status,
      needs_arbitration: updated?.needs_arbitration,
    },
    now,
  });

  if (updated?.status === 'published') {
    await writeAudit(c.env.DB, {
      actorId: null,
      action: 'publish',
      targetType: 'submission',
      targetId: row.id,
      payload: { by: 'two_approvals' },
      now,
    });
  }
  if (decision === 'reject' && updated?.needs_arbitration === 1) {
    await writeAudit(c.env.DB, {
      actorId: null,
      action: 'mark_arbitration',
      targetType: 'submission',
      targetId: row.id,
      payload: { reason_codes: reasonCodes },
      now,
    });
  }

  return json({
    ok: true,
    status: updated?.status ?? row.status,
    needs_arbitration: updated?.needs_arbitration ?? 0,
    // 不透露别人投了什么，只给一个进度
    review_count: await countReviews(c.env.DB, row.id),
  });
}

export async function myReviews(c: ApiContext): Promise<Response> {
  const user = await requireReviewer(c.env, c.request);
  const rows = await listReviews(c.env.DB, c.params.id ?? '');
  return json({
    items: rows
      .filter((r) => r.reviewer_id === user.id)
      .map((r) => ({
        decision: r.decision,
        reason_codes: parseJsonArray(r.reason_codes),
        notes: r.notes,
        created_at: r.created_at,
      })),
  });
}
