import type { LinkForm } from '../../shared/link-form';
import { rankRelatedCandidates, MAX_RELATED_RESULTS } from '../../shared/search-assist';
import { materialTypeToDb, SUBMISSION_SELECT, type SubmissionListRow } from './map';
import { collegeMemberExistsSql } from './college-sql';

export interface RelatedSearchFilters {
  q: string;
  terms: string[];
  course?: string | null;
  term?: string | null;
  type?: string | null;
  tag?: string | null;
  college?: string | null;
  form?: LinkForm | null;
  limit?: number;
}

/**
 * 只从已发布、公开的元数据里找“受控别名/检索词字面命中”的候选，然后在 TS 里做确定性词法打分。
 * 不调用 AI、不是向量检索，也不读取原文。原词已命中的条目由 SQL NOT 子句排除，界面不会重复。
 */
export async function listRelatedPublished(
  db: D1Database,
  f: RelatedSearchFilters,
): Promise<{ items: SubmissionListRow[]; total: number }> {
  const original = f.q.trim();
  const terms = [...new Set(f.terms.map((t) => t.trim()).filter(Boolean))];
  if (!original || terms.length === 0) return { items: [], total: 0 };

  const where: string[] = ["s.status = 'published'"];
  const binds: unknown[] = [];

  // 与原词检索相同的安全范围：不得放宽用户已有的硬筛选条件。
  if (f.course) {
    where.push('s.course_code = ?');
    binds.push(f.course.toLowerCase());
  }
  if (f.term) {
    where.push('s.term = ?');
    binds.push(f.term);
  }
  if (f.type) {
    where.push('s.material_type = ?');
    binds.push(materialTypeToDb(f.type));
  }
  if (f.tag) {
    where.push('s.tags LIKE ?');
    binds.push(`%"${f.tag}"%`);
  }
  if (f.college) {
    where.push(collegeMemberExistsSql('instr(CAST(jc.value AS TEXT), ?) > 0'));
    binds.push(f.college.trim().slice(0, 60));
  }
  if (f.form) {
    where.push('s.link_form = ?');
    binds.push(f.form);
  }

  // 排除所有原词已有结果（不只是当前页），防止同一资料在两个分组重复。
  where.push(`NOT (
    s.course_code = ? OR s.title LIKE ? OR COALESCE(s.course_name, '') LIKE ? OR
    COALESCE(s.teacher, '') LIKE ? OR COALESCE(s.tags, '') LIKE ? OR
    COALESCE(s.colleges, s.college, '') LIKE ? OR COALESCE(s.description, '') LIKE ?
  )`);
  const exactLike = `%${original}%`;
  binds.push(original.toLowerCase(), exactLike, exactLike, exactLike, exactLike, exactLike, exactLike);

  const termClauses: string[] = [];
  for (const term of terms) {
    // LIKE 通配符全部转义：用户/模型给的普通词只能作普通子串匹配。
    const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    termClauses.push(`(
      COALESCE(s.title, '') LIKE ? ESCAPE '\\' OR COALESCE(s.course_name, '') LIKE ? ESCAPE '\\' OR
      COALESCE(s.course_code, '') LIKE ? ESCAPE '\\' OR COALESCE(s.teacher, '') LIKE ? ESCAPE '\\' OR
      COALESCE(s.tags, '') LIKE ? ESCAPE '\\' OR COALESCE(s.colleges, s.college, '') LIKE ? ESCAPE '\\' OR
      COALESCE(s.department, '') LIKE ? ESCAPE '\\' OR COALESCE(s.description, '') LIKE ? ESCAPE '\\'
    )`);
    binds.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  where.push(`(${termClauses.join(' OR ')})`);

  const capped = Math.min(300, Math.max(40, f.limit ?? 200));
  const rows = await db
    .prepare(`${SUBMISSION_SELECT} WHERE ${where.join(' AND ')} ORDER BY s.published_at DESC, s.id ASC LIMIT ?`)
    .bind(...binds, capped)
    .all<SubmissionListRow>();

  const ranked = rankRelatedCandidates(rows.results ?? [], terms);
  const max = Math.min(MAX_RELATED_RESULTS, Math.max(1, f.limit ?? MAX_RELATED_RESULTS));
  return { items: ranked.slice(0, max).map((x) => x.row), total: ranked.length };
}
