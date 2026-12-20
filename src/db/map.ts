import type { MaterialDetail, MaterialListItem, MaterialType, SourceType, SubmissionStatus } from '../../shared/types';
import { detectLinkForm, type LinkForm } from '../../shared/link-form';
import { normalizeCollegeList } from '../../shared/colleges';
import { materialTypeMeta } from '../../shared/types';
import type { SubmissionJoinedRow } from './types';

export interface SubmissionListRow extends SubmissionJoinedRow {
  teacher_authorized: number;
}

export const SUBMISSION_SELECT = `
  SELECT s.*, u.github_login AS submitter_github, u.display_name AS submitter_name, u.avatar AS submitter_avatar,
    EXISTS (
      SELECT 1 FROM teacher_whitelist w
      WHERE w.course_code = s.course_code
        AND w.teacher_name = COALESCE(s.teacher, '')
        AND w.status = 'active'
    ) AS teacher_authorized
  FROM submissions s
  JOIN users u ON u.id = s.submitter_id
`;

export function parseJsonArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const DB_COLLECTION_TYPE = 'textbook_notes';

/** DB 里沿用已停用的 textbook_notes 作为“合集”的内部值，避免重建 submissions 的 CHECK */
export function materialTypeFromDb(raw: string): MaterialType {
  return raw === DB_COLLECTION_TYPE ? 'collection' : (raw as MaterialType);
}

export function materialTypeToDb(raw: string): string {
  return raw === 'collection' ? DB_COLLECTION_TYPE : raw;
}

export function toListItem(row: SubmissionListRow): MaterialListItem {
  const colleges = normalizeCollegeList(row.colleges, row.college);
  return {
    id: row.id,
    title: row.title,
    course_code: row.course_code,
    course_name: row.course_name,
    teacher: row.teacher,
    material_type: materialTypeFromDb(row.material_type),
    asset_size: row.asset_size,
    published_at: row.published_at,
    tags: parseJsonArray(row.tags),
    status: row.status as SubmissionStatus,
    submitter_github: row.submitter_github,
    submitter_name: row.submitter_name,
    submitter_avatar: row.submitter_avatar,
    teacher_authorized: row.material_type === 'teacher_slides' ? row.teacher_authorized === 1 : false,
    source_type: row.source_type as SourceType,
    content_kind: row.content_kind === 'link' ? 'link' : 'github',
    link_form: (row.link_form as LinkForm | null) ?? detectLinkForm(row.download_url),
    // college 为首个可能学院，保持旧客户端兼容；colleges 是完整集合。
    college: row.college || colleges[0] || null,
    colleges,
    department: row.department,
    preview_url: row.preview_url,
    download_count: row.download_count,
    like_count: row.like_count,
  };
}

export function toDetail(
  row: SubmissionListRow,
  viewerId: string | null,
  likedByMe = false,
  downloadedByMe = false,
): MaterialDetail {
  return {
    ...toListItem(row),
    description: row.description,
    download_url: row.download_url,
    source_url: row.source_url,
    evidence_url: row.evidence_url,
    repo_owner: row.repo_owner,
    repo_name: row.repo_name,
    tag: row.tag,
    asset_name: row.asset_name,
    sha256: row.sha256,
    quoted_sources: parseJsonObject(row.quoted_sources),
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_mine: viewerId === row.submitter_id,
    liked_by_me: likedByMe,
    downloaded_by_me: downloadedByMe,
  };
}
