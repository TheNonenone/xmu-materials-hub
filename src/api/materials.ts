import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { countPublished, listPublished, findSubmissionJoined } from '../db/submissions';
import { SUBMISSION_SELECT, toDetail, toListItem, type SubmissionListRow } from '../db/map';
import { LINK_FORM_VALUES, type LinkForm } from '../../shared/link-form';
import { getCourse, searchCourses } from '../db/courses';
import { publicStats } from '../db/stats';
import { submitterStats } from './user-stats';
import { listRelatedPublished } from '../db/related-search';
import { curatedAliasTerms, pickAiCandidateRows } from '../../shared/search-assist';
import { MAX_AI_CANDIDATES, buildAiCandidateProfile } from '../../shared/ai-screening';
import { MATERIAL_TYPE_VALUES } from '../../shared/types';

const AI_RETRIEVAL_POOL = 400;

function intParam(v: string | null, def: number, min: number, max: number): number {
  const n = Number(v ?? '');
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function optionalText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

export async function listMaterials(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const q = c.url.searchParams;
  const page = intParam(q.get('page'), 1, 1, 1000);
  const size = intParam(q.get('size'), 20, 1, 50);
  const rawForm = q.get('form');
  const form = rawForm && (LINK_FORM_VALUES as readonly string[]).includes(rawForm) ? (rawForm as LinkForm) : null;
  const { items, total } = await listPublished(c.env.DB, {
    q: q.get('q'),
    course: q.get('course'),
    term: q.get('term'),
    type: q.get('type'),
    tag: q.get('tag'),
    college: q.get('college'),
    form,
    sort: q.get('sort'),
    page,
    size,
  });
  return json({ items: items.map(toListItem), total, page, size });
}

/**
 * 受控别名补充：只按人工维护的校园简称/别名表，在公开资料中额外做字面匹配。
 * 不再接受/生成 AI 扩展词；独立于原词分页与硬筛选。
 */
export async function listRelatedMaterials(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const q = typeof body.q === 'string' ? body.q.trim().slice(0, 100) : '';
  if (!q) fail(400, 'BAD_REQUEST', '缺少原查询词');
  const aliases = curatedAliasTerms(q);
  const termSources = { aliases, used: aliases };
  if (termSources.used.length === 0) {
    return json({ items: [], total: 0, terms: termSources, mode: 'none' });
  }

  const rawType = optionalText(body.type, 32);
  const type = rawType && (MATERIAL_TYPE_VALUES as readonly string[]).includes(rawType) ? rawType : null;
  const rawForm = optionalText(body.form, 32);
  const form = rawForm && (LINK_FORM_VALUES as readonly string[]).includes(rawForm) ? (rawForm as LinkForm) : null;
  const { items, total } = await listRelatedPublished(c.env.DB, {
    q,
    terms: termSources.used,
    course: optionalText(body.course, 64),
    term: optionalText(body.term, 16),
    type,
    tag: optionalText(body.tag, 24),
    college: optionalText(body.college, 60),
    form,
  });
  return json({
    items: items.map(toListItem),
    total,
    terms: termSources,
    mode: 'curated_aliases',
  });
}

/**
 * AI 智能筛选的候选阶段（BYOK：Worker 不接触 Key、不调用模型）。
 * 先对已登录用户可见的“已发布 + 硬筛选”资料做确定性候选选择，返回清洗过的公开画像；
 * 浏览器再把这些候选交给你自己的模型判断哪些匹配，并把白名单内 ref 映射回来。
 */
export async function listAiCandidates(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const q = typeof body.q === 'string' ? body.q.trim().slice(0, 300) : '';
  if (!q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const rawType = optionalText(body.type, 32);
  const type = rawType && (MATERIAL_TYPE_VALUES as readonly string[]).includes(rawType) ? rawType : null;
  const rawForm = optionalText(body.form, 32);
  const form = rawForm && (LINK_FORM_VALUES as readonly string[]).includes(rawForm) ? (rawForm as LinkForm) : null;
  // 不把原始关键词直接当 WHERE 条件：否则只会把原词已命中的资料交给 AI，无法发现语义相关但字面不同的条目。
  const { items, total } = await listPublished(c.env.DB, {
    q: null,
    course: optionalText(body.course, 64),
    term: optionalText(body.term, 16),
    type,
    tag: optionalText(body.tag, 24),
    college: optionalText(body.college, 60),
    form,
    sort: null,
    page: 1,
    size: AI_RETRIEVAL_POOL,
  });
  const picked = pickAiCandidateRows(items, q, MAX_AI_CANDIDATES);
  const candidates = picked.map((row, index) => {
    const ref = `c${index + 1}`;
    const item = toListItem(row);
    return { ref, profile: buildAiCandidateProfile(ref, item, row.description), item };
  });
  return json({
    candidates,
    total,
    scanned: items.length,
    limit: MAX_AI_CANDIDATES,
    mode: 'ai_screening',
  });
}

export async function materialDetail(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionJoined(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  const privileged = user.role === 'admin' || user.role === 'reviewer' || row.submitter_id === user.id;
  if (row.status !== 'published' && !privileged) fail(404, 'NOT_FOUND');
  const liked = await c.env.DB.prepare(
    'SELECT 1 AS x FROM material_likes WHERE submission_id = ? AND user_id = ?',
  )
    .bind(row.id, user.id)
    .first<{ x: number }>();
  const downloaded = await c.env.DB.prepare(
    'SELECT 1 AS x FROM material_downloads WHERE submission_id = ? AND user_id = ?',
  )
    .bind(row.id, user.id)
    .first<{ x: number }>();
  const { badge } = await submitterStats(c.env.DB, row.submitter_id);
  return json({
    item: { ...toDetail(row, user.id, !!liked, !!downloaded), submitter_badge: badge },
  });
}

/** 课程页 / 期末包：同一门课的全部已发布资料 */
export async function coursePage(c: ApiContext): Promise<Response> {
  const code = (c.params.code ?? '').trim().slice(0, 64);
  const course = await getCourse(c.env.DB, code);
  if (!course) fail(404, 'NOT_FOUND');
  const rows = await c.env.DB.prepare(
    `${SUBMISSION_SELECT} WHERE s.course_code = ? AND s.status = 'published'
     ORDER BY s.download_count DESC, s.published_at DESC LIMIT 100`,
  )
    .bind(code)
    .all<SubmissionListRow>();
  const items = (rows.results ?? []).map(toListItem);
  const stats = items.reduce(
    (acc, x) => ({ count: acc.count + 1, likes: acc.likes + x.like_count, downloads: acc.downloads + x.download_count }),
    { count: 0, likes: 0, downloads: 0 },
  );
  return json({ course, items, stats }, 200, { 'cache-control': 'public, max-age=30' });
}

export async function courseSuggest(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const q = (c.url.searchParams.get('q') ?? '').trim();
  const rows = await searchCourses(c.env.DB, q, 10);
  return json({ items: rows });
}

/** 游客也能拿到"共有 N 份资料"，但拿不到任何具体条目 */
export async function stats(c: ApiContext): Promise<Response> {
  const s = await publicStats(c.env.DB);
  return json({ ...s, generated_at: nowSec() });
}

export async function guestCount(c: ApiContext): Promise<Response> {
  const n = await countPublished(c.env.DB);
  return json({ published: n });
}

export type { SubmissionListRow };
