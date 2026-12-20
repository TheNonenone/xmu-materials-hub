/**
 * Cloudflare Workers AI 免费通道（仅使用免费额度内的 embedding + 文本模型）。
 *
 * 两层保护，保证不产生 Workers AI 超额费用：
 * 1. 只选 @cf/qwen/qwen3-embedding-0.6b 与 @cf/zai-org/glm-4.7-flash，不调用要求付费计划的模型；
 * 2. 每次调用前在 D1 原子预留 Neurons，调用后按 usage 结算；当日预算严格低于官方 10,000 免费额度。
 * 发送的只有已登录用户可见的已发布公开资料画像；不保存 Worker AI 原始回答。
 */
import type { Env } from '../env';
import { toListItem, type SubmissionListRow } from '../db/map';
import {
  WORKER_AI_CHAT_MODEL,
  WORKER_AI_EMBEDDING_MODEL,
  buildEmbeddingText,
  decodeEmbeddingVector,
  encodeEmbeddingVector,
} from '../../shared/ai-recall';
import {
  MAX_AI_MATCHES,
  buildAiScreeningMessages,
  parseAiScreeningContent,
  type AiCandidateProfile,
  type AiScreeningMatch,
} from '../../shared/ai-screening';

/** 每日硬预算低于 Workers AI 的 10,000 免费 Neurons；仅在免费额度内运行。 */
export const WORKER_AI_DAILY_NEURON_BUDGET = 7_500;
export const WORKER_AI_MAX_OUTPUT_TOKENS = 1_400;
/** 以下为 Cloudflare 官方给免费额度可用模型的 Neurons / 百万 tokens 单价。 */
const CHAT_INPUT_NEURONS_PER_M = 5_500;
const CHAT_OUTPUT_NEURONS_PER_M = 36_400;
const EMBEDDING_INPUT_NEURONS_PER_M = 1_075;
const EMBEDDING_BATCH_SIZE = 48;
const EMBEDDING_MAX_BATCHES_PER_SEARCH = 64;

export class WorkerAiError extends Error {
  code: 'UNAVAILABLE' | 'QUOTA' | 'EMPTY' | 'FORMAT';
  constructor(code: WorkerAiError['code'], message: string) {
    super(message);
    this.name = 'WorkerAiError';
    this.code = code;
  }
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 预留输入按 UTF-8 字节数保守折算（token 数不会高于字节数），输出按 max_tokens 上限预留。 */
export function estimateWorkerChatReservation(messages: unknown, maxTokens: number): number {
  const inputUpper = Math.ceil(utf8Bytes(JSON.stringify(messages)) * 1.25);
  return Math.max(
    1,
    Math.ceil(
      (inputUpper * CHAT_INPUT_NEURONS_PER_M + maxTokens * CHAT_OUTPUT_NEURONS_PER_M) / 1_000_000,
    ),
  );
}

export function estimateEmbeddingReservation(texts: readonly string[]): number {
  const inputUpper = Math.ceil(utf8Bytes(texts.join('\n')) * 1.25);
  return Math.max(1, Math.ceil((inputUpper * EMBEDDING_INPUT_NEURONS_PER_M) / 1_000_000));
}

export function workerChatNeuronCost(promptTokens: number, completionTokens: number): number {
  return Math.max(
    0,
    Math.ceil(
      (Math.max(0, promptTokens) * CHAT_INPUT_NEURONS_PER_M
        + Math.max(0, completionTokens) * CHAT_OUTPUT_NEURONS_PER_M) / 1_000_000,
    ),
  );
}

function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

interface BudgetReservation {
  day: string;
  estimated: number;
}

async function reserveBudget(env: Env, estimated: number, nowMs: number): Promise<BudgetReservation | null> {
  const day = utcDay(nowMs);
  const now = Math.floor(nowMs / 1000);
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO ai_usage_daily (day, reserved_neurons, spent_neurons, updated_at) VALUES (?, 0, 0, ?)',
    ).bind(day, now).run();
    const r = await env.DB.prepare(
      `UPDATE ai_usage_daily
       SET reserved_neurons = reserved_neurons + ?, updated_at = ?
       WHERE day = ? AND reserved_neurons + spent_neurons + ? <= ?`,
    ).bind(estimated, now, day, estimated, WORKER_AI_DAILY_NEURON_BUDGET).run();
    return (r.meta.changes ?? 0) > 0 ? { day, estimated } : null;
  } catch {
    // 预算账本不可用时宁可不调用 AI，也不冒险产生未计量的 Workers AI 用量。
    console.error('workers_ai_budget_unavailable');
    return null;
  }
}

