/**
 * 魔搭 ModelScope API-Inference 备用通道：由传灯 Worker 服务端调用，访问令牌只从 Worker 秘密读取。
 *
 * - 使用 OpenAI 兼容的 Chat Completions：POST {base}/chat/completions，默认模型 Qwen/Qwen3.8-Flash-Next。
 * - 显式关闭 Qwen3 思考（enable_thinking:false），避免 reasoning 占满输出预算；不发送 GLM 专有的 thinking 字段。
 * - 不强制 response_format（部分模型不支持 json_object）；系统提示已要求只输出 JSON，解析器兼容代码围栏。
 * - 任何错误只返回脱敏提示，不记录/回传访问令牌、上游响应体或用户查询。
 */
import type { Env } from '../env';
import {
  MAX_AI_MATCHES,
  MODELSCOPE_BASE_URL,
  MODELSCOPE_MODEL,
  buildAiScreeningMessages,
  parseAiScreeningContent,
  type AiCandidateProfile,
  type AiScreeningMatch,
} from '../../shared/ai-screening';

export const MODELSCOPE_MAX_OUTPUT_TOKENS = 1_400;
export const MODELSCOPE_TIMEOUT_MS = 40_000;

export class ModelScopeError extends Error {
  code:
    | 'NOT_CONFIGURED'
    | 'AUTH'
    | 'BALANCE'
    | 'RATE'
    | 'TIMEOUT'
    | 'NETWORK'
    | 'UNAVAILABLE'
    | 'EMPTY'
    | 'FORMAT';
  constructor(code: ModelScopeError['code'], message: string) {
    super(message);
    this.name = 'ModelScopeError';
    this.code = code;
  }
}

export interface ModelScopeRerankOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** 仅供测试/兼容网关覆盖；默认使用魔搭 API-Inference 地址。 */
  baseUrl?: string;
  model?: string;
}

function extractContent(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return undefined;
  const choices = (raw as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0] as { message?: { content?: unknown } } | undefined;
  const content = first?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    // 兼容少量网关返回 [{type:'text', text:'...'}] 的分片形式。
    const text = content
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .join('');
    return text || undefined;
  }
  return undefined;
}

/** 在 Worker 内调用魔搭 API-Inference 对候选精排，只返回白名单内的命中与简短理由。 */
export async function rerankWithModelScope(
  env: Pick<Env, 'MODELSCOPE_API_KEY' | 'MODELSCOPE_BASE_URL'>,
  query: string,
  profiles: readonly AiCandidateProfile[],
  options: ModelScopeRerankOptions = {},
): Promise<AiScreeningMatch[]> {
  const apiKey = String(env.MODELSCOPE_API_KEY ?? '').trim();
  if (!apiKey) throw new ModelScopeError('NOT_CONFIGURED', '魔搭备用通道暂未配置');

  const baseUrl = String(options.baseUrl ?? env.MODELSCOPE_BASE_URL ?? MODELSCOPE_BASE_URL).trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(baseUrl)) throw new ModelScopeError('NOT_CONFIGURED', '魔搭备用通道地址配置有误');
  const model = options.model ?? MODELSCOPE_MODEL;
  const messages = buildAiScreeningMessages(query, profiles);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? MODELSCOPE_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        // Qwen3 系列可能默认开启思考；分类任务显式关闭，避免 reasoning 挤占 max_tokens。
        enable_thinking: false,
        temperature: 0.1,
        max_tokens: MODELSCOPE_MAX_OUTPUT_TOKENS,
        stream: false,
      }),
      signal: controller?.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    if (aborted) throw new ModelScopeError('TIMEOUT', '魔搭备用通道响应超时，请稍后再试');
    throw new ModelScopeError('NETWORK', '无法连接魔搭备用通道，请稍后再试');
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ModelScopeError('AUTH', '魔搭备用通道鉴权失败或账号未完成绑定/实名，请稍后再试');
    }
    if (response.status === 402 || response.status === 409) {
      throw new ModelScopeError('BALANCE', '魔搭备用通道今日免费额度已用完或暂不支持该模型，请稍后再试');
    }
    if (response.status === 429) {
      throw new ModelScopeError('RATE', '魔搭备用通道请求太频繁或额度已用完，请稍后再试');
    }
    throw new ModelScopeError('UNAVAILABLE', `魔搭备用通道暂时不可用（HTTP ${response.status}）`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ModelScopeError('FORMAT', '魔搭备用通道返回了无法识别的数据');
  }
  const content = extractContent(data);
  if (content === undefined || content === null || content === '') {
    throw new ModelScopeError('EMPTY', '魔搭备用通道没有返回筛选结果');
  }
  try {
    return parseAiScreeningContent(content, profiles.map((p) => p.ref)).slice(0, MAX_AI_MATCHES);
  } catch (err) {
    throw new ModelScopeError('FORMAT', err instanceof Error ? err.message : '模型返回无法解析');
  }
}
