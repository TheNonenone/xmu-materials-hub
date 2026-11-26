/** 答题评分：纯函数，便于单元测试。规则是"全部答对才转正"。 */

export interface GradeableQuestion {
  id: string;
  correct_index: number;
}

export interface GradeResult {
  score: number;
  total: number;
  passed: boolean;
}

export function gradeQuiz(questions: GradeableQuestion[], answers: number[]): GradeResult {
  const total = questions.length;
  if (total === 0) return { score: 0, total: 0, passed: false };
  let score = 0;
  for (let i = 0; i < total; i += 1) {
    if (answers[i] === questions[i]?.correct_index) score += 1;
  }
  return { score, total, passed: score === total };
}

export function isValidAnswerSet(answers: unknown, total: number): answers is number[] {
  if (!Array.isArray(answers) || answers.length !== total) return false;
  return answers.every((a) => Number.isInteger(a) && a >= 0);
}

export const QUIZ_ATTEMPT_LIMIT_PER_HOUR = 5;
