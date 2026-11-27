import { describe, expect, it } from 'vitest';
import {
  ASSET_RE,
  TAG_RE,
  buildNaming,
  buildPrefillLinks,
  formatBytes,
  normalizeCourseCode,
  normalizeTerm,
  parseReleaseUrl,
  slugify,
  courseLabel,
} from '../shared/naming';

describe('命名规范 (DESIGN §5)', () => {
  it('规范化课程代码为小写 ASCII', () => {
    expect(normalizeCourseCode('MATH101')).toBe('math101');
    expect(normalizeCourseCode('高数A')).toBe('course');
    expect(normalizeCourseCode('  stat-201 ')).toBe('stat-201');
  });

  it('学期支持 2024f / 2024秋 两种写法', () => {
    expect(normalizeTerm('2024f')).toBe('2024f');
    expect(normalizeTerm('2024秋')).toBe('2024f');
    expect(normalizeTerm('2024S')).toBe('2024s');
    expect(normalizeTerm('24f')).toBeNull();
    expect(normalizeTerm('2024x')).toBeNull();
  });

  it('没有课程时不显示「未分类」', () => {
    expect(courseLabel('general', null)).toBe('');
    expect(courseLabel('general', '未分类')).toBe('');
    expect(courseLabel('math101', '高等数学 A')).toBe('高等数学 A');
    expect(courseLabel('math101', null)).toBe('math101');
  });

  it('生成合规的 tag 与资产名', () => {
    const n = buildNaming({
      courseCode: 'MATH101',
      term: '2024秋',
      materialType: 'lecture_notes',
      title: '期末复习提纲',
      extension: 'PDF',
      seq: 2,
    });
    expect(n.tag).toBe('math101-2024f-notes-v2');
    expect(TAG_RE.test(n.tag)).toBe(true);
    expect(n.assetName).toBe('math101-2024f-notes-material.pdf');
    expect(ASSET_RE.test(n.assetName)).toBe(true);
    expect(n.extension).toBe('pdf');
    expect(n.notes.length).toBeGreaterThan(0);
  });

  it('资产名总长度不超过 200', () => {
    const n = buildNaming({
      courseCode: 'x'.repeat(30),
      term: '2024f',
      materialType: 'teacher_slides',
      title: 'y'.repeat(200),
      extension: 'pptx',
    });
    expect(n.assetName.length).toBeLessThanOrEqual(200);
    expect(ASSET_RE.test(n.assetName)).toBe(true);
  });

  it('slugify 去掉中文与空格', () => {
    expect(slugify('高数 期末 Final Review')).toBe('final-review');
    expect(slugify('  ---  ')).toBe('');
  });

  it('解析 Release 链接', () => {
    expect(parseReleaseUrl('https://github.com/alice/xmu-materials/releases/tag/math101-2024f-notes-v1')).toEqual({
      owner: 'alice',
      repo: 'xmu-materials',
      tag: 'math101-2024f-notes-v1',
    });
    expect(parseReleaseUrl('github.com/alice/xmu-materials/releases/tag/t')).toEqual({
      owner: 'alice',
      repo: 'xmu-materials',
      tag: 't',
    });
    expect(parseReleaseUrl('https://github.com/alice/xmu-materials')).toBeNull();
    expect(parseReleaseUrl('https://example.com/a/b/releases/tag/x')).toBeNull();
  });

  it('预填链接带 owner 才生成 release 链接', () => {
    const without = buildPrefillLinks({ owner: null, repoName: 'xmu-materials', tag: 't', title: 'x' });
    expect(without.releaseUrl).toBeNull();
    expect(without.newRepoUrl).toContain('github.com/new?name=xmu-materials');
    const withOwner = buildPrefillLinks({ owner: 'alice', repoName: 'xmu-materials', tag: 'math101-2024f-notes-v1', title: '标题' });
    expect(withOwner.releaseUrl).toContain('/alice/xmu-materials/releases/new?tag=math101-2024f-notes-v1');
  });

  it('格式化文件大小', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
