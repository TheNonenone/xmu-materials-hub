/**
 * 上传助手 → 上传页的 AI 草稿白名单校验。
 * 只接受结构化字段/状态，不含原文、提示词或密钥；未知内容一律丢弃。
 */

import { MATERIAL_TYPES, type MaterialType } from './types';

export type AssistFieldKey = 'title' | 'material_type' | 'course_name' | 'college' | 'description';
export type AssistStatus = 'suggested' | 'uncertain' | 'draft' | 'unavailable';

export interface AssistField {
  status: AssistStatus;
  value?: string | null;
  candidates?: string[];
  reason?: string;
}

export interface AssistDraft {
  fields: Partial<Record<AssistFieldKey, AssistField>>;
  /** AI 从文件名/片段提炼的标签；用户改动标签后即去掉此建议标记。 */
  tags?: string[];
  unresolved: AssistFieldKey[];
  provider?: string;
  model?: string;
}

/** 与 web/src/lib/colleges.ts 相同的受控学院；AI 不得以“其他”作为确定建议。 */
export const AI_COLLEGE_VALUES = [
  '数学科学学院',
  '物理科学与技术学院',
  '化学化工学院',
  '信息学院',
  '经济学院',
  '管理学院',
  '法学院',
  '外文学院',
  '新闻传播学院',
  '生命科学学院',
  '海洋与地球学院',
  '环境与生态学院',
  '建筑与土木工程学院',
  '电子科学与技术学院',
  '航空航天学院',
  '材料学院',
  '人文学院',
  '公共事务学院',
  '艺术学院',
  '医学院',
  '体育教学部',
] as const;

export const ASSIST_FIELD_KEYS: readonly AssistFieldKey[] = ['material_type', 'course_name', 'college', 'description'];
/** 以下限制与 software/uploader/ai_assist.py 的常量/提示词保持一致。 */
export const MAX_AI_COLLEGE_CANDIDATES = 4;
export const MAX_AI_TITLE_CHARS = 50;
export const MAX_AI_COURSE_CHARS = 20;
export const MAX_AI_DESCRIPTION_CHARS = 250;
export const MAX_AI_TAGS = 6;
export const MAX_AI_TAG_CHARS = 12;

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** 单行字段：换行/制表等折叠为空格，去掉控制字符。 */
function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?|\n|\t/g, ' ')
    .replace(CONTROL_RE, '')
    .replace(/[ \u3000]+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** AI 简介保留有意换行，统一换行符、去控制字符、压缩行内空白和多余空行。 */
function cleanDescription(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_RE, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\u3000]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim();
}

function cleanReason(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{1,48}$/.test(value) ? value : undefined;
}

function fieldValue(key: AssistFieldKey, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (key === 'material_type') {
    return MATERIAL_TYPES.some((t) => t.value === raw) ? raw : null;
  }
  if (key === 'title') {
    const cleaned = cleanText(raw, MAX_AI_TITLE_CHARS + 200);
    if (cleaned.length < 1 || cleaned.length > MAX_AI_TITLE_CHARS || /[<>{}]/.test(cleaned)) return null;
    return cleaned;
  }
  if (key === 'college') {
    return (AI_COLLEGE_VALUES as readonly string[]).includes(raw) ? raw : null;
  }
  if (key === 'course_name') {
    const cleaned = cleanText(raw, MAX_AI_COURSE_CHARS + 200);
    if (cleaned.length < 2 || cleaned.length > MAX_AI_COURSE_CHARS || /[<>{}]/.test(cleaned)) return null;
    return cleaned;
  }
  return cleanDescription(raw, MAX_AI_DESCRIPTION_CHARS) || null;
}

/** 校验从预填/本机草稿读出的 AI 字段；返回 undefined 表示这份没有可用的 AI 草稿。 */
export function sanitizeAssistDraft(raw: unknown): AssistDraft | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rawFields = (raw as { fields?: unknown }).fields;
  if (!rawFields || typeof rawFields !== 'object' || Array.isArray(rawFields)) return undefined;
  const source = rawFields as Record<string, unknown>;
  const fields: Partial<Record<AssistFieldKey, AssistField>> = {};

  // 标题建议可选：旧预填没有该字段完全合法；非法/过短标题直接忽略，不影响其它 AI 草稿。
  const rawTitle = source.title;
  if (rawTitle && typeof rawTitle === 'object' && !Array.isArray(rawTitle)) {
    const obj = rawTitle as Record<string, unknown>;
    if (obj.status === 'suggested') {
      const title = fieldValue('title', obj.value);
      if (title !== null) fields.title = { status: 'suggested', value: title };
    }
  }

  for (const key of ['material_type', 'course_name', 'college'] as const) {
    const item = source[key];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const value = fieldValue(key, obj.value);
    if (obj.status === 'suggested' && value !== null) {
      fields[key] = { status: 'suggested', value };
      continue;
    }
    if (obj.status === 'uncertain' || obj.status === 'unavailable') {
      const candidates: string[] = [];
      if (Array.isArray(obj.candidates)) {
        const candidateLimit = key === 'college' ? MAX_AI_COLLEGE_CANDIDATES : 3;
        for (const c of obj.candidates) {
          const v = fieldValue(key, c);
          if (v !== null && !candidates.includes(v)) candidates.push(v);
          if (candidates.length >= candidateLimit) break;
        }
      }
      const field: AssistField = { status: obj.status === 'unavailable' ? 'unavailable' : 'uncertain' };
      if (candidates.length > 0) field.candidates = candidates;
      const reason = cleanReason(obj.reason);
      if (reason) field.reason = reason;
      fields[key] = field;
    }
  }
  const description = source.description;
  if (description && typeof description === 'object' && !Array.isArray(description)) {
    const text = fieldValue('description', (description as Record<string, unknown>).value);
    if (text) fields.description = { status: 'draft', value: text };
  }
  const rawTags = source.tags;
  const sourceTags = rawTags && typeof rawTags === 'object' && !Array.isArray(rawTags)
    ? (rawTags as Record<string, unknown>)
    : null;
  const tags: string[] = [];
  if (sourceTags && (sourceTags.status === 'suggested' || sourceTags.status === 'draft') && Array.isArray(sourceTags.value)) {
    for (const item of sourceTags.value) {
      if (typeof item !== 'string') continue;
      if (/[<>{}`"']/.test(item)) continue;
      const cleaned = cleanText(item, MAX_AI_TAG_CHARS + 20).replace(/^[#＃]+/, '').trim();
      const length = [...cleaned].length;
      if (length < 2 || length > MAX_AI_TAG_CHARS) continue;
      if (['资料', '学习', '学习资料', '文件', '其他'].includes(cleaned)) continue;
      if (tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) continue;
      tags.push(cleaned);
      if (tags.length >= MAX_AI_TAGS) break;
    }
  }
  if (Object.keys(fields).length === 0 && tags.length === 0) return undefined;
  const unresolved = (['material_type', 'course_name', 'college', 'description'] as const).filter((k) => {
    const s = fields[k]?.status;
    return Boolean(s && s !== 'suggested' && s !== 'draft');
  });
  const draft: AssistDraft = { fields, unresolved };
  if (tags.length > 0) draft.tags = tags;
  const provider = cleanText((raw as { provider?: unknown }).provider, 32);
  const model = cleanText((raw as { model?: unknown }).model, 100);
  if (provider) draft.provider = provider;
  if (model) draft.model = model;
  return draft;
}

export function materialTypeLabel(value: string): string {
  return MATERIAL_TYPES.find((t) => t.value === value)?.label ?? value;
}

export type MaterialTypeValue = MaterialType;
