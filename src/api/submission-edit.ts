import type { ApiContext } from '../env';
import { fail, json, optionalStr, readJson, str } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireAdmin, requireReviewer } from '../auth/guard';
import { MATERIAL_TYPE_VALUES, type MaterialType } from '../../shared/types';
import { normalizeCollegeList } from '../../shared/colleges';
import { deriveCourseCode } from '../../shared/naming';
import { ensureCourse, getCourse } from '../db/courses';
import { deleteReviews } from '../db/reviews';
import {
  findSubmissionById,
  resetSubmissionReview,
  updateSubmissionEditableMeta,
} from '../db/submissions';
import { writeAudit } from '../db/audit';
import { notifyUser } from './messages';
import { parseCollegesFromBody } from './metadata';

const FIELD_LABELS: Record<string, string> = {
  title: '标题',
  material_type: '类型',
  course_name: '课程',
  college: '学院',
  department: '系别',
  tags: '标签',
  description: '简介',
  preview_url: '预览图',
};

interface Actor {
  id: string;
  role: string;
  is_owner: number;
}

function parseTags(raw: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const v = item.trim().replace(/^#/, '').slice(0, 24);
    if (v && !out.includes(v)) out.push(v);
    if (out.length >= 8) break;
  }
  return out;
}

function tagsOf(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function previewUrlOf(raw: unknown): string | null {
  const value = optionalStr(raw, 'preview_url', 500);
  if (
    value &&
    !/^https?:\/\//i.test(value) &&
    !value.startsWith('/api/images/preview_')
  ) {
    fail(400, 'BAD_REQUEST', '预览图地址不合法');
  }
  return value;
}

/**
 * 审核员 / 管理员修改条目可编辑信息。
 * resetReview：待审条目的已有审核票作废，回到待审队列。
 */
export async function applyEditableMetadata(
  c: ApiContext,
  row: NonNullable<Awaited<ReturnType<typeof findSubmissionById>>>,
  body: Record<string, unknown>,
  actor: Actor,
  opts: { resetReview: boolean; editorLabel: string },
): Promise<{ changed: string[]; title: string }> {
  const title = body.title !== undefined ? str(body.title, 'title', { min: 1, max: 120 }) : row.title;

  let materialType = row.material_type as MaterialType;
  if (body.material_type !== undefined) {
    const raw = String(body.material_type ?? '');
    if (!(MATERIAL_TYPE_VALUES as readonly string[]).includes(raw)) {
      fail(400, 'BAD_REQUEST', '类型只能是笔记 / 试卷 / 课件');
    }
    materialType = raw as MaterialType;
  }

  const courseName =
    body.course_name !== undefined
      ? optionalStr(body.course_name, 'course_name', 80)
      : row.course_name;
  const rowColleges = normalizeCollegeList(row.colleges, row.college);
  const colleges = parseCollegesFromBody(body, rowColleges);
  const college = colleges[0] ?? null;
  const department =
    body.department !== undefined ? optionalStr(body.department, 'department', 60) : row.department;
  const description =
    body.description !== undefined
      ? optionalStr(body.description, 'description', 2000)
      : row.description;
  const tags =
    body.tags !== undefined ? parseTags(body.tags) : tagsOf(row.tags);
  const previewUrl =
    body.preview_url !== undefined ? previewUrlOf(body.preview_url) : row.preview_url;

  let courseCode = row.course_code;
  if ((courseName ?? null) !== (row.course_name ?? null)) {
    if (courseName) {
      const existing = await c.env.DB.prepare('SELECT code FROM courses WHERE name = ? LIMIT 1')
        .bind(courseName)
        .first<{ code: string }>();
      courseCode = existing?.code ?? deriveCourseCode(courseName);
    } else {
      courseCode = 'general';
    }
  }
  if (courseName) {
    await ensureCourse(c.env.DB, courseCode, courseName, college, nowSec());
  } else {
    await ensureCourse(c.env.DB, 'general', '未分类', null, nowSec());
  }

  const changed: string[] = [];
  if (title !== row.title) changed.push('title');
  if (materialType !== row.material_type) changed.push('material_type');
  if ((courseName ?? null) !== (row.course_name ?? null) || courseCode !== row.course_code) {
    changed.push('course_name');
  }
  if (JSON.stringify(colleges) !== JSON.stringify(rowColleges)) changed.push('college');
  if ((department ?? null) !== (row.department ?? null)) changed.push('department');
  if (JSON.stringify(tags) !== JSON.stringify(tagsOf(row.tags))) changed.push('tags');
  if ((description ?? null) !== (row.description ?? null)) changed.push('description');
  if ((previewUrl ?? null) !== (row.preview_url ?? null)) changed.push('preview_url');

  if (changed.length === 0) return { changed, title };

  const now = nowSec();
  await updateSubmissionEditableMeta(c.env.DB, row.id, {
    title,
    description,
    course_code: courseCode,
    course_name: courseName,
    material_type: materialType,
    tags: tags.length ? JSON.stringify(tags) : null,
    college,
    colleges: colleges.length > 0 ? JSON.stringify(colleges) : null,
    department,
    preview_url: previewUrl,
    updated_at: now,
  });

  if (opts.resetReview) {
    await deleteReviews(c.env.DB, row.id);
    await resetSubmissionReview(c.env.DB, row.id, now + 7 * 24 * 60 * 60);
  }

  await writeAudit(c.env.DB, {
    actorId: actor.id,
    action: 'edit_metadata',
    targetType: 'submission',
    targetId: row.id,
    payload: { changed, title, reset_reviews: opts.resetReview },
    now,
  });

  if (row.submitter_id !== actor.id) {
    const lines = changed.map((key) => `· ${FIELD_LABELS[key] ?? key}`).join('\n');
    await notifyUser(c.env.DB, {
      userId: row.submitter_id,
      title: `你的资料信息被${opts.editorLabel}调整`,
      body: [
        `你在传灯上传的《${row.title}》已被${opts.editorLabel}调整。`,
        '',
        `改动项：`,
        lines,
        '',
        `当前标题：${title}`,
        opts.resetReview ? '条目已重新进入审核队列，之前的审核票已作废。' : '最新内容可在资料页查看。',
        '',
        '如有异议，请通过站内「权利通道」联系。',
      ].join('\n'),
      createdBy: actor.id,
      now,
    });
  }

  return { changed, title };
}

export async function reviewerEditMeta(c: ApiContext): Promise<Response> {
  const user = await requireReviewer(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  if (row.status !== 'pending') fail(400, 'BAD_REQUEST', '只有待审核的条目可以修改');
  if (row.submitter_id === user.id && user.is_owner !== 1) {
    fail(403, 'FORBIDDEN', '不能修改自己提交的条目');
  }
  if (row.needs_arbitration === 1 && user.is_owner !== 1) {
    fail(400, 'BAD_REQUEST', '条目正在仲裁，暂不能修改');
  }
  const body = await readJson<Record<string, unknown>>(c.request);
  const result = await applyEditableMetadata(c, row, body, user, {
    resetReview: row.status === 'pending',
    editorLabel: '审核员',
  });
  return json({ ok: true, ...result });
}

export async function adminEditMeta(c: ApiContext): Promise<Response> {
  const admin = await requireAdmin(c.env, c.request);
  const row = await findSubmissionById(c.env.DB, c.params.id ?? '');
  if (!row) fail(404, 'NOT_FOUND');
  const body = await readJson<Record<string, unknown>>(c.request);
  const result = await applyEditableMetadata(c, row, body, admin, {
    resetReview: row.status === 'pending',
    editorLabel: '管理员',
  });
  return json({ ok: true, ...result });
}
