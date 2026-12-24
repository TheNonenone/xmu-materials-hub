/**
 * AI 智筛共享缓存的纯逻辑：与前端共用同一套查询/筛选规范化，避免键不一致。
 * 键只描述“要找什么”（规范化关键词 + 硬筛选），不包含用户、通道或 Key。
 */
import { normalizeAiSearchQuery } from './ai-screening';
import { LINK_FORM_VALUES } from './link-form';
import { MATERIAL_TYPE_VALUES } from './types';

// v2：AI 结果改为按相关度分数排序；旧 v1 缓存顺序可能不准确，自动失效。
export const AI_SCREEN_CACHE_VERSION = 2;

export interface AiScreenScope {
  /** 已规范化（NFKC、去控制字符、合并空白、最多 300 字）的检索目标。 */
  q: string;
  /** 仅保留受控值，空串表示不过滤。 */
  type: string;
  form: string;
  course: string;
  term: string;
  tag: string;
  college: string;
}

export type AiScreenScopeInput = Partial<Record<keyof AiScreenScope, unknown>>;

function boundedText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** 与 AI 候选读取使用同一组硬筛选；未知/超范围值按未筛选处理，不会串到另一个缓存键。 */
export function parseAiScreenScope(input: AiScreenScopeInput): AiScreenScope {
  const rawType = boundedText(input.type, 32);
  const rawForm = boundedText(input.form, 32);
  return {
    q: normalizeAiSearchQuery(input.q),
    type: (MATERIAL_TYPE_VALUES as readonly string[]).includes(rawType) ? rawType : '',
    form: (LINK_FORM_VALUES as readonly string[]).includes(rawForm) ? rawForm : '',
    course: boundedText(input.course, 64),
    term: boundedText(input.term, 16),
    tag: boundedText(input.tag, 24),
    college: boundedText(input.college, 60),
  };
}

/**
 * 同一目标只对应一个缓存键（大小写、全半角、多余空白归一）；筛选条件不同则互不复用。
 * 排序、页码、用户身份、AI 通道与 Key 都不参与，因此 A 产出的结果 B 可以命中。
 */
export function aiScreenCacheKey(scope: AiScreenScope): string {
  return JSON.stringify([
    'ai-screen',
    AI_SCREEN_CACHE_VERSION,
    scope.q.toLowerCase(),
    scope.type,
    scope.form,
    scope.course,
    scope.term,
    scope.tag,
    scope.college,
  ]);
}
