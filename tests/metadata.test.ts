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

  it('INV-11：只允许四类，code / other 一律拒绝', () => {
    expect(() => parseSubmissionMeta({ ...base, material_type: 'code' })).toThrow(/四类/);
    expect(() => parseSubmissionMeta({ ...base, material_type: 'other' })).toThrow(/四类/);
    for (const t of ['lecture_notes', 'textbook_notes', 'exam_notes']) {
      const meta = parseSubmissionMeta({
        ...base,
        material_type: t,
        quoted_sources:
          t === 'textbook_notes'
            ? { book: '某教材', edition: '第 2 版', chapter: '第 1 章' }
            : { exam_session: '2024 秋期末', official_public: true },
      });
      expect(meta.material_type).toBe(t);
    }
  });

  it('教材笔记必须给书名', () => {
    expect(() => parseSubmissionMeta({ ...base, material_type: 'textbook_notes' })).toThrow(/书名/);
  });

  it('试卷笔记只收学校已公开的真题', () => {
    expect(() =>
      parseSubmissionMeta({
        ...base,
        material_type: 'exam_notes',
        quoted_sources: { exam_session: '2024 秋期末' },
      }),
    ).toThrow(/公开/);
    expect(() =>
      parseSubmissionMeta({
        ...base,
        material_type: 'exam_notes',
        quoted_sources: { exam_session: '2024 秋期末', official_public: false },
      }),
    ).toThrow(/公开/);
  });

  it('教师课件必须填授课教师', () => {
    expect(() => parseSubmissionMeta({ ...base, material_type: 'teacher_slides' })).toThrow(/授课教师/);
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

  it('四条承诺必须全部勾选', () => {
    expect(() => parseCommitments([true, true, true, false])).toThrow(/承诺/);
    expect(() => parseCommitments([true, true, true])).toThrow(/承诺/);
    expect(parseCommitments([true, true, true, true])).toEqual([true, true, true, true]);
  });
});
