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
import {
  DEFAULT_SEARCH_AI,
  MAX_AI_CANDIDATES,
  MAX_AI_MATCHES,
  buildAiCandidateProfile,
  sanitizeAiReason,
  selectAiCandidates,
  type AiScreenCacheResponse,
  type AiScreenCacheSaveResponse,
  type AiScreenResult,
  type AiWorkerScreenResponse,
} from '../../shared/ai-screening';
import { parseAiScreenScope, type AiScreenScope } from '../../shared/ai-screen-cache';
import { WORKER_AI_CHAT_LABEL } from '../../shared/ai-recall';
import { recallAiCandidates } from '../ai/recall';
import { rerankWithWorkersAi, WorkerAiError } from '../ai/workers-ai';
import { loadPublishedScreenItems, readAiScreenCache, writeAiScreenCache } from '../ai/screen-cache';
import { consume } from '../lib/rate-limit';
import type { MaterialListItem } from '../../shared/types';

const WORKER_AI_USER_LIMIT = 30;
const WORKER_AI_USER_WINDOW_SEC = 24 * 60 * 60;

function intParam(v: string | null, def: number, min: number, max: number): number {
  const n = Number(v ?? '');
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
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
 * 取全库符合硬筛选的已发布资料（不再先截最新 400 条），供多路召回使用。
 * 硬筛选保持用户当前类型/链接形式等条件；关键词不直接作为 SQL WHERE，由召回层排序。
 */
async function loadAiEligibleRows(
  c: ApiContext,
  scope: AiScreenScope,
): Promise<{ items: SubmissionListRow[]; total: number }> {
  const filters = {
    q: null,
    course: scope.course || null,
    term: scope.term || null,
    type: scope.type || null,
    tag: scope.tag || null,
    college: scope.college || null,
    form: (scope.form || null) as LinkForm | null,
    sort: null,
    page: 1,
    size: 1,
  };
  const probe = await listPublished(c.env.DB, filters);
  if (probe.total <= 1) return probe;
  return listPublished(c.env.DB, { ...filters, size: probe.total });
}

function buildCandidatePayload(rows: SubmissionListRow[]) {
  return rows.map((row, index) => {
    const ref = `c${index + 1}`;
    const item = toListItem(row);
    return { ref, profile: buildAiCandidateProfile(ref, item, row.description), item };
  });
}

function aiScopeFromBody(body: Record<string, unknown>): AiScreenScope {
  return parseAiScreenScope({
    q: body.q,
    type: body.type,
    form: body.form,
    course: body.course,
    term: body.term,
    tag: body.tag,
    college: body.college,
  });
}

function aiScopeFromUrl(url: URL): AiScreenScope {
  const p = url.searchParams;
  return parseAiScreenScope({
    q: p.get('q'),
    type: p.get('type'),
    form: p.get('form'),
    course: p.get('course'),
    term: p.get('term'),
    tag: p.get('tag'),
    college: p.get('college'),
  });
}

function cacheCount(value: unknown, max = 1_000_000): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.min(max, Math.max(0, n));
}

/**
 * DeepSeek BYOK 主通道的候选阶段：全库多路召回后返回清洗过的公开画像与融合结果。
 * Worker 不接触用户 Key、不调用 DeepSeek；浏览器拿到候选后自行请求官方模型，再映射白名单 ref。
 */
export async function listAiCandidates(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const scope = aiScopeFromBody(body);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const { items, total } = await loadAiEligibleRows(c, scope);
  const recall = await recallAiCandidates(c.env, items, scope.q, MAX_AI_CANDIDATES);
  const candidates = buildCandidatePayload(recall.rows);
  return json({
    candidates,
    total,
    eligible: recall.stats.eligible,
    recalled: candidates.length,
    limit: MAX_AI_CANDIDATES,
    mode: 'ai_screening',
  });
}

/**
 * 共享缓存只读查询：任何登录用户都可读取（不需要已启用 AI 或配置 Key），用于展示此前的 AI 智筛结果。
 * 只读且不消耗 Worker AI 次数/Neurons；缓存不可用时返回 result:null，由前端按未命中处理。
 */
export async function getAiScreenCache(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const scope = aiScopeFromUrl(c.url);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const result = await readAiScreenCache(c.env, scope);
  return json({ result } satisfies AiScreenCacheResponse);
}

/**
 * DeepSeek BYOK 成功筛选后的回存：浏览器自己的模型已经完成判断，只把白名单命中的资料 id 与清洗后的理由交回。
 * 不接受客户端提供的资料快照/Key/时间；资料从当前已发布记录回填，服务端时间作为产生时间。同一键覆盖旧结果。
 */
