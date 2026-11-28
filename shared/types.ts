// 传灯 · 共享类型与常量
// 这份文件同时被 Worker 与前端引用，只放纯数据与纯函数，不 import 任何运行时依赖。

import type { LinkForm } from './link-form';

export const MATERIAL_TYPES = [
  {
    value: 'lecture_notes',
    label: '笔记',
    short: '课堂记录、自学整理',
    definition: '课堂记录、自学整理、复习提纲',
    forbid: null,
    extraFields: [] as const,
  },
  {
    value: 'exam_notes',
    label: '试卷',
    short: '真题与解答、考点',
    definition: '已公开真题的解答、思路与考点总结',
    forbid: '不要逐题转录整卷',
    extraFields: [] as const,
  },
  {
    value: 'teacher_slides',
    label: '课件',
    short: '老师课件、课程讲义',
    definition: '教师课件或课程讲义',
    forbid: null,
    extraFields: [] as const,
  },
  {
    value: 'collection',
    label: '合集',
    short: '同一课程或专题的多份资料',
    definition: '把同一课程或专题的多份笔记、试卷、课件打包成一份资料',
    forbid: '不要收录与学习无关的杂项',
    extraFields: [] as const,
  },
] as const;

export type MaterialType = (typeof MATERIAL_TYPES)[number]['value'];

export const MATERIAL_TYPE_VALUES: MaterialType[] = MATERIAL_TYPES.map((t) => t.value);

export function materialTypeMeta(t: string) {
  return MATERIAL_TYPES.find((x) => x.value === t) ?? null;
}

export const TERM_PATTERN = /^\d{4}[fsu]$/;

export const SOURCE_TYPES = [
  {
    value: 'self_authored',
    label: '本人原创',
    hint: '本人在学习过程中整理的笔记、提纲、题解',
    needsEvidence: false,
  },
  {
    value: 'public_license',
    label: '已公开许可',
    hint: 'CC / 公有领域 / 开源许可证，需给出许可证链接',
    needsEvidence: true,
  },
  {
    value: 'teacher_authorized',
    label: '教师授权',
    hint: '教师明确同意传播的课件，需给出授权凭证',
    needsEvidence: true,
  },
  {
    value: 'third_party_permission',
    label: '他人书面授权',
    hint: '已取得权利人书面授权，需给出授权凭证',
    needsEvidence: true,
  },
] as const;

export type SourceType = (typeof SOURCE_TYPES)[number]['value'];
export const SOURCE_TYPE_VALUES: SourceType[] = SOURCE_TYPES.map((s) => s.value);

/** 上传时未填写学院的默认分类 */
export const DEFAULT_COLLEGE = '其他';

export function sourceTypeMeta(v: string) {
  return SOURCE_TYPES.find((s) => s.value === v) ?? null;
}

export const STATUSES = ['pending', 'published', 'rejected', 'suspended', 'removed'] as const;
export type SubmissionStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  pending: '待审核',
  published: '已发布',
  rejected: '已驳回',
  suspended: '已挂起',
  removed: '已下架',
};

export const STATUS_HINTS: Record<SubmissionStatus, string> = {
  pending: '等待审核员处理，通常 48 小时内完成',
  published: '已在站内公开，可被搜索到',
  rejected: '审核未通过，请看驳回理由',
  suspended: '因投诉、死链或授权撤回暂时不可见',
  removed: '已下架，不再公开',
};

export const RIGHTS_CLAIM_TYPES = [
  { value: 'copyright', label: '著作权' },
  { value: 'privacy', label: '隐私 / 个人信息' },
  { value: 'trademark', label: '商标 / 品牌' },
  { value: 'other', label: '其他' },
] as const;

export type RightsClaimType = (typeof RIGHTS_CLAIM_TYPES)[number]['value'];

