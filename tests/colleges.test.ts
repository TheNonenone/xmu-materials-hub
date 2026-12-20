import { describe, expect, it } from 'vitest';
import {
  MAX_COLLEGES,
  collegeDisplay,
  collegesFromItem,
  normalizeCollegeList,
} from '../shared/colleges';

describe('学院多值工具', () => {
  it('清洗控制字符、合并空白、去重并限长', () => {
    expect(normalizeCollegeList([' 信息学院 ', '信息学院', '数学\u0000科学学院', '', 3, null])).toEqual([
      '信息学院',
      '数学 科学学院',
    ]);
    expect(normalizeCollegeList(['x'.repeat(80)])[0]).toHaveLength(60);
  });

  it('只有主值为空时才回退到旧单值，最多保留上限数量', () => {
    expect(normalizeCollegeList([], '信息学院')).toEqual(['信息学院']);
    expect(normalizeCollegeList(['数学科学学院'], '信息学院')).toEqual(['数学科学学院']);
    expect(normalizeCollegeList(null, '其他')).toEqual(['其他']);
    const many = Array.from({ length: MAX_COLLEGES + 5 }, (_, i) => `学院${i}`);
    expect(normalizeCollegeList(many)).toHaveLength(MAX_COLLEGES);
  });

  it('同时读取新 JSON 数组、API 数组与历史单值', () => {
    expect(collegesFromItem({ college: '信息学院', colleges: '["信息学院","数学科学学院"]' })).toEqual([
      '信息学院',
      '数学科学学院',
    ]);
    expect(collegesFromItem({ college: '信息学院', colleges: ['数学科学学院'] })).toEqual(['数学科学学院']);
    expect(collegesFromItem({ college: '信息学院', colleges: null })).toEqual(['信息学院']);
    expect(collegesFromItem({ college: null, colleges: [] })).toEqual([]);
    expect(collegeDisplay({ college: '信息学院', colleges: ['信息学院', '数学科学学院'] })).toBe('信息学院、数学科学学院');
  });
});
