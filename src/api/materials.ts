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
  MAX_AI_CANDIDATES,
  MODELSCOPE_MODEL,
  buildAiCandidateProfile,
  selectAiCandidates,
  type AiScreenCacheResponse,
  type AiScreenResult,
  type AiWorkerScreenResponse,
  type SearchAiProviderId,
} from '../../shared/ai-screening';
import { parseAiScreenScope, type AiScreenScope } from '../../shared/ai-screen-cache';
import { WORKER_AI_CHAT_LABEL } from '../../shared/ai-recall';
import { recallAiCandidates } from '../ai/recall';
import { rerankWithWorkersAi, WorkerAiError } from '../ai/workers-ai';
import { ModelScopeError, rerankWithModelScope } from '../ai/modelscope';
import { readAiScreenCache, writeAiScreenCache } from '../ai/screen-cache';
import { consume } from '../lib/rate-limit';

const WORKER_AI_USER_LIMIT = 30;
const WORKER_AI_USER_WINDOW_SEC = 24 * 60 * 60;
/** 魔搭备用通道使用站点统一配置的访问令牌：按用户与全站每日双重限额，保护有限的每日免费魔粒。 */
const MODELSCOPE_USER_LIMIT = 10;
const MODELSCOPE_USER_WINDOW_SEC = 24 * 60 * 60;
const MODELSCOPE_GLOBAL_DAILY_LIMIT = 100;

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

/**
 * 共享缓存只读查询：任何登录用户都可读取（不需要已启用 AI 或配置 Key），用于展示此前的 AI 智筛结果。
 * 只读且不消耗任何通道次数/额度；缓存不可用时返回 result:null，由前端按未命中处理。
 */
export async function getAiScreenCache(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const scope = aiScopeFromUrl(c.url);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const result = await readAiScreenCache(c.env, scope);
  return json({ result } satisfies AiScreenCacheResponse);
}

const MANAGED_AI = {
  modelscope: {
    provider: 'modelscope',
    model: MODELSCOPE_MODEL,
    resultModel: MODELSCOPE_MODEL,
    mode: 'ai_screening',
  },
  'worker-ai': {
    provider: 'worker-ai',
    model: WORKER_AI_CHAT_LABEL,
    resultModel: WORKER_AI_CHAT_LABEL,
    mode: 'worker_ai_rerank',
  },
} as const satisfies Record<
  SearchAiProviderId,
  { provider: SearchAiProviderId; model: string; resultModel: string; mode: AiScreenResult['mode'] }
>;

function failManagedAi(err: unknown): never {
  if (err instanceof ModelScopeError) {
    if (err.code === 'RATE' || err.code === 'BALANCE') fail(429, 'RATE_LIMITED', err.message);
    fail(503, 'UPSTREAM_ERROR', err.message);
  }
  if (err instanceof WorkerAiError) {
    if (err.code === 'QUOTA') fail(429, 'RATE_LIMITED', err.message);
    fail(503, 'UPSTREAM_ERROR', err.message);
  }
  throw err;
}

/**
 * 站点统一配置的两个 AI 智筛通道（都只在 Worker 内调用，不接收/转发用户 Key）：
 * - worker-ai：Cloudflare Workers AI 免费绑定 + 每日 Neurons 原子预算，无需平台付费 Key（首选）；
 * - modelscope：魔搭 API-Inference 的 Qwen 模型，访问令牌来自 Worker 秘密 MODELSCOPE_API_KEY，
 *   按用户与全站每日双重限额（备选）。
 * 两个通道共用同一份共享缓存：默认缓存优先、不扣次数；只有显式 refresh:true 才重新精排并覆盖。
 */
async function screenWithManagedAi(c: ApiContext, provider: SearchAiProviderId): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<Record<string, unknown>>(c.request);
  const scope = aiScopeFromBody(body);
  if (!scope.q) fail(400, 'BAD_REQUEST', '缺少查询目标');
  const refresh = body.refresh === true;
  if (!refresh) {
    const cached = await readAiScreenCache(c.env, scope);
    if (cached) return json({ ...cached, cached: true } satisfies AiWorkerScreenResponse);
  }
  const cfg = MANAGED_AI[provider];
  if (provider === 'modelscope') {
    if (!String(c.env.MODELSCOPE_API_KEY ?? '').trim()) {
      fail(503, 'UPSTREAM_ERROR', '魔搭备用通道暂未配置，请稍后再试');
    }
    const day = new Date().toISOString().slice(0, 10);
    const global = await consume(
      c.env,
      `modelscope:global:${day}`,
      MODELSCOPE_GLOBAL_DAILY_LIMIT,
      MODELSCOPE_USER_WINDOW_SEC,
    );
    if (!global.allowed) fail(429, 'RATE_LIMITED', '魔搭备用通道今日额度已用完，请稍后再试');
  }
  const perUser =
    provider === 'modelscope'
      ? await consume(c.env, `modelscope:user:${user.id}`, MODELSCOPE_USER_LIMIT, MODELSCOPE_USER_WINDOW_SEC)
      : await consume(c.env, `worker-ai:user:${user.id}`, WORKER_AI_USER_LIMIT, WORKER_AI_USER_WINDOW_SEC);
  if (!perUser.allowed) {
    fail(
      429,
      'RATE_LIMITED',
      provider === 'modelscope' ? '今日魔搭备用通道次数已达上限，请明天再试' : '今日 AI 智筛次数已达上限，请明天再试',
    );
  }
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
      model: cfg.resultModel,
      mode: cfg.mode,
      provider: cfg.provider,
      generated_at: generatedAt,
    };
    await writeAiScreenCache(c.env, scope, {
      matches: [],
      total: empty.total,
      eligible: empty.eligible,
      recalled: 0,
      provider: cfg.provider,
      model: cfg.resultModel,
      generated_at: generatedAt,
    });
    return json({ ...empty, cached: false } satisfies AiWorkerScreenResponse);
  }
  let matches;
  try {
    const profiles = candidates.map((x) => x.profile);
    matches =
      provider === 'modelscope'
        ? await rerankWithModelScope(c.env, scope.q, profiles)
        : await rerankWithWorkersAi(c.env, scope.q, profiles);
  } catch (err) {
    failManagedAi(err);
  }
  const selected = selectAiCandidates(candidates.map((x) => ({ ref: x.ref, item: x.item })), matches);
  const generatedAt = nowSec();
  const payload: AiScreenResult = {
    items: selected.map(({ candidate, reason }) => ({ ref: candidate.ref, item: candidate.item, reason })),
    total,
    eligible: recall.stats.eligible,
    recalled: candidates.length,
    limit: MAX_AI_CANDIDATES,
    model: cfg.resultModel,
    mode: cfg.mode,
    provider: cfg.provider,
    generated_at: generatedAt,
  };
  await writeAiScreenCache(c.env, scope, {
    matches: selected.map(({ candidate, reason }) => ({ id: candidate.item.id, reason })),
    total: payload.total,
    eligible: payload.eligible,
    recalled: payload.recalled,
    provider: cfg.provider,
    model: cfg.resultModel,
    generated_at: generatedAt,
  });
  return json({ ...payload, cached: false } satisfies AiWorkerScreenResponse);
}

/** Worker AI 免费通道（Cloudflare Workers AI 绑定）。 */
export async function screenWithWorkersAi(c: ApiContext): Promise<Response> {
  return screenWithManagedAi(c, 'worker-ai');
}

/** 魔搭 API-Inference 备用通道（Worker 内的站点访问令牌）。 */
export async function screenWithModelScope(c: ApiContext): Promise<Response> {
  return screenWithManagedAi(c, 'modelscope');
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
