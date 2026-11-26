import { describe, expect, it } from 'vitest';
import { gradeQuiz, isValidAnswerSet } from '../src/quiz';

const questions = [
  { id: 'q1', correct_index: 0 },
  { id: 'q2', correct_index: 2 },
  { id: 'q3', correct_index: 1 },
];

describe('答题判卷', () => {
  it('全部答对才通过', () => {
    expect(gradeQuiz(questions, [0, 2, 1])).toEqual({ score: 3, total: 3, passed: true });
  });

  it('错一题就不通过', () => {
    expect(gradeQuiz(questions, [0, 2, 0])).toEqual({ score: 2, total: 3, passed: false });
  });

  it('空题库不判通过', () => {
    expect(gradeQuiz([], [])).toEqual({ score: 0, total: 0, passed: false });
  });

  it('答案数量与题目数量必须一致', () => {
    expect(isValidAnswerSet([0, 1, 2], 3)).toBe(true);
    expect(isValidAnswerSet([0, 1], 3)).toBe(false);
    expect(isValidAnswerSet([0, 1, 2, 3], 3)).toBe(false);
    expect(isValidAnswerSet('nope', 3)).toBe(false);
    expect(isValidAnswerSet([0, 1.5, 2], 3)).toBe(false);
    expect(isValidAnswerSet([0, -1, 2], 3)).toBe(false);
  });
});