async function settleBudget(env: Env, reservation: BudgetReservation, actual: number, nowMs: number): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE ai_usage_daily
       SET reserved_neurons = MAX(0, reserved_neurons - ?), spent_neurons = spent_neurons + ?, updated_at = ?
       WHERE day = ?`,
    ).bind(reservation.estimated, Math.max(0, Math.ceil(actual)), Math.floor(nowMs / 1000), reservation.day).run();
  } catch {
    // 未结算的预留仍占用当日预算（只会更保守），不会放大可用额度。
    console.error('workers_ai_budget_settle_failed');
  }
}

async function withBudget<T>(
  env: Env,
  reservation: BudgetReservation,
  run: () => Promise<T>,
  actualFrom: (result: T) => number | null,
): Promise<T> {
  try {
    const result = await run();
    const actual = actualFrom(result);
    await settleBudget(env, reservation, actual ?? reservation.estimated, Date.now());
    return result;
  } catch (err) {
    // 失败时保守按预留额记账（不退还），防止供应商已计量而账本漏记。
    await settleBudget(env, reservation, reservation.estimated, Date.now());
    throw err;
  }
}

function parseEmbeddingVectors(raw: unknown): number[][] | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = (raw as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length === 0) return null;
  const out: number[][] = [];
  for (const row of data) {
    if (!Array.isArray(row) || row.length === 0 || !row.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      return null;
    }
    out.push(row as number[]);
  }
  return out;
}

async function runEmbedding(
  env: Env,
  input: { documents: string[] } | { queries: string[] },
  texts: readonly string[],
): Promise<number[][] | null> {
  const ai = env.AI;
  if (!ai) return null;
  const estimated = estimateEmbeddingReservation(texts);
  const reservation = await reserveBudget(env, estimated, Date.now());
  if (!reservation) return null;
  try {
    const raw = await withBudget(env, reservation, () => ai.run(WORKER_AI_EMBEDDING_MODEL, input), () => null);
    return parseEmbeddingVectors(raw);
  } catch {
    console.error('workers_ai_embedding_failed');
    return null;
  }
}

interface StoredEmbeddingRow {
  submission_id: string;
  dims: number;
  vector: string;
  content_text: string;
}

/**
 * 读取已有文档向量，仅对缺失/内容变化的新资料补算并缓存到 D1；任何一步失败都只让语义路缺席，
 * 字面/别名召回仍可用。文档向量由公开画像清洗文本生成，不上传原文或下载链接。
 */
export async function ensureDocumentEmbeddings(
  env: Env,
  rows: readonly SubmissionListRow[],
): Promise<Map<string, Float32Array>> {
  const vectors = new Map<string, Float32Array>();
  if (!env.AI || rows.length === 0) return vectors;
  const prepared = rows.map((row) => ({
    id: row.id,
    text: buildEmbeddingText(toListItem(row), row.description),
  }));
  let stored = new Map<string, StoredEmbeddingRow>();
  try {
    const result = await env.DB.prepare(
      'SELECT submission_id, dims, vector, content_text FROM material_embeddings WHERE model = ?',
    ).bind(WORKER_AI_EMBEDDING_MODEL).all<StoredEmbeddingRow>();
    stored = new Map((result.results ?? []).map((r) => [r.submission_id, r]));
  } catch {
    // 迁移尚未执行或索引读取失败：本次仍可按需算向量，但不写坏请求。
    stored = new Map();
  }
  const missing: Array<{ id: string; text: string }> = [];
  for (const doc of prepared) {
    const cached = stored.get(doc.id);
    if (cached && cached.content_text === doc.text && cached.dims > 0) {
      const vec = decodeEmbeddingVector(cached.vector);
      if (vec && vec.length === cached.dims) {
        vectors.set(doc.id, vec);
        continue;
      }
    }
    missing.push(doc);
  }
  const batches = missing.slice(0, EMBEDDING_BATCH_SIZE * EMBEDDING_MAX_BATCHES_PER_SEARCH);
  for (let start = 0; start < batches.length; start += EMBEDDING_BATCH_SIZE) {
    const batch = batches.slice(start, start + EMBEDDING_BATCH_SIZE);
    const data = await runEmbedding(env, { documents: batch.map((x) => x.text) }, batch.map((x) => x.text));
    if (!data || data.length !== batch.length) continue;
    const stmts: D1PreparedStatement[] = [];
    const now = Math.floor(Date.now() / 1000);
    for (let i = 0; i < batch.length; i += 1) {
      const doc = batch[i]!;
      const vec = data[i]!;
      const vector = Float32Array.from(vec);
      vectors.set(doc.id, vector);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO material_embeddings (submission_id, model, dims, vector, content_text, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(submission_id, model) DO UPDATE SET
             dims = excluded.dims, vector = excluded.vector, content_text = excluded.content_text, updated_at = excluded.updated_at`,
        ).bind(doc.id, WORKER_AI_EMBEDDING_MODEL, vector.length, encodeEmbeddingVector(vector), doc.text, now),
      );
    }
    try {
      await env.DB.batch(stmts);
    } catch {
      // 写缓存失败不影响本次召回；下次会重新补算该批。
      console.error('workers_ai_embedding_cache_failed');
    }
  }
  return vectors;
}

