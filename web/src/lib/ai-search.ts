/**
 * 浏览器端 BYOK AI 资料筛选（替代原来的“生成相近检索词”）。
 *
 * 安全约定：API Key 只存在本模块内存变量里，不写 localStorage/sessionStorage，
 * 不发给传灯 Worker，不写 console。页面刷新/关闭、退出登录或切换通道即清除。
 * 这里只服务 DeepSeek 主通道；Workers AI 免费通道由传灯 Worker 在服务端调用。
 * 发往模型的内容只有用户查询目标和 Worker 已清洗过的少量公开候选画像
 * （标题/类型/课程/学院/标签/截断简介），不含原文、下载链接、提交者身份或私有字段。
 */

import type { AiCandidateProfile, AiScreeningMatch } from '../../../shared/ai-screening';
import {
  DEFAULT_SEARCH_AI,
  MAX_AI_CANDIDATES,
  buildAiScreeningMessages,
  parseAiScreeningContent,
} from '../../../shared/ai-screening';

let sessionKey = '';
const screeningCache = new Map<string, { expires: number; matches: AiScreeningMatch[] }>();
// 当前缓存归属的调用方 Key（只存在内存里，不落存储/日志）与代际号。
// 换 Key、退出登录或清除 Key 时清空缓存并推进代际号，使旧请求的迟到响应不能写回污染新调用方。
let cachePrincipal = '';
let cacheGeneration = 0;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 20;
const MAX_OUTPUT_TOKENS = 1400;

function invalidateScreeningCache(): void {
  screeningCache.clear();
  cacheGeneration += 1;
}

export class SearchAiError extends Error {
  code: 'NO_KEY' | 'BAD_KEY' | 'AUTH' | 'BALANCE' | 'RATE' | 'TIMEOUT' | 'NETWORK' | 'FORMAT' | 'HTTP' | 'EMPTY';
  constructor(code: SearchAiError['code'], message: string) {
    super(message);
    this.name = 'SearchAiError';
    this.code = code;
  }
}

export function setSearchAiKey(key: string): string {
  const cleaned = String(key ?? '').replace(/[\r\n\t]/g, '').trim();
  if (!cleaned || cleaned.length > 512 || /\s/.test(cleaned)) {
    throw new SearchAiError('BAD_KEY', '请粘贴有效的 API Key（不应包含空格或换行）');
  }
  sessionKey = cleaned;
  cachePrincipal = '';
  invalidateScreeningCache();
  return cleaned;
}

export function getSearchAiKey(): string {
  return sessionKey;
}

export function clearSearchAiKey(): void {
  sessionKey = '';
  cachePrincipal = '';
  invalidateScreeningCache();
}

export function __resetSearchAiForTests(): void {
  clearSearchAiKey();
}

export interface ScreenQueryOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** 用户主动“重新 AI 智筛”时绕过本页内存缓存，真实重新请求模型。 */
  bypassCache?: boolean;
}

/**
 * 让用户自己的模型在 Worker 给出的候选里判断哪些真正匹配。
 * 返回仅供白名单内 ref 的命中列表（可能为空）；空匹配是合法结果，不是错误。
 */
export async function screenSearchCandidates(
  query: string,
  candidates: readonly AiCandidateProfile[],
  options: ScreenQueryOptions = {},
): Promise<AiScreeningMatch[]> {
  const q = String(query ?? '').trim().slice(0, 300);
  if (!q || candidates.length === 0) return [];
  const key = options.apiKey ?? sessionKey;
  if (!key) throw new SearchAiError('NO_KEY', '还没有填写自己的 AI API Key');
  if (key.length > 512 || /\s/.test(key)) throw new SearchAiError('BAD_KEY', 'API Key 格式有误');

  const model = options.model ?? DEFAULT_SEARCH_AI.model;
  const baseUrl = (options.baseUrl ?? DEFAULT_SEARCH_AI.baseUrl).replace(/\/+$/, '');
  const now = options.now ?? Date.now;
  const bounded = candidates.slice(0, MAX_AI_CANDIDATES);
  // 缓存按“调用方 Key”隔离；同一页面换号/换 Key 后不会读到上一位用户的结果。
  if (cachePrincipal !== key) {
    cachePrincipal = key;
    invalidateScreeningCache();
  }
  const generation = cacheGeneration;
  const messages = buildAiScreeningMessages(q, bounded);
  // 键包含实际发送的端点、模型、系统提示词、当前查询和清洗后的候选画像；
  // 候选/提示词/端点变化都会重新请求，不把旧上下文或旧结果串到新问题里。
  const cacheKey = JSON.stringify({ model, baseUrl, messages });
  if (!options.bypassCache) {
    const hit = screeningCache.get(cacheKey);
    if (hit && hit.expires > now()) return hit.matches.map((m) => ({ ...m }));
    if (hit) screeningCache.delete(cacheKey);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        response_format: { type: 'json_object' },
        // 官方模型默认开启思考；筛选任务是短 JSON 分类，显式关闭以控制延迟和输出预算。
        thinking: { type: 'disabled' },
        temperature: 0.1,
        max_tokens: MAX_OUTPUT_TOKENS,
        stream: false,
      }),
      signal: controller?.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    if (aborted) throw new SearchAiError('TIMEOUT', 'AI 服务响应超时，已先显示原词结果');
    throw new SearchAiError('NETWORK', '无法连接 AI 服务（请检查网络或服务商是否允许浏览器直连）');
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new SearchAiError('AUTH', 'AI API Key 无效或无权调用该模型');
    if (response.status === 402) throw new SearchAiError('BALANCE', 'AI 账户余额不足');
    if (response.status === 429) throw new SearchAiError('RATE', 'AI 服务请求太频繁，请稍后再试');
    throw new SearchAiError('HTTP', `AI 服务暂时不可用（HTTP ${response.status}）`);
  }

  let content: unknown;
  try {
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    content = data.choices?.[0]?.message?.content;
  } catch {
    throw new SearchAiError('FORMAT', 'AI 服务返回了无法识别的数据');
  }
  if (content === null || content === undefined) throw new SearchAiError('EMPTY', '模型没有返回筛选结果');
  let matches: AiScreeningMatch[];
  try {
    matches = parseAiScreeningContent(content, bounded.map((c) => c.ref));
  } catch (err) {
    throw new SearchAiError('FORMAT', err instanceof Error ? err.message : '模型返回无法解析');
  }

  // 只有仍处于同一调用方/缓存代际时才写回；退出登录/换 Key 后才返回的旧响应直接丢弃。
  if (generation === cacheGeneration && cachePrincipal === key) {
    screeningCache.set(cacheKey, { expires: now() + CACHE_TTL_MS, matches: matches.map((m) => ({ ...m })) });
    while (screeningCache.size > CACHE_MAX) {
      const first = screeningCache.keys().next().value as string | undefined;
      if (first === undefined) break;
      screeningCache.delete(first);
    }
  }
  return matches.map((m) => ({ ...m }));
}
