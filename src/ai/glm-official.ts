/**
 * GLM 官方通道（智谱 BigModel）：由传灯 Worker 服务端调用，Key 只从 Worker 秘密读取。
 *
 * - 使用 OpenAI 兼容的 Chat Completions：POST {base}/chat/completions，模型 glm-4.7-flash。
 * - 关闭思考（thinking.type=disabled）并要求 JSON 对象输出；只把已清洗的公开候选画像发给模型。
 * - 任何错误只返回脱敏提示，不记录/回传 API Key、上游响应体或用户查询。
 */
import type { Env } from '../env';
import {
  GLM_OFFICIAL_BASE_URL,
  GLM_OFFICIAL_MODEL,
  MAX_AI_MATCHES,
  buildAiScreeningMessages,
  parseAiScreeningContent,
  type AiCandidateProfile,
  type AiScreeningMatch,
} from '../../shared/ai-screening';

export const GLM_OFFICIAL_MAX_OUTPUT_TOKENS = 1_400;
export const GLM_OFFICIAL_TIMEOUT_MS = 30_000;

export class GlmOfficialError extends Error {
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
  constructor(code: GlmOfficialError['code'], message: string) {
    super(message);
    this.name = 'GlmOfficialError';
    this.code = code;
  }
}

export interface GlmOfficialRerankOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** 仅供测试/自托管网关覆盖；默认使用智谱官方地址。 */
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

/** 在 Worker 内调用智谱官方 GLM-4.7-Flash 对候选精排，只返回白名单内的命中与简短理由。 */
export async function rerankWithGlmOfficial(
  env: Pick<Env, 'GLM_API_KEY' | 'GLM_BASE_URL'>,
  query: string,
  profiles: readonly AiCandidateProfile[],
  options: GlmOfficialRerankOptions = {},
): Promise<AiScreeningMatch[]> {
  const apiKey = String(env.GLM_API_KEY ?? '').trim();
  if (!apiKey) throw new GlmOfficialError('NOT_CONFIGURED', 'GLM 官方通道暂未配置');

  const baseUrl = String(options.baseUrl ?? env.GLM_BASE_URL ?? GLM_OFFICIAL_BASE_URL).trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(baseUrl)) throw new GlmOfficialError('NOT_CONFIGURED', 'GLM 官方通道地址配置有误');
  const model = options.model ?? GLM_OFFICIAL_MODEL;
  const messages = buildAiScreeningMessages(query, profiles);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? GLM_OFFICIAL_TIMEOUT_MS;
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
        response_format: { type: 'json_object' },
        // GLM-4.7-Flash 默认开启深度思考；分类任务显式关闭，避免 reasoning 占满 max_tokens。
        thinking: { type: 'disabled' },
        temperature: 0.1,
        max_tokens: GLM_OFFICIAL_MAX_OUTPUT_TOKENS,
        stream: false,
      }),
      signal: controller?.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    if (aborted) throw new GlmOfficialError('TIMEOUT', 'GLM 官方通道响应超时，请稍后再试');
    throw new GlmOfficialError('NETWORK', '无法连接 GLM 官方通道，请稍后再试');
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new GlmOfficialError('AUTH', 'GLM 官方通道暂不可用，请切换 Worker AI 重试');
    }
    if (response.status === 402) throw new GlmOfficialError('BALANCE', 'GLM 官方通道额度不足，请稍后再试');
    if (response.status === 429) throw new GlmOfficialError('RATE', 'GLM 官方通道请求太频繁，请稍后再试');
    throw new GlmOfficialError('UNAVAILABLE', `GLM 官方通道暂时不可用（HTTP ${response.status}）`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new GlmOfficialError('FORMAT', 'GLM 官方通道返回了无法识别的数据');
  }
  const content = extractContent(data);
  if (content === undefined || content === null || content === '') {
    throw new GlmOfficialError('EMPTY', 'GLM 官方通道没有返回筛选结果');
  }
  try {
    return parseAiScreeningContent(content, profiles.map((p) => p.ref)).slice(0, MAX_AI_MATCHES);
  } catch (err) {
    throw new GlmOfficialError('FORMAT', err instanceof Error ? err.message : '模型返回无法解析');
  }
}
