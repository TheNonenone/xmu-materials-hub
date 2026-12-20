/**
 * 学院多值工具（Worker 与前端共用，纯函数）。
 *
 * 一份资料可以有 0～MAX_COLLEGES 个“可能学院”。历史数据只有单个 college，
 * 新数据同时保存 college（首个，兼容旧客户端）与 colleges（完整 JSON 数组）。
 */

export const MAX_COLLEGES = 24;
export const MAX_COLLEGE_CHARS = 60;

/** 清除控制字符、合并空白、限长；空值返回空字符串。 */
export function cleanCollegeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_COLLEGE_CHARS)
    .trim();
}

function rawList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    if (text.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // 损坏的 JSON 当作单个自定义名称处理，后面仍会按长度/控制字符清洗。
      }
    }
    return [raw];
  }
  return [];
}

/**
 * 清洗任意来源的学院列表：去控制字符、去空白重复、去重、最多 MAX_COLLEGES 个。
 * `fallback` 只在主值清洗后为空时使用（用于兼容只有 college 的旧响应/旧草稿）。
 */
export function normalizeCollegeList(raw: unknown, fallback?: unknown): string[] {
  let out: string[] = [];
  for (const item of rawList(raw)) {
    const name = cleanCollegeName(item);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= MAX_COLLEGES) break;
  }
  if (out.length === 0 && fallback !== undefined && fallback !== null) {
    const one = cleanCollegeName(fallback);
    if (one) out = [one];
  }
  return out;
}

/** 从 API 条目（colleges 数组或历史单值 college）得到完整可能学院列表。 */
export function collegesFromItem(item: { college?: string | null; colleges?: unknown }): string[] {
  return normalizeCollegeList(item.colleges, item.college);
}

/** 展示用：多个可能学院以顿号连接。 */
export function collegeDisplay(item: { college?: string | null; colleges?: unknown }, separator = '、'): string {
  return collegesFromItem(item).join(separator);
}
