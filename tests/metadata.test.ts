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

  it('INV-5：来源类型必填，没有 unknown 选项', () => {
    expect(() => parseSubmissionMeta({ ...base, source_type: undefined })).toThrow(/来源类型/);
    expect(() => parseSubmissionMeta({ ...base, source_type: 'unknown' })).toThrow(/来源类型/);
  });

  it('类型只有笔记 / 试卷 / 课件 三类，code / other 一律拒绝', () => {
    expect(() => parseSubmissionMeta({ ...base, material_type: 'code' })).toThrow(/笔记/);
    expect(() => parseSubmissionMeta({ ...base, material_type: 'other' })).toThrow(/笔记/);
    expect(() => parseSubmissionMeta({ ...base, material_type: 'textbook_notes' })).toThrow(/笔记/);
    for (const t of ['lecture_notes', 'exam_notes', 'teacher_slides']) {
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

  it('未填写学院时默认为「其他」', () => {
    expect(parseSubmissionMeta(base).college).toBe('其他');
    expect(parseSubmissionMeta({ ...base, college: '信息学院' }).college).toBe('信息学院');
  });

  it('提交承诺支持 1 条（新）与 3 条（旧），且必须全部勾选', () => {
    expect(parseCommitments([true])).toEqual([true]);
    expect(parseCommitments([true, true, true])).toEqual([true, true, true]);
    expect(() => parseCommitments([true, true, false])).toThrow(/承诺/);
    expect(() => parseCommitments([true, true])).toThrow(/承诺/);
    expect(() => parseCommitments([])).toThrow(/承诺/);
  });
});