export async function embedRecallQuery(env: Env, query: string): Promise<Float32Array | null> {
  const data = await runEmbedding(env, { queries: [query] }, [query]);
  const vec = data?.[0];
  return vec && vec.length > 0 ? Float32Array.from(vec) : null;
}

interface ChatResultShape {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

function chatContent(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return undefined;
  const result = raw as ChatResultShape & { response?: unknown };
  return result.choices?.[0]?.message?.content ?? result.response;
}

function chatActualCost(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const usage = (raw as ChatResultShape).usage;
  const prompt = usage?.prompt_tokens;
  const completion = usage?.completion_tokens;
  if (typeof prompt !== 'number' || typeof completion !== 'number') return null;
  return workerChatNeuronCost(prompt, completion);
}

/** 在 Worker 内调用 Workers AI 对已召回的候选精排，返回白名单内的命中与简短理由。 */
export async function rerankWithWorkersAi(
  env: Env,
  query: string,
  profiles: readonly AiCandidateProfile[],
): Promise<AiScreeningMatch[]> {
  const ai = env.AI;
  if (!ai) throw new WorkerAiError('UNAVAILABLE', 'Worker AI 暂未配置');
  const messages = buildAiScreeningMessages(query, profiles);
  const estimated = estimateWorkerChatReservation(messages, WORKER_AI_MAX_OUTPUT_TOKENS);
  const reservation = await reserveBudget(env, estimated, Date.now());
  if (!reservation) throw new WorkerAiError('QUOTA', 'Worker AI 今日免费额度已用完，请稍后重试');
  let raw: Awaited<ReturnType<typeof ai.run>>;
  try {
    raw = await withBudget(
      env,
      reservation,
      () => ai.run(WORKER_AI_CHAT_MODEL, {
        messages,
        response_format: { type: 'json_object' },
        // GLM-4.7-Flash 默认开启思考；显式关闭，避免 reasoning token 挤占预算与输出。
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.1,
        max_tokens: WORKER_AI_MAX_OUTPUT_TOKENS,
        stream: false,
      }),
      chatActualCost,
    );
  } catch {
    console.error('workers_ai_rerank_failed');
    throw new WorkerAiError('UNAVAILABLE', 'Worker AI 暂时不可用，请稍后重试');
  }
  const content = chatContent(raw);
  if (content === null || content === undefined || content === '') {
    throw new WorkerAiError('EMPTY', 'AI 没有返回筛选结果');
  }
  try {
    return parseAiScreeningContent(content, profiles.map((p) => p.ref)).slice(0, MAX_AI_MATCHES);
  } catch (err) {
    throw new WorkerAiError('FORMAT', err instanceof Error ? err.message : '模型返回无法解析');
  }
}
