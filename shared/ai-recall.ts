/**
 * AI 智筛的“多路召回 + 融合”纯逻辑：字面、受控别名、语义向量三路并行召回，
 * 再按加权 RRF 合并去重；最终交给 AI 的候选不按发布时间一刀切。
 */
import type { MaterialListItem } from './types';
import {
  WORKER_AI_CHAT_LABEL,
  WORKER_AI_CHAT_MODEL,
  WORKER_AI_EMBEDDING_MODEL,
  buildAiCandidateProfile,
} from './ai-screening';
import { normalizeSearchText, type SearchRankCandidate } from './search-assist';

export { WORKER_AI_CHAT_LABEL, WORKER_AI_CHAT_MODEL, WORKER_AI_EMBEDDING_MODEL };

const RRF_K = 60;
const RRF_WEIGHTS = { lexical: 1, alias: 0.9, semantic: 1.15 } as const;
const GUARANTEED_PER_ROUTE = 8;

export interface AiRecallRoutes<T> {
  lexical: readonly T[];
  alias: readonly T[];
  semantic: readonly T[];
}

export type AiRecallStats = {
  /** 符合硬筛选、参与本次召回的全库资料数。 */
  eligible: number;
  /** 各路命中的数量（去重前），用于诊断；semantic=0 表示本次未拿到语义向量。 */
  lexical: number;
  alias: number;
  semantic: number;
  recalled: number;
};

/** 原查询及按空格/标点拆出的检索词（去重）。 */
export function lexicalQueryTerms(query: unknown): string[] {
  const q = normalizeSearchText(typeof query === 'string' ? query : '');
  if (!q) return [];
  const parts = q
    .split(/[\s,，。；;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 || /[\u4e00-\u9fff]/.test(t));
  return [...new Set([q, ...parts])];
}

/**
 * 融合三路召回：每路先保证靠前命中的一小批，再按加权 RRF 填满；
 * 若三路合计覆盖不足（例如无向量可用），才用较新资料补足。全库不超过上限时全部保留。
 */
export function fuseRecallCandidates<T extends Pick<SearchRankCandidate, 'id' | 'published_at'>>(
  rows: readonly T[],
  routes: AiRecallRoutes<T>,
  limit: number,
): T[] {
  const cap = Math.max(1, Math.floor(limit));
  if (rows.length <= cap) return [...rows];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const scores = new Map<string, { score: number; bestRank: number }>();
  for (const route of Object.keys(RRF_WEIGHTS) as Array<keyof typeof RRF_WEIGHTS>) {
    routes[route].forEach((row, index) => {
      if (!byId.has(row.id)) return;
      const prev = scores.get(row.id) ?? { score: 0, bestRank: Number.MAX_SAFE_INTEGER };
      prev.score += RRF_WEIGHTS[route] / (RRF_K + index + 1);
      prev.bestRank = Math.min(prev.bestRank, index + 1);
      scores.set(row.id, prev);
    });
  }
  const ranked = [...scores.entries()]
    .map(([id, s]) => ({ row: byId.get(id)!, ...s }))
    .sort((a, b) =>
      b.score - a.score
      || a.bestRank - b.bestRank
      || (b.row.published_at ?? 0) - (a.row.published_at ?? 0)
      || a.row.id.localeCompare(b.row.id));
  const picked: T[] = [];
  const seen = new Set<string>();
  const add = (row: T | undefined) => {
    if (!row || seen.has(row.id) || picked.length >= cap) return;
    seen.add(row.id);
    picked.push(row);
  };
  for (const route of Object.keys(RRF_WEIGHTS) as Array<keyof typeof RRF_WEIGHTS>) {
    for (const row of routes[route].slice(0, GUARANTEED_PER_ROUTE)) {
      add(byId.get(row.id));
    }
  }
  for (const item of ranked) add(item.row);
  if (picked.length < cap) {
    for (const row of rows) add(row);
  }
  return picked;
}

/** 语义向量召回：按余弦相似度降序，同分较新优先；只返回参与本次召回的候选。 */
export function rankSemanticCandidates<T extends Pick<SearchRankCandidate, 'id' | 'published_at'>>(
  rows: readonly T[],
  vectors: ReadonlyMap<string, Float32Array>,
  queryVector: Float32Array,
): T[] {
  return rows
    .map((row) => {
      const vector = vectors.get(row.id);
      return vector ? { row, score: cosineSimilarity(queryVector, vector) } : null;
    })
    .filter((x): x is { row: T; score: number } => x !== null && Number.isFinite(x.score) && x.score > 0)
    .sort((a, b) =>
      b.score - a.score
      || (b.row.published_at ?? 0) - (a.row.published_at ?? 0)
      || a.row.id.localeCompare(b.row.id))
    .map((x) => x.row);
}

/** 送 embedding 的文档画像：与 AI 精排使用同一套公开字段清洗与截断。 */
export function buildEmbeddingText(item: MaterialListItem, rawDescription: unknown): string {
  const p = buildAiCandidateProfile('doc', item, rawDescription);
  return [
    `标题：${p.title}`,
    `类型：${p.type}`,
    `课程：${p.course}`,
    `学院：${p.college}`,
    `标签：${p.tags.join('、')}`,
    `简介：${p.description}`,
  ].join('\n');
}

export function encodeEmbeddingVector(vector: ArrayLike<number>): string {
  const values = Float32Array.from(vector);
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeEmbeddingVector(encoded: string): Float32Array | null {
  try {
    const binary = atob(encoded);
    if (!binary || binary.length % 4 !== 0) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Float32Array(bytes.buffer, 0, bytes.byteLength / 4);
  } catch {
    return null;
  }
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / Math.sqrt(normA * normB);
}
