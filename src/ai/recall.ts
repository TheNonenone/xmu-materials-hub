/**
 * AI 智筛第一阶段：全库多路召回。
 * - 字面路：全库按原查询/拆分词做确定性词法打分；
 * - 别名路：只看人工受控别名（如 计网↔计算机网络）；
 * - 语义路：公开画像 embedding 余弦相似度（Workers AI 免费 embedding 模型）。
 * 三路用加权 RRF 融合去重；全库不超过送审上限时全部保留，不做“最新 400”预截断。
 */
import type { Env } from '../env';
import type { SubmissionListRow } from '../db/map';
import { MAX_AI_CANDIDATES } from '../../shared/ai-screening';
import {
  fuseRecallCandidates,
  lexicalQueryTerms,
  rankSemanticCandidates,
  type AiRecallStats,
} from '../../shared/ai-recall';
import { curatedAliasTerms, rankLexicalCandidates } from '../../shared/search-assist';
import { embedRecallQuery, ensureDocumentEmbeddings } from './workers-ai';

export type { AiRecallStats };

export interface HybridRecallResult {
  rows: SubmissionListRow[];
  stats: AiRecallStats;
}

export async function recallAiCandidates(
  env: Env,
  rows: readonly SubmissionListRow[],
  query: string,
  limit = MAX_AI_CANDIDATES,
): Promise<HybridRecallResult> {
  const cap = Math.max(1, Math.floor(limit));
  if (rows.length <= cap) {
    return {
      rows: [...rows],
      stats: { eligible: rows.length, lexical: 0, alias: 0, semantic: 0, recalled: rows.length },
    };
  }
  const lexicalRows = rankLexicalCandidates(rows, lexicalQueryTerms(query)).map((x) => x.row);
  const aliasTerms = curatedAliasTerms(query);
  const aliasRows = aliasTerms.length > 0
    ? rankLexicalCandidates(rows, aliasTerms).map((x) => x.row)
    : [];
  let semanticRows: SubmissionListRow[] = [];
  if (env.AI) {
    const vectors = await ensureDocumentEmbeddings(env, rows);
    if (vectors.size > 0) {
      const queryVector = await embedRecallQuery(env, query);
      if (queryVector) semanticRows = rankSemanticCandidates(rows, vectors, queryVector);
    }
  }
  const picked = fuseRecallCandidates(
    rows,
    { lexical: lexicalRows, alias: aliasRows, semantic: semanticRows },
    cap,
  );
  return {
    rows: picked,
    stats: {
      eligible: rows.length,
      lexical: lexicalRows.length,
      alias: aliasRows.length,
      semantic: semanticRows.length,
      recalled: picked.length,
    },
  };
}
