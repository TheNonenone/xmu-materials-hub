import { describe, expect, it } from 'vitest';
import { removeOptionAt } from '../web/src/lib/quiz-form';

describe('题库选项编辑', () => {
  it('删除正确答案之前的选项时，正确答案下标前移', () => {
    const r = removeOptionAt(['A', 'B', 'C', 'D'], 2, 0);
    expect(r.options).toEqual(['B', 'C', 'D']);
    expect(r.correctIndex).toBe(1);
  });

  it('删除正确答案之后的选项时，正确答案不变', () => {
    const r = removeOptionAt(['A', 'B', 'C', 'D'], 1, 3);
    expect(r.options).toEqual(['A', 'B', 'C']);
    expect(r.correctIndex).toBe(1);
  });

  it('删除正确答案本身时，落到前一个选项', () => {
    const r = removeOptionAt(['A', 'B', 'C', 'D'], 2, 2);
    expect(r.options).toEqual(['A', 'B', 'D']);
    expect(r.correctIndex).toBe(1);
  });

  it('只剩两个选项时不再删除', () => {
    const r = removeOptionAt(['A', 'B'], 1, 0);
    expect(r.options).toEqual(['A', 'B']);
    expect(r.correctIndex).toBe(1);
  });
});
