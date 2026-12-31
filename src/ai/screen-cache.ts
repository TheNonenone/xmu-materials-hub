/**
 * AI 智筛共享缓存（D1）。
 *
 * - 按“规范化查询 + 硬筛选”唯一键只保留最近一次成功结果，重筛覆盖，不做历史版本。
 * - 缓存跨用户、跨 AI 通道（魔搭 / Worker AI）共享；只保存资料 id 与清洗后的简短依据，不保存任何 Key。
 * - 旧版 GLM 官方缓存行（provider=glm）不再被读取，等同未命中。
 * - 读取时用当前仍已发布的资料回填卡片，已下架/删除的条目不会从旧缓存继续露出。
 * - 缓存读写失败只是退回无缓存模式，不阻断本次 AI 智筛或原词搜索。
 */
import type { Env } from '../env';
import { SUBMISSION_SELECT, toListItem, type SubmissionListRow } from '../db/map';
import { aiScreenCacheKey, type AiScreenScope } from '../../shared/ai-screen-cache';
import {
  MAX_AI_CANDIDATES,
  MAX_AI_MATCHES,
  sanitizeAiReason,
  type AiScreenResult,
  type AiScreenedItem,
  type SearchAiProviderId,
} from '../../shared/ai-screening';
import type { MaterialListItem } from '../../shared/types';

export interface AiScreenCacheMatch {
  id: string;
  reason: string;
}

export interface AiScreenCacheDraft {
  matches: readonly AiScreenCacheMatch[];
  total: number;
  eligible: number;
  recalled: number;
  provider: SearchAiProviderId;
  model: string;
  generated_at: number;
}

interface StoredAiScreenRow {
  cache_key: string;
  query_text: string;
  scope_json: string;
  matches_json: string;
  total: number;
  eligible: number;
  recalled: number;
  provider: string;
  model: string;
  generated_at: number;
}

function boundedInt(value: unknown, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : min;
  return Math.min(max, Math.max(min, n));
}

function normalizedProvider(raw: unknown): SearchAiProviderId | null {
  return raw === 'modelscope' || raw === 'worker-ai' ? raw : null;
}

/** 校验并清洗落库/读出的匹配：只留 id + 限长纯文本理由，丢未知形状、重复 id、超限项。 */
export function sanitizeAiScreenMatches(raw: unknown): AiScreenCacheMatch[] {
  if (!Array.isArray(raw)) return [];
  const out: AiScreenCacheMatch[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_AI_MATCHES) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const idRaw = (entry as { id?: unknown }).id;
    if (typeof idRaw !== 'string') continue;
    const id = idRaw.trim();
    if (!id || id.length > 128 || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, reason: sanitizeAiReason((entry as { reason?: unknown }).reason) });
  }
  return out;
}

function parseStoredMatches(raw: string): AiScreenCacheMatch[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? sanitizeAiScreenMatches(parsed) : null;
  } catch {
    return null;
  }
}

export async function loadPublishedScreenItems(
  db: D1Database,
  matches: readonly AiScreenCacheMatch[],
): Promise<Map<string, MaterialListItem>> {
  const ids = [...new Set(matches.map((m) => m.id))].slice(0, MAX_AI_MATCHES);
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => '?').join(', ');
  const result = await db
    .prepare(`${SUBMISSION_SELECT} WHERE s.status = 'published' AND s.id IN (${placeholders})`)
    .bind(...ids)
    .all<SubmissionListRow>();
  return new Map((result.results ?? []).map((row) => [row.id, toListItem(row)]));
}

/** 读取共享缓存。未命中、数据损坏、条目已全部下架或 D1 暂不可用都返回 null。 */
export async function readAiScreenCache(env: Env, scope: AiScreenScope): Promise<AiScreenResult | null> {
  let row: StoredAiScreenRow | null;
  try {
    row = await env.DB.prepare(
      `SELECT cache_key, query_text, scope_json, matches_json, total, eligible, recalled, provider, model, generated_at
       FROM ai_screen_cache WHERE cache_key = ?`,
    )
      .bind(aiScreenCacheKey(scope))
      .first<StoredAiScreenRow>();
  } catch {
    console.error('ai_screen_cache_read_failed');
    return null;
  }
  if (!row) return null;
  const provider = normalizedProvider(row.provider);
  const matches = parseStoredMatches(row.matches_json);
  if (!provider || !matches) return null;
  let liveItems: Map<string, MaterialListItem>;
  try {
    liveItems = await loadPublishedScreenItems(env.DB, matches);
  } catch {
    console.error('ai_screen_cache_rehydrate_failed');
    return null;
  }
  const items: AiScreenedItem[] = [];
  for (const match of matches) {
    const item = liveItems.get(match.id);
    if (!item) continue;
    items.push({ ref: `c${items.length + 1}`, item, reason: match.reason });
  }
  // 有命中但如今没有任何一条仍公开：按未命中处理，不再展示旧结果；空结果是合法缓存，照常返回。
  if (matches.length > 0 && items.length === 0) return null;
  return {
    items,
    total: boundedInt(row.total, 0, 1_000_000),
    eligible: boundedInt(row.eligible, 0, 1_000_000),
    recalled: boundedInt(row.recalled, 0, MAX_AI_CANDIDATES),
    limit: MAX_AI_CANDIDATES,
    model: typeof row.model === 'string' && row.model.trim() ? row.model.trim().slice(0, 80) : provider,
    mode: provider === 'worker-ai' ? 'worker_ai_rerank' : 'ai_screening',
    provider,
    generated_at: boundedInt(row.generated_at, 0, Number.MAX_SAFE_INTEGER),
  };
}

/** 写入/覆盖同一查询键的最近一次成功结果。只 upsert 一行，不保留历史；失败返回 false。 */
export async function writeAiScreenCache(
  env: Env,
  scope: AiScreenScope,
  draft: AiScreenCacheDraft,
): Promise<boolean> {
  const provider = normalizedProvider(draft.provider);
  if (!provider || !scope.q) return false;
  const matches = sanitizeAiScreenMatches(draft.matches);
  const generatedAt = boundedInt(draft.generated_at, 0, Number.MAX_SAFE_INTEGER);
  const model = String(draft.model ?? '').trim().slice(0, 80) || provider;
  try {
    await env.DB.prepare(
      `INSERT INTO ai_screen_cache
         (cache_key, query_text, scope_json, matches_json, total, eligible, recalled, provider, model, generated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET
         query_text = excluded.query_text,
         scope_json = excluded.scope_json,
         matches_json = excluded.matches_json,
         total = excluded.total,
         eligible = excluded.eligible,
         recalled = excluded.recalled,
         provider = excluded.provider,
         model = excluded.model,
         generated_at = excluded.generated_at`,
    )
      .bind(
        aiScreenCacheKey(scope),
        scope.q,
        JSON.stringify(scope),
        JSON.stringify(matches),
        boundedInt(draft.total, 0, 1_000_000),
        boundedInt(draft.eligible, 0, 1_000_000),
        boundedInt(draft.recalled, 0, MAX_AI_CANDIDATES),
        provider,
        model,
        generatedAt,
      )
      .run();
    return true;
  } catch {
    console.error('ai_screen_cache_write_failed');
    return false;
  }
}
