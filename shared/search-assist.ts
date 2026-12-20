/**
 * 检索的确定性纯规则：受控校园别名与字面相关度打分。
 *
 * 这里只放 Worker 与浏览器都能安全执行的确定性逻辑；不包含任何密钥、
 * 网络调用或模型提示词。AI 筛选提示词/解析在 shared/ai-screening.ts。
 */

export const MAX_EXPANDED_TERMS = 10;
export const MAX_TERM_LENGTH = 40;

export function normalizeSearchText(value: string): string {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .trim();
}

interface CuratedAliasGroup {
  readonly id: string;
  readonly forms: readonly string[];
}

/**
 * 经过人工挑选的校园常见简称，仅用于查词，不把模型生成的词自动写回。
 * 数组内任意一种写法出现时，才把同组其他写法作为扩展词。
 */
export const CURATED_ALIAS_GROUPS: readonly CuratedAliasGroup[] = [
  { id: 'advanced-math', forms: ['高数', '高等数学'] },
  { id: 'linear-algebra', forms: ['线代', '线性代数'] },
  { id: 'prob-stats', forms: ['概统', '概率统计', '概率论与数理统计'] },
  { id: 'college-physics', forms: ['大物', '大学物理'] },
  { id: 'college-english', forms: ['大英', '大学英语'] },
  { id: 'data-structures', forms: ['数构', '数据结构'] },
  { id: 'computer-networks', forms: ['计网', '计算机网络'] },
  { id: 'operating-systems', forms: ['操作系统', 'OS'] },
  { id: 'principles-marxism', forms: ['马原', '马克思主义基本原理'] },
  { id: 'mao-thought', forms: ['毛概', '毛泽东思想和中国特色社会主义理论体系概论'] },
  { id: 'morality-law', forms: ['思修', '道法', '思想道德与法治'] },
  { id: 'modern-history', forms: ['史纲', '近代史', '中国近现代史纲要'] },
] as const;

function containsAliasForm(haystack: string, form: string): boolean {
  const needle = normalizeSearchText(form);
  if (!needle) return false;
  // 纯 ASCII 短词（例如 OS）要求独立词边界，避免在英文单词内部误命中。
  if (/^[a-z0-9]+$/.test(needle)) {
    return new RegExp(`(^|[^a-z0-9])${needle}($|[^a-z0-9])`).test(haystack);
  }
  return haystack.includes(needle);
}

/** 根据受控别名表返回与查询相关的其他写法（不含原查询本身）。 */
export function curatedAliasTerms(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const out: string[] = [];
  const seen = new Set<string>([normalized]);
  for (const group of CURATED_ALIAS_GROUPS) {
    if (!group.forms.some((form) => containsAliasForm(normalized, form))) continue;
    for (const form of group.forms) {
      const term = normalizeSearchText(form);
      if (!term || seen.has(term)) continue;
      // 查询里已经写出的词不再重复当作扩展词；只补同组的其他写法。
      if (containsAliasForm(normalized, form)) continue;
      seen.add(term);
      out.push(term);
      if (out.length >= MAX_EXPANDED_TERMS) return out;
    }
  }
  return out;
}

export interface SearchRankCandidate {
  id: string;
  title: string;
  course_code: string | null;
  course_name: string | null;
  teacher: string | null;
  tags: string | string[] | null;
  college: string | null;
  department: string | null;
  description: string | null;
  published_at: number | null;
}

export interface RankedCandidate<T extends SearchRankCandidate> {
  row: T;
  score: number;
}

function includesText(haystack: string | null | undefined, needle: string): boolean {
  return Boolean(haystack && haystack.toLowerCase().includes(needle));
}

/**
 * 确定性词法相关度：只按命中字段和词频打分，不考虑词序或语义相似度。
 * 供多路召回中的字面/别名两路排序使用；向量相似度由独立模型计算。
 */
export function rankLexicalCandidates<T extends SearchRankCandidate>(rows: readonly T[], terms: readonly string[]): RankedCandidate<T>[] {
  const normalizedTerms = [...new Set(terms.map((t) => normalizeSearchText(t)).filter(Boolean))];
  if (normalizedTerms.length === 0) return [];
  const ranked: RankedCandidate<T>[] = [];
  for (const row of rows) {
    let score = 0;
    const title = normalizeSearchText(row.title ?? '');
    const courseName = normalizeSearchText(row.course_name ?? '');
    const courseCode = normalizeSearchText(row.course_code ?? '');
    const teacher = normalizeSearchText(row.teacher ?? '');
    const college = normalizeSearchText(row.college ?? '');
    const department = normalizeSearchText(row.department ?? '');
    const description = normalizeSearchText(row.description ?? '');
    const tagsRaw = Array.isArray(row.tags) ? row.tags.join(' ') : (() => {
      if (typeof row.tags !== 'string' || !row.tags) return '';
      try {
        const parsed: unknown = JSON.parse(row.tags);
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').join(' ') : row.tags;
      } catch {
        return row.tags;
      }
    })();
    const tags = normalizeSearchText(tagsRaw);
    for (const term of normalizedTerms) {
      if (title.includes(term)) score += 12;
      if (courseCode && courseCode === term) score += 15;
      else if (courseName && courseName.includes(term)) score += 9;
      else if (courseCode && term.length >= 2 && courseCode.includes(term)) score += 6;
      if (teacher.includes(term)) score += 6;
      if (tags.includes(term)) score += 4;
      if (college.includes(term) || department.includes(term)) score += 2;
      if (description.includes(term)) score += 2;
    }
    if (score > 0) ranked.push({ row, score });
  }
  ranked.sort((a, b) => b.score - a.score || (b.row.published_at ?? 0) - (a.row.published_at ?? 0) || a.row.id.localeCompare(b.row.id));
  return ranked;
}