export async function saveAiScreenCache(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const scope = aiScopeFromBody(body);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  if (!Array.isArray(body.items)) fail(400, 'BAD_REQUEST', '筛选结果格式有误');
  if (body.items.length > MAX_AI_MATCHES) fail(400, 'BAD_REQUEST', '筛选结果条目过多');
  const requested: Array<{ id: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const entry of body.items) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rawId = (entry as { id?: unknown }).id;
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id || id.length > 128 || seen.has(id)) continue;
    seen.add(id);
    requested.push({ id, reason: sanitizeAiReason((entry as { reason?: unknown }).reason) });
  }
  if (requested.length === 0 && body.items.length > 0) fail(400, 'BAD_REQUEST', '筛选结果格式有误');
  let liveItems: Map<string, MaterialListItem>;
  try {
    liveItems = await loadPublishedScreenItems(c.env.DB, requested);
  } catch {
    fail(503, 'UPSTREAM_ERROR', '筛选结果缓存暂时不可用');
  }
  const valid = requested.filter((entry) => liveItems.has(entry.id));
  if (requested.length > 0 && valid.length === 0) fail(400, 'BAD_REQUEST', '筛选结果已失效，请重新筛选');
  const generatedAt = nowSec();
  const result: AiScreenResult = {
    items: valid.map((entry, index) => ({
      ref: `c${index + 1}`,
      item: liveItems.get(entry.id)!,
      reason: entry.reason,
    })),
    total: cacheCount(body.total),
    eligible: cacheCount(body.eligible),
    recalled: cacheCount(body.recalled, MAX_AI_CANDIDATES),
    limit: MAX_AI_CANDIDATES,
    model: DEFAULT_SEARCH_AI.model,
    mode: 'ai_screening',
    provider: 'deepseek',
    generated_at: generatedAt,
  };
  const stored = await writeAiScreenCache(c.env, scope, {
    matches: valid,
    total: result.total,
    eligible: result.eligible,
    recalled: result.recalled,
    provider: 'deepseek',
    model: DEFAULT_SEARCH_AI.model,
    generated_at: generatedAt,
  });
  if (!stored) fail(503, 'UPSTREAM_ERROR', '筛选结果缓存暂时不可用');
  return json({ result } satisfies AiScreenCacheSaveResponse);
}

/**
 * Worker AI 免费通道：服务端用站点 Workers AI 绑定完成多路召回 + GLM 精排。
 * 不接收用户 AI Key、不代理付费模型；每日 Neurons 预算在 workers-ai.ts 中原子预留，超额前自动停用。
 * 默认缓存优先：已有同一查询的结果直接返回，不扣次数/额度；只有显式 refresh:true 才重新精排并覆盖。
 */
export async function screenWithWorkersAi(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const scope = aiScopeFromBody(body);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const refresh = body.refresh === true;
  if (!refresh) {
    const cached = await readAiScreenCache(c.env, scope);
    if (cached) return json({ ...cached, cached: true } satisfies AiWorkerScreenResponse);
  }
  const perUser = await consume(c.env, `worker-ai:user:${user.id}`, WORKER_AI_USER_LIMIT, WORKER_AI_USER_WINDOW_SEC);
  if (!perUser.allowed) fail(429, 'RATE_LIMITED', '今日 AI 智筛次数已达上限，请明天再试');
  const { items, total } = await loadAiEligibleRows(c, scope);
  const recall = await recallAiCandidates(c.env, items, scope.q, MAX_AI_CANDIDATES);
  const candidates = buildCandidatePayload(recall.rows);
  if (candidates.length === 0) {
    const generatedAt = nowSec();
    const empty: AiScreenResult = {
      items: [],
      total,
      eligible: recall.stats.eligible,
      recalled: 0,
      limit: MAX_AI_CANDIDATES,
      model: WORKER_AI_CHAT_LABEL,
      mode: 'worker_ai_rerank',
      provider: 'worker-ai',
      generated_at: generatedAt,
    };
    await writeAiScreenCache(c.env, scope, {
      matches: [],
      total: empty.total,
      eligible: empty.eligible,
      recalled: 0,
      provider: 'worker-ai',
      model: WORKER_AI_CHAT_LABEL,
      generated_at: generatedAt,
    });
    return json({ ...empty, cached: false } satisfies AiWorkerScreenResponse);
  }
  let matches;
  try {
    matches = await rerankWithWorkersAi(c.env, scope.q, candidates.map((x) => x.profile));
  } catch (err) {
    if (err instanceof WorkerAiError) {
      if (err.code === 'QUOTA') fail(429, 'RATE_LIMITED', err.message);
      fail(503, 'UPSTREAM_ERROR', err.message);
    }
    throw err;
  }
  const selected = selectAiCandidates(candidates.map((x) => ({ ref: x.ref, item: x.item })), matches);
  const generatedAt = nowSec();
  const payload: AiScreenResult = {
    items: selected.map(({ candidate, reason }) => ({ ref: candidate.ref, item: candidate.item, reason })),
    total,
    eligible: recall.stats.eligible,
    recalled: candidates.length,
    limit: MAX_AI_CANDIDATES,
    model: WORKER_AI_CHAT_LABEL,
    mode: 'worker_ai_rerank',
    provider: 'worker-ai',
    generated_at: generatedAt,
  };
  await writeAiScreenCache(c.env, scope, {
    matches: selected.map(({ candidate, reason }) => ({ id: candidate.item.id, reason })),
    total: payload.total,
    eligible: payload.eligible,
    recalled: payload.recalled,
    provider: 'worker-ai',
    model: WORKER_AI_CHAT_LABEL,
    generated_at: generatedAt,
  });
  return json({ ...payload, cached: false } satisfies AiWorkerScreenResponse);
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
  // 课程页同样不缓存，数据库里的资料变化后刷新即可看到最新列表。
  return json({ course, items, stats });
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
