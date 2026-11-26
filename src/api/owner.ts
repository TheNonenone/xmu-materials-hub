import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner } from '../auth/guard';
import {
  createQuestion,
  deleteQuestion,
  findQuestion,
  listAllQuestions,
  listRecentAttempts,
  parseOptions,
  updateQuestion,
  type QuestionInput,
} from '../db/quiz';
import { findSubmissionById, setSubmissionStatus } from '../db/submissions';
import { findUserById, setProbation } from '../db/users';
import { writeAudit } from '../db/audit';

/* ------------------------------ 题库管理 ------------------------------ */

function questionPublic(q: {
  id: string;
  question: string;
  options: string;
  correct_index: number;
  explanation: string | null;
  position: number;
  active: number;
  created_at: number;
  updated_at: number;
}) {
  return {
    id: q.id,
    question: q.question,
    options: parseOptions(q.options),
    correct_index: q.correct_index,
    explanation: q.explanation,
    position: q.position,
    active: q.active === 1,
    created_at: q.created_at,
    updated_at: q.updated_at,
  };
}

function parseQuestionInput(body: Record<string, unknown>): QuestionInput {
  const question = str(body.question, 'question', { min: 4, max: 300 });
  const rawOptions = body.options;
  if (!Array.isArray(rawOptions)) fail(400, 'BAD_REQUEST', 'options 需为数组');
  const options: string[] = [];
  for (const o of rawOptions) {
    if (typeof o !== 'string') fail(400, 'BAD_REQUEST', '每个选项都要是文字');
    const t = o.trim();
    if (t.length < 1 || t.length > 120) fail(400, 'BAD_REQUEST', '选项长度需在 1–120 之间');
    options.push(t);
  }
  if (options.length < 2 || options.length > 6) fail(400, 'BAD_REQUEST', '选项数量需在 2–6 之间');
  const correctIndex = body.correct_index;
  if (typeof correctIndex !== 'number' || !Number.isInteger(correctIndex)) {
    fail(400, 'BAD_REQUEST', 'correct_index 需为整数');
  }
  if (correctIndex < 0 || correctIndex >= options.length) {
    fail(400, 'BAD_REQUEST', 'correct_index 超出选项范围');
  }
  const position = typeof body.position === 'number' && Number.isInteger(body.position) ? body.position : 0;
  const explanation = optionalStr(body.explanation, 'explanation', 500);
  const active = body.active === undefined ? true : body.active === true;
  return { question, options, correctIndex, explanation, position, active };
}

export async function listQuestions(c: ApiContext): Promise<Response> {
  await requireOwner(c.env, c.request);
  const rows = await listAllQuestions(c.env.DB);
  return json({ items: rows.map(questionPublic) });
}

export async function addQuestion(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const input = parseQuestionInput(await readJson<Record<string, unknown>>(c.request));
  const now = nowSec();
  const id = crypto.randomUUID();
  await createQuestion(c.env.DB, { ...input, id, now });
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'quiz_question_created',
    targetType: 'quiz_question',
    targetId: id,
    payload: { question: input.question, options: input.options.length },
    now,
  });
  return json({ ok: true, id }, 201);
}

export async function editQuestion(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const id = c.params.id ?? '';
  const existing = await findQuestion(c.env.DB, id);
  if (!existing) fail(404, 'NOT_FOUND');
  const input = parseQuestionInput(await readJson<Record<string, unknown>>(c.request));
  const now = nowSec();
  await updateQuestion(c.env.DB, id, { ...input, now });
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'quiz_question_updated',
    targetType: 'quiz_question',
    targetId: id,
    payload: { question: input.question, correct_index: input.correctIndex, active: input.active },
    now,
  });
  return json({ ok: true });
}

export async function removeQuestion(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const id = c.params.id ?? '';
  const existing = await findQuestion(c.env.DB, id);
  if (!existing) fail(404, 'NOT_FOUND');
  const now = nowSec();
  await deleteQuestion(c.env.DB, id);
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'quiz_question_deleted',
    targetType: 'quiz_question',
    targetId: id,
    payload: { question: existing.question },
    now,
  });
  return json({ ok: true });
}

export async function attempts(c: ApiContext): Promise<Response> {
  await requireOwner(c.env, c.request);
  const limit = Math.min(200, Math.max(1, Number(c.url.searchParams.get('limit') ?? 100) || 100));
  const rows = await listRecentAttempts(c.env.DB, limit);
  return json({
    items: rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      edu_email: r.edu_email,
      github_login: r.github_login,
      answers: (() => {
        try {
          const v = JSON.parse(r.answers);
          return Array.isArray(v) ? v : [];
        } catch {
          return [];
        }
      })(),
      score: r.score,
      total: r.total,
      passed: r.passed === 1,
      created_at: r.created_at,
    })),
  });
}

/* ------------------------------ 一票否决权 ------------------------------ */
/**
 * 所有者手动放行 / 收回某个用户的临时身份。
 * 用于答题卡住、或者明确知道对方身份的场景；同样写审计。
 */
export async function setUserProbation(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const target = await findUserById(c.env.DB, c.params.id ?? '');
  if (!target) fail(404, 'NOT_FOUND');
  const body = await readJson<{ probation?: unknown }>(c.request);
  const probation = body.probation === true;
  const now = nowSec();
  await setProbation(c.env.DB, target.id, probation);
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'owner_set_probation',
    targetType: 'user',
    targetId: target.id,
    payload: { probation, email: target.edu_email },
    now,
  });
  return json({ ok: true, probation });
}

/**
 * 最高权限者的一票通过 / 一票否决。
 * 不需要两位审核员，也不受仲裁标记限制；写入审计日志（INV-9）。
 * 已下架（removed）是终态，不再允许翻转。
 */
export async function verdict(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.status === 'removed') fail(400, 'BAD_REQUEST', '已下架的条目不能再用一票权翻转');
  // INV-10：提交者不能审自己的条目。一票权是审核的替代，所以对自己同样不适用。
  if (row.submitter_id === owner.id) {
    fail(403, 'FORBIDDEN', '不能对自己的条目使用一票权；自己的条目请走正常审核或让其他管理员处理');
  }

  const body = await readJson<{ decision?: unknown; notes?: unknown }>(c.request);
  const decision = body.decision === 'publish' ? 'publish' : body.decision === 'reject' ? 'reject' : null;
  if (!decision) fail(400, 'BAD_REQUEST', 'decision 只能是 publish 或 reject');
  const notes = optionalStr(body.notes, 'notes', 1000);
  if (!notes) fail(400, 'BAD_REQUEST', '一票通过 / 否决都要写一句理由');

  const now = nowSec();
  const nextStatus = decision === 'publish' ? 'published' : 'rejected';
  await setSubmissionStatus(c.env.DB, row.id, nextStatus, now, {
    publishedAt: decision === 'publish' ? now : null,
  });
  await c.env.DB.prepare(
    `UPDATE submissions SET needs_arbitration = 0, arbitrated_at = ?, arbitrated_by = ? WHERE id = ?`,
  )
    .bind(now, owner.id, row.id)
    .run();

  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: decision === 'publish' ? 'owner_veto_publish' : 'owner_veto_reject',
    targetType: 'submission',
    targetId: row.id,
    payload: { notes, from_status: row.status, to_status: nextStatus, via: 'one_vote' },
    now,
  });
  return json({ ok: true, status: nextStatus });
}
