import type { MaterialType, SourceType, SubmissionStatus } from '../../shared/types';
import type { LinkForm } from '../../shared/link-form';

export interface UserRow {
  id: string;
  edu_email: string;
  student_id: string;
  github_login: string | null;
  display_name: string | null;
  avatar: string | null;
  enroll_year: number | null;
  college_code: string | null;
  role: 'student' | 'reviewer' | 'admin';
  status: 'active' | 'suspended';
  is_owner: number;
  probation: number;
  quota_daily_limit?: number | null;
  quota_monthly_limit?: number | null;
  password_hash?: string | null;
  created_at: number;
  last_login_at: number | null;
}

export interface QuizQuestionRow {
  id: string;
  question: string;
  options: string;
  correct_index: number;
  explanation: string | null;
  position: number;
  active: number;
  created_at: number;
  updated_at: number;
}

export interface QuizAttemptRow {
  id: string;
  user_id: string;
  answers: string;
  score: number;
  total: number;
  passed: number;
  created_at: number;
}

export interface QuizAttemptJoinedRow extends QuizAttemptRow {
  edu_email: string | null;
  github_login: string | null;
}

export interface MessageRow {
  id: string;
  title: string;
  body: string;
  created_by: string | null;
  created_at: number;
}

export interface MessageJoinedRow extends MessageRow {
  read: number;
}

export interface UserStatsRow {
  uploads: number;
  likes: number;
  downloads: number;
}

export interface CourseRow {
  code: string;
  name: string;
  college: string | null;
  aliases: string | null;
  created_at: number;
}

export interface SubmissionRow {
  id: string;
  submitter_id: string;
  status: SubmissionStatus;
  repo_owner: string;
  repo_name: string;
  tag: string;
  asset_id: number | null;
  asset_name: string;
  asset_size: number;
  sha256: string;
  download_url: string;
  title: string;
  description: string | null;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  term: string;
  material_type: MaterialType;
  quoted_sources: string | null;
  tags: string | null;
  source_type: SourceType;
  evidence_url: string | null;
  license_declared: number;
  declared_at: number;
  declared_ip: string;
  claim_token: string | null;
  claimed_at: number | null;
  review_deadline: number | null;
  needs_arbitration: number;
  arbitrated_at: number | null;
  arbitrated_by: string | null;
  verify_warnings: string | null;
  verify_mocked: number;
  verified_at: number | null;
  content_kind: 'github' | 'link';
  link_form: LinkForm | null;
  source_url: string | null;
  /** 首个可能学院（兼容旧数据/旧客户端）。 */
  college: string | null;
  /** JSON 数组文本：全部可能学院；迁移前的旧行可能为 null，读取时回退到 college。 */
  colleges: string | null;
  department: string | null;
  preview_url: string | null;
  download_count: number;
  like_count: number;
  batch_id: string | null;
  created_at: number;
  updated_at: number;
  published_at: number | null;
}

export interface SubmissionJoinedRow extends SubmissionRow {
  submitter_github: string | null;
  submitter_name: string | null;
  submitter_avatar: string | null;
}

export interface ReviewRow {
  id: string;
  submission_id: string;
  reviewer_id: string;
  decision: 'approve' | 'reject';
  reason_codes: string | null;
  notes: string | null;
  suggested_category: string | null;
  created_at: number;
}

export interface ReviewJoinedRow extends ReviewRow {
  reviewer_github: string | null;
}

export interface WhitelistRow {
  id: string;
  course_code: string;
  teacher_name: string;
  evidence_url: string | null;
  evidence_note: string | null;
  granted_by: string | null;
  created_at: number;
  status: 'active' | 'revoked';
  revoked_at: number | null;
}

export interface RightsClaimRow {
  id: string;
  submission_id: string;
  claim_type: 'copyright' | 'privacy' | 'trademark' | 'other';
  evidence_url: string | null;
  contact_email: string;
  statement: string;
  status: 'open' | 'upheld' | 'rejected' | 'withdrawn';
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
  resolution: string | null;
}

export interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  payload: string | null;
  created_at: number;
}

export interface EmailCodeRow {
  email: string;
  purpose: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
  created_at: number;
}
