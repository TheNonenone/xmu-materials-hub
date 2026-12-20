import type { MaterialType, SourceType } from '../../shared/types';
import { MATERIAL_TYPE_VALUES, SOURCE_TYPE_VALUES, SOURCE_TYPES, DEFAULT_COLLEGE } from '../../shared/types';
import { normalizeCourseCode, normalizeTerm } from '../../shared/naming';
import { MAX_COLLEGES } from '../../shared/colleges';
import { fail, optionalStr, str } from '../lib/http';

export interface SubmissionMeta {
  title: string;
  description: string | null;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  term: string;
  material_type: MaterialType;
  quoted_sources: Record<string, unknown> | null;
  tags: string[];
  source_type: SourceType;
  evidence_url: string | null;
  /** 首个可能学院（兼容旧客户端/旧检索）。 */
  college: string | null;
  /** 全部可能学院；创建时至少一个（未填默认「其他」）。 */
  colleges: string[];
  department: string | null;
}

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseTags(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) fail(400, 'BAD_REQUEST', 'tags 需为数组');
  const out: string[] = [];
  for (const raw of v) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().replace(/^#/, '').slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 8) break;
  }
  return out;
}

function parseQuotedSources(v: unknown): Record<string, unknown> | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) fail(400, 'BAD_REQUEST', 'quoted_sources 需为对象');
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string') {
      const s = val.trim().slice(0, 200);
      if (s) out[k] = s;
    } else if (typeof val === 'boolean') {
      out[k] = val;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** 解析 colleges 数组（或旧版单值 college）；非法类型直接 400，空值返回 []。 */
export function parseCollegesFromBody(body: Record<string, unknown>, fallback: string[] | null = null): string[] {
  let picked: string[] | null = null;
  if (body.colleges !== undefined) {
    if (body.colleges === null) {
      picked = [];
    } else if (!Array.isArray(body.colleges)) {
      fail(400, 'BAD_REQUEST', 'colleges 需为学院名称数组');
    } else {
      picked = [];
      for (const raw of body.colleges) {
        const name = optionalStr(raw, 'colleges', 60);
        if (name && !picked.includes(name)) picked.push(name);
        if (picked.length >= MAX_COLLEGES) break;
      }
    }
  } else if (body.college !== undefined) {
    const one = optionalStr(body.college, 'college', 60);
    picked = one ? [one] : [];
  }
  return picked ?? (fallback ? [...fallback] : []);
}

/**
 * DESIGN §13.1：来源类型必填、无 unknown 选项；需要凭证的来源必须给链接。
 * 这里把所有"说不清来源"的情况直接挡在门外。
 */
export function parseSubmissionMeta(body: Record<string, unknown>): SubmissionMeta {
  const title = str(body.title, 'title', { min: 1, max: 120 });
  const description = optionalStr(body.description, 'description', 2000);
  const rawCourseCode = str(body.course_code, 'course_code', { min: 1, max: 64 });
  const course_code = normalizeCourseCode(rawCourseCode);
  const course_name = optionalStr(body.course_name, 'course_name', 80);
  const teacher = optionalStr(body.teacher, 'teacher', 60);

  const rawTerm = str(body.term, 'term', { min: 2, max: 10 });
  const term = normalizeTerm(rawTerm);
  if (!term) fail(400, 'BAD_REQUEST', '学期需形如 2024f（秋）/ 2024s（春）/ 2024u（夏）');

  const materialType = String(body.material_type ?? '');
  if (!(MATERIAL_TYPE_VALUES as readonly string[]).includes(materialType)) {
    fail(400, 'BAD_REQUEST', '请选择类型：笔记 / 试卷 / 课件');
  }
  const material_type = materialType as MaterialType;

  const sourceType = String(body.source_type ?? '');
  if (!(SOURCE_TYPE_VALUES as readonly string[]).includes(sourceType)) {
    fail(400, 'BAD_REQUEST', '必须显式选择来源类型');
  }
  const source_type = sourceType as SourceType;
  const sourceMeta = SOURCE_TYPES.find((s) => s.value === source_type);
  const evidence_url = optionalStr(body.evidence_url, 'evidence_url', 500);
  if (sourceMeta?.needsEvidence) {
    if (!evidence_url) fail(400, 'BAD_REQUEST', `来源「${sourceMeta.label}」必须提供凭证链接`);
    if (!isHttpUrl(evidence_url)) fail(400, 'BAD_REQUEST', '凭证链接需为 http(s) 地址');
  }

  const quoted_sources = parseQuotedSources(body.quoted_sources);
  // 未填学院时沿用「其他」；明确给出多个可能学院时全部保留，college 只存第一个用于兼容。
  const parsedColleges = parseCollegesFromBody(body);
  const colleges = parsedColleges.length > 0 ? parsedColleges : [DEFAULT_COLLEGE];

  return {
    title,
    description,
    course_code,
    course_name,
    teacher,
    term,
    material_type,
    quoted_sources,
    tags: parseTags(body.tags),
    source_type,
    evidence_url,
    college: colleges[0] ?? DEFAULT_COLLEGE,
    colleges,
    department: optionalStr(body.department, 'department', 60),
  };
}

/**
 * 提交承诺：新前端合并为 1 条；旧版本/自动化脚本仍可能发 3 条，两种都接受。
 * 承诺必须逐条为 true，布尔值会原样写入审计日志。
 */
export function parseCommitments(v: unknown): boolean[] {
  if (!Array.isArray(v) || (v.length !== 1 && v.length !== 3)) {
    fail(400, 'BAD_REQUEST', '请确认提交承诺');
  }
  const out = v.map((x) => x === true);
  if (!out.every(Boolean)) {
    fail(400, 'BAD_REQUEST', '提交承诺必须全部勾选');
  }
  return out;
}
