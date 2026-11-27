import type { ApiContext } from '../env';
import { fail, json } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { findSubmissionById, setSubmissionStatus } from '../db/submissions';
import { writeAudit } from '../db/audit';

const SUSPEND_THRESHOLD = 3;

/** 链接失效反馈：3 个不同用户反馈后自动挂起（只对已发布条目生效） */
export async function reportBroken(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row || row.status === 'removed') fail(404, 'NOT_FOUND');
  if (row.status !== 'published') fail(400, 'BAD_REQUEST', '这条目前不是已发布状态');

  const now = nowSec();
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO broken_reports (submission_id, user_id, created_at) VALUES (?, ?, ?)',
  )
    .bind(row.id, user.id, now)
    .run();
  const count = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM broken_reports WHERE submission_id = ?',
  )
    .bind(row.id)
    .first<{ n: number }>();
  const total = count?.n ?? 0;
  let suspended = false;
  if (total >= SUSPEND_THRESHOLD) {
    await setSubmissionStatus(c.env.DB, row.id, 'suspended', now);
    await writeAudit(c.env.DB, {
      actorId: user.id,
      action: 'auto_suspend_broken',
      targetType: 'submission',
      targetId: row.id,
      payload: { reports: total, threshold: SUSPEND_THRESHOLD },
      now,
    });
    suspended = true;
  }
  return json({ ok: true, reports: total, suspended, threshold: SUSPEND_THRESHOLD });
}
