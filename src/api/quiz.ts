import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { consume } from '../lib/rate-limit';
import { isProbation, requireUser } from '../auth/guard';
import { setProbation } from '../db/users';
import { writeAudit } from '../db/audit';
import {
  countAttemptsForUser,
  lastAttemptForUser,
  listActiveQuestions,
  parseOptions,
  recordAttempt,
} from '../db/quiz';
import { gradeQuiz, isValidAnswerSet, QUIZ_ATTEMPT_LIMIT_PER_HOUR } from '../quiz';
import type { QuizQuestionPublic } from '../../shared/types';

/** 临时身份的答题页：只下发题干与选项，绝不下发正确答案 */
export async function getQuiz(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const questions = await listActiveQuestions(c.env.DB);
  const [attempts, last] = await Promise.all([
    countAttemptsForUser(c.env.DB, user.id),
    lastAttemptForUser(c.env.DB, user.id),
  ]);
  const publicQuestions: QuizQuestionPublic[] = questions.map((q) => ({
    id: q.id,
    question: q.question,
    options: parseOptions(q.options),
  }));
  return json({
    required: isProbation(user),
    can_submit: publicQuestions.length > 0,
    questions: publicQuestions,
    attempts,
    last_attempt: last
      ? { score: last.score, total: last.total, passed: last.passed === 1, created_at: last.created_at }
      : null,
  });
}

export async function submitQuiz(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  if (!isProbation(user)) {
    return json({ passed: true, score: 0, total: 0, probation: false, already: true });
  }

  const limit = await consume(c.env, `quiz:${user.id}`, QUIZ_ATTEMPT_LIMIT_PER_HOUR, 3600);
  if (!limit.allowed) fail(429, 'RATE_LIMITED', '答题次数太多了，休息一会儿再来');

  const body = await readJson<{ answers?: unknown }>(c.request);
  const questions = await listActiveQuestions(c.env.DB);
  if (questions.length === 0) fail(400, 'QUIZ_NOT_READY');
  if (!isValidAnswerSet(body.answers, questions.length)) {
    fail(400, 'BAD_REQUEST', `答案需要是 ${questions.length} 个选项序号`);
  }
  const answers = body.answers as number[];
  for (let i = 0; i < answers.length; i += 1) {
    const optionCount = parseOptions(questions[i]!.options).length;
    if ((answers[i] as number) >= optionCount) fail(400, 'BAD_REQUEST', '选项序号超出范围');
  }

  const result = gradeQuiz(questions, answers);
  const now = nowSec();
  await recordAttempt(c.env.DB, {
    id: crypto.randomUUID(),
    userId: user.id,
    answers,
    score: result.score,
    total: result.total,
    passed: result.passed,
    now,
  });

  if (result.passed) {
    await setProbation(c.env.DB, user.id, false);
    await writeAudit(c.env.DB, {
      actorId: user.id,
      action: 'quiz_passed',
      targetType: 'user',
      targetId: user.id,
      payload: { score: result.score, total: result.total },
      now,
    });
  }

  // 只回分数，不回每题对错：避免靠反复试错把答案试出来
  return json({
    passed: result.passed,
    score: result.score,
    total: result.total,
    probation: !result.passed,
  });
}
