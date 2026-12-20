import { describe, expect, it } from 'vitest';
import { parseCommitments, parseSubmissionMeta } from '../src/api/metadata';

const base = {
  title: '高数期末复习提纲',
  course_code: 'MATH101',
  course_name: '高等数学 A',
  term: '2024f',
  material_type: 'lecture_notes',
  source_type: 'self_authored',
  commitments: [true, true, true, true],
};

describe('提交元数据校验', () => {
  it('接受最小可用输入并归一化', () => {
    const meta = parseSubmissionMeta(base);
    expect(meta.course_code).toBe('math101');
    expect(meta.term).toBe('2024f');
    expect(meta.material_type).toBe('lecture_notes');
    expect(meta.source_type).toBe('self_authored');
  });

  it('标题允许与 AI 建议一致的 1 字标题，空白仍拒绝', () => {
    expect(parseSubmissionMeta({ ...base, title: '题' }).title).toBe('题');
    expect(() => parseSubmissionMeta({ ...base, title: '   ' })).toThrow(/title/);
  });

  it('INV-5：来源类型必填，没有 unknown 选项', () => {
    expect(() => parseSubmissionMeta({ ...base, source_type: undefined })).toThrow(/来源类型/);
    expect(() => parseSubmissionMeta({ ...base, source_type: 'unknown' })).toThrow(/来源类型/);
  });

  it('类型只接受六类，code / 旧内部值一律拒绝', () => {
    expect(() => parseSubmissionMeta({ ...base, material_type: 'code' })).toThrow(/类型/);
    expect(() => parseSubmissionMeta({ ...base, material_type: 'textbook_notes' })).toThrow(/类型/);
    for (const t of ['lecture_notes', 'exam_notes', 'teacher_slides', 'collection', 'textbook', 'other']) {
      expect(parseSubmissionMeta({ ...base, material_type: t }).material_type).toBe(t);
    }
  });

  it('试卷与课件不再要求额外引用字段', () => {
    expect(parseSubmissionMeta({ ...base, material_type: 'exam_notes' }).material_type).toBe('exam_notes');
    expect(parseSubmissionMeta({ ...base, material_type: 'teacher_slides' }).material_type).toBe('teacher_slides');
  });

  it('需要凭证的来源不给链接就拒绝', () => {
    expect(() =>
      parseSubmissionMeta({ ...base, source_type: 'public_license' }),
    ).toThrow(/凭证/);
    expect(() =>
      parseSubmissionMeta({ ...base, source_type: 'public_license', evidence_url: 'javascript:alert(1)' }),
    ).toThrow(/http/);
    const meta = parseSubmissionMeta({
      ...base,
      source_type: 'public_license',
      evidence_url: 'https://creativecommons.org/licenses/by/4.0/',
    });
    expect(meta.evidence_url).toContain('creativecommons');
  });

  it('学期格式收紧', () => {
    expect(() => parseSubmissionMeta({ ...base, term: '24f' })).toThrow(/学期/);
    expect(parseSubmissionMeta({ ...base, term: '2024秋' }).term).toBe('2024f');
  });

  it('标签最多 8 个、自动去重去井号', () => {
    const meta = parseSubmissionMeta({
      ...base,
      tags: ['#期末', '期末', '复习', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
    });
    expect(meta.tags.length).toBe(8);
    expect(meta.tags[0]).toBe('期末');
  });

  it('未填写学院时默认为「其他」；旧单值输入兼容', () => {
    const fallback = parseSubmissionMeta(base);
    expect(fallback.college).toBe('其他');
    expect(fallback.colleges).toEqual(['其他']);
    const legacy = parseSubmissionMeta({ ...base, college: '信息学院' });
    expect(legacy.college).toBe('信息学院');
    expect(legacy.colleges).toEqual(['信息学院']);
  });

  it('学院可多选：保留全部可能学院、去重、首个兼容旧字段', () => {
    const meta = parseSubmissionMeta({
      ...base,
      colleges: ['信息学院', '数学科学学院', '信息学院', ' 电子科学与技术学院 ', '', '物理科学与技术学院'],
      college: '法学院',
    });
    // 新字段优先于旧单值；顺序按用户选择保留，首个写入 college。
    expect(meta.colleges).toEqual(['信息学院', '数学科学学院', '电子科学与技术学院', '物理科学与技术学院']);
    expect(meta.college).toBe('信息学院');
    expect(parseSubmissionMeta({ ...base, colleges: [] }).colleges).toEqual(['其他']);
    expect(parseSubmissionMeta({ ...base, colleges: ['  ', null] }).colleges).toEqual(['其他']);
    expect(() => parseSubmissionMeta({ ...base, colleges: ['信息学院', 3] })).toThrow(/colleges/);
    expect(() => parseSubmissionMeta({ ...base, colleges: '信息学院' })).toThrow(/colleges/);
    expect(() => parseSubmissionMeta({ ...base, colleges: ['x'.repeat(61)] })).toThrow(/colleges/);
  });

  it('提交承诺支持 1 条（新）与 3 条（旧），且必须全部勾选', () => {
    expect(parseCommitments([true])).toEqual([true]);
    expect(parseCommitments([true, true, true])).toEqual([true, true, true]);
    expect(() => parseCommitments([true, true, false])).toThrow(/承诺/);
    expect(() => parseCommitments([true, true])).toThrow(/承诺/);
    expect(() => parseCommitments([])).toThrow(/承诺/);
  });
});
