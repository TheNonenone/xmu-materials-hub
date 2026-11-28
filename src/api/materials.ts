import type { ApiContext } from '../env';
import { fail, json } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { countPublished, listPublished, findSubmissionJoined } from '../db/submissions';
import { SUBMISSION_SELECT, toDetail, toListItem, type SubmissionListRow } from '../db/map';
import { LINK_FORM_VALUES, type LinkForm } from '../../shared/link-form';
import { getCourse, searchCourses } from '../db/courses';
import { publicStats } from '../db/stats';
import { submitterStats } from './user-stats';

function intParam(v: string | null, def: number, min: number, max: number): number {
  const n = Number(v ?? '');
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export async function listMaterials(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const q = c.url.searchParams;
  const page = intParam(q.get('page'), 1, 1, 1000);
  const size = intParam(q.get('size'), 20, 1, 50);
  const rawForm = q.get('form');
  const form = rawForm && (LINK_FORM_VALUES as readonly string[]).includes(rawForm) ? (rawForm as LinkForm) : null;
  const { items, total } = await listPublished(c.env.DB, {
    q: q.get('q'),
    course: q.get('course'),
    term: q.get('term'),
    type: q.get('type'),
    tag: q.get('tag'),
    college: q.get('college'),
    form,
    sort: q.get('sort'),
    page,
    size,
  });
  return json({ items: items.map(toListItem), total, page, size });
}

export async function materialDetail(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const row = await findSubmissionJoined(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  const privileged = user.role === 'admin' || user.role === 'reviewer' || row.submitter_id === user.id;
  if (row.status !== 'published' && !privileged) fail(404, 'NOT_FOUND');
  const liked = await c.env.DB.prepare(
    'SELECT 1 AS x FROM material_likes WHERE submission_id = ? AND user_id = ?',
  )
    .bind(row.id, user.id)
    .first<{ x: number }>();
  const downloaded = await c.env.DB.prepare(
    'SELECT 1 AS x FROM material_downloads WHERE submission_id = ? AND user_id = ?',
  )
    .bind(row.id, user.id)
    .first<{ x: number }>();
  const { badge } = await submitterStats(c.env.DB, row.submitter_id);
  return json({
    item: { ...toDetail(row, user.id, !!liked, !!downloaded), submitter_badge: badge },
  });
}

/** 课程页 / 期末包：同一门课的全部已发布资料 */
export async function coursePage(c: ApiContext): Promise<Response> {
  const code = (c.params.code ?? '').trim().slice(0, 64);
  const course = await getCourse(c.env.DB, code);
  if (!course) fail(404, 'NOT_FOUND');
  const rows = await c.env.DB.prepare(
    `${SUBMISSION_SELECT} WHERE s.course_code = ? AND s.status = 'published'
     ORDER BY s.download_count DESC, s.published_at DESC LIMIT 100`,
  )
    .bind(code)
    .all<SubmissionListRow>();
  const items = (rows.results ?? []).map(toListItem);
  const stats = items.reduce(
    (acc, x) => ({ count: acc.count + 1, likes: acc.likes + x.like_count, downloads: acc.downloads + x.download_count }),
    { count: 0, likes: 0, downloads: 0 },
  );
  return json({ course, items, stats }, 200, { 'cache-control': 'public, max-age=30' });
}

export async function courseSuggest(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const q = (c.url.searchParams.get('q') ?? '').trim();
  const rows = await searchCourses(c.env.DB, q, 10);
  return json({ items: rows });
}

/** 游客也能拿到"共有 N 份资料"，但拿不到任何具体条目 */
export async function stats(c: ApiContext): Promise<Response> {
  const s = await publicStats(c.env.DB);
  return json({ ...s, generated_at: nowSec() });
}

export async function guestCount(c: ApiContext): Promise<Response> {
  const n = await countPublished(c.env.DB);
  return json({ published: n });
}

export type { SubmissionListRow };
