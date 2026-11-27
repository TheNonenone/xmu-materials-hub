import type { MaterialType, SourceType } from '../../shared/types';
import { MATERIAL_TYPE_VALUES, SOURCE_TYPE_VALUES, SOURCE_TYPES } from '../../shared/types';
import { normalizeCourseCode, normalizeTerm } from '../../shared/naming';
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
  college: string | null;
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

/**
 * DESIGN §13.1：来源类型必填、无 unknown 选项；需要凭证的来源必须给链接。
 * 这里把所有"说不清来源"的情况直接挡在门外。
 */
export function parseSubmissionMeta(body: Record<string, unknown>): SubmissionMeta {
  const title = str(body.title, 'title', { min: 2, max: 120 });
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
    fail(400, 'BAD_REQUEST', '资料类型必须是四类笔记之一');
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
  if (material_type === 'textbook_notes') {
    if (!quoted_sources?.book) fail(400, 'BAD_REQUEST', '教材笔记必须填写书名、版次、章节');
  }
  if (material_type === 'exam_notes') {
    if (!quoted_sources?.exam_session) fail(400, 'BAD_REQUEST', '试卷笔记必须标注考试场次');
    if (quoted_sources.official_public !== true) {
      fail(400, 'BAD_REQUEST', '试卷笔记只收已由学校公开的真题，未公开的试卷一律不收');
    }
  }
  if (material_type === 'teacher_slides' && !teacher) {
    fail(400, 'BAD_REQUEST', '教师课件必须填写授课教师');
  }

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
    college: optionalStr(body.college, 'college', 60),
    department: optionalStr(body.department, 'department', 60),
  };
}

export function parseCommitments(v: unknown): boolean[] {
  if (!Array.isArray(v) || v.length !== 4) {
    fail(400, 'BAD_REQUEST', '请逐条确认提交承诺（共 4 条）');
  }
  const out = v.map((x) => x === true);
  if (!out.every(Boolean)) {
    fail(400, 'BAD_REQUEST', '四条承诺必须全部勾选');
  }
  return out;
}