/** 6.3 错误码。前端按 code 决定展示哪种修复动作。 */
export const ERROR_CODES = {
  RELEASE_NOT_FOUND: '找不到这个 Release。请检查 tag 拼写，并确认在 GitHub 上点的是 Publish release 而不是保存草稿。',
  NO_ASSETS: '这个 Release 里还没有文件。回到 Release 页面把文件拖进去，再点 Publish。',
  SIZE_MISMATCH: '文件大小与本地选中的文件不一致，可能拖错了文件。',
  DIGEST_MISMATCH: '内容哈希不一致，GitHub 上的文件和本地文件不是同一个。',
  DUPLICATE: '这份文件已经有人收录过了。',
  NAME_INVALID: '命名不符合规范。可以先按页面给出的建议名改名。',
  NO_TEACHER_AUTH: '这门课还没有授课教师的授权记录，课件暂不可提交。',
  UPSTREAM_ERROR: 'GitHub 暂时无法访问或限流，请稍后重试。',
  REPO_NOT_FOUND: '找不到这个仓库。请检查 GitHub 用户名与仓库名，并确认仓库是公开的。',
  RATE_LIMITED: '操作太频繁，请稍后再试。',
  BAD_REQUEST: '请求参数不完整或有误。',
  UNAUTHORIZED: '请先登录。',
  FORBIDDEN: '没有权限执行这个操作。',
  NOT_FOUND: '找不到这个页面或条目。',
  INTERNAL: '服务器出错了，请稍后重试。',
  DEVICE_LOCKED: '尝试次数过多，已锁定 30 分钟。',
  CODE_INVALID: '验证码不正确或已过期。',
  TURNSTILE_FAILED: '人机校验未通过，请刷新页面重试。',
  ACCOUNT_SUSPENDED: '该账号已被暂停使用。',
  ACCOUNT_INVALID: '账号或密码不正确。',
  RIGHTS_EMAIL_MISMATCH: '工单号与邮箱不匹配。',
  QUIZ_REQUIRED: '你目前是临时身份。先完成入门答题转正，才能提交资料。',
  QUIZ_NOT_READY: '题库还没有配置，暂时无法答题。请联系站点管理员。',
  LINK_INVALID: '链接格式不对，只支持 http(s) 开头的外部链接。',
  LINK_PRIVATE: '不允许填写本机或内网地址。',
  UPLOAD_TOO_LARGE: '图片太大了，请压缩到限制以内。',
  BULK_LIMIT: '一次提交的链接太多了，请分批提交。',
  LINK_LIMIT: '今天的链接提交额度已用完，或本次提交超过剩余额度。',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export const REASON_CODES = [
  { value: 'COPYRIGHT', label: '涉嫌侵犯版权（教材 / 付费资料）' },
  { value: 'PRIVACY', label: '含他人个人信息' },
  { value: 'WRONG_COURSE', label: '课程归属错误' },
  { value: 'WRONG_TYPE', label: '资料类型不符' },
  { value: 'LOW_QUALITY', label: '内容无法使用（空文件 / 乱码 / 损坏）' },
  { value: 'DUPLICATE', label: '与已有资料重复' },
  { value: 'NAMING', label: '命名不符合规范' },
  { value: 'UNRELATED', label: '与学习资料无关' },
  { value: 'SOURCE_UNKNOWN', label: '无法说明来源' },
  { value: 'SOLD_CONTENT', label: '涉嫌收录正在售卖的资料' },
] as const;

export type ReasonCode = (typeof REASON_CODES)[number]['value'];

export function reasonLabel(code: string): string {
  return REASON_CODES.find((r) => r.value === code)?.label ?? code;
}

/** 审核页固定的四项检查（DESIGN §4.3） */
export const REVIEW_CHECKLIST = [
  '文件能打开，内容可用',
  '内容与所选课程 / 类型匹配',
  '类型选择正确：笔记 / 试卷 / 课件 / 合集',
  '没有版权问题：非售卖、非爬取、无他人隐私',
] as const;

export interface PublicUser {
  id: string;
  github_login: string | null;
  display_name: string | null;
  avatar: string | null;
  role: 'student' | 'reviewer' | 'admin';
  is_owner: boolean;
  probation: boolean;
}

/** 游客可见的聚合摘要：只有课程 / 类型 / 数量，不含标题、链接与任何个人信息 */
export interface PublicSummary {
  total: number;
  courses: { code: string; name: string | null; count: number }[];
  types: { material_type: MaterialType; count: number }[];
  generated_at: number;
}

export interface QuizQuestionPublic {
  id: string;
  question: string;
  options: string[];
}

export interface QuizResult {
  passed: boolean;
  score: number;
  total: number;
  probation: boolean;
}

export interface MaterialListItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  material_type: MaterialType;
  asset_size: number;
  published_at: number | null;
  tags: string[];
  status: SubmissionStatus;
  submitter_github: string | null;
  submitter_name: string | null;
  submitter_avatar: string | null;
  teacher_authorized: boolean;
  source_type: SourceType;
  content_kind: 'github' | 'link';
  link_form: LinkForm;
  college: string | null;
  department: string | null;
  preview_url: string | null;
  download_count: number;
  like_count: number;
}

export interface MaterialDetail extends MaterialListItem {
  description: string | null;
  download_url: string;
  source_url: string | null;
  evidence_url: string | null;
  repo_owner: string;
  repo_name: string;
  tag: string;
  asset_name: string;
  sha256: string;
  quoted_sources: Record<string, unknown> | null;
  created_at: number;
  updated_at: number;
  is_mine: boolean;
  liked_by_me: boolean;
  downloaded_by_me: boolean;
  submitter_badge?: { key: string; name: string } | null;
}

export interface RankItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  material_type: MaterialType;
  college: string | null;
  preview_url: string | null;
  download_count: number;
  like_count: number;
  submitter_name: string | null;
}

export interface RankingResponse {
  metric: 'downloads' | 'likes';
  scope: 'all' | 'college';
  type: MaterialType;
  college: string | null;
  items: RankItem[];
  colleges: { college: string; total: number; count: number }[];
  /** 各分类的已发布数量（受 scope/college 影响），用于页签角标与空分类自动切换 */
  type_counts: Record<MaterialType, number>;
}

export interface QuotaInfo {
  enabled: boolean;
  daily_limit: number;
  daily_used: number;
  daily_remaining: number;
  monthly_limit: number;
  monthly_used: number;
  monthly_remaining: number;
  daily_bonus: number;
  monthly_bonus: number;
  published_count: number;
  override_daily: number | null;
  override_monthly: number | null;
}

export interface MessageItem {
  id: string;
  title: string;
  body: string;
  created_at: number;
  read: boolean;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    detail?: Record<string, unknown>;
  };
}
