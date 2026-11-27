// 命名规范（DESIGN.md §5）。这份逻辑必须前后端一致，所以放在 shared/。
// 规则不是审美问题：空格、中文、大小写会让 Release 资产链接失效。

export const TAG_RE = /^[a-z0-9][a-z0-9-]{0,62}-v\d+$/;
export const ASSET_RE = /^[a-z0-9][a-z0-9.-]{0,198}\.[a-z0-9]{1,10}$/;
export const REPO_RE = /^[a-z0-9][a-z0-9-]{0,98}$/;
export const SHA256_RE = /^[0-9a-f]{64}$/;
export const TAG_MAX = 64;
export const ASSET_MAX = 200;

export const DEFAULT_REPO_NAME = 'xmu-materials';

/** 允许的扩展名（DESIGN §5.4） */
export const ALLOWED_EXTENSIONS = [
  'pdf', 'ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx', 'md', 'txt', 'zip', '7z', 'tar', 'gz',
  'py', 'cpp', 'c', 'h', 'java', 'js', 'ts', 'ipynb', 'r', 'm', 'sql',
  'png', 'jpg', 'jpeg',
] as const;

/** 见到即拒 */
export const BLOCKED_EXTENSIONS = ['exe', 'msi', 'dmg', 'apk', 'bat', 'cmd', 'ps1', 'jar', 'sh', 'deb', 'rpm'] as const;

export const MAX_ASSET_BYTES = 2 * 1024 ** 3; // 2GiB

const TYPE_SHORT: Record<string, string> = {
  lecture_notes: 'notes',
  textbook_notes: 'tbnotes',
  exam_notes: 'examnotes',
  teacher_slides: 'slides',
  collection: 'collection',
};

export function typeShortCode(materialType: string): string {
  return TYPE_SHORT[materialType] ?? 'notes';
}

/** 只保留 a-z0-9.-，其余折叠成连字符 */
export function slugify(raw: string, max = 48): string {
  const s = (raw || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return s.slice(0, max).replace(/[-.]+$/g, '');
}

/** 课程代码：文档要求"先当任意字符串"，但落进 tag/资产名必须是 ASCII 小写 */
export function normalizeCourseCode(raw: string): string {
  const s = slugify(raw, 32);
  // 单个字符当课程代码没有辨识度（比如"高数A"只剩 a），直接回退占位符
  return s.length >= 2 ? s : 'course';
}

export function fileExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const i = clean.lastIndexOf('.');
  if (i <= 0 || i === clean.length - 1) return '';
  return clean.slice(i + 1);
}

export function normalizeExtension(filename: string): string {
  const ext = fileExtension(filename);
  if (!ext) return '';
  return ext === 'jpeg' ? 'jpg' : ext;
}

export interface TermParts {
  year: number;
  season: 'f' | 's' | 'u';
}

export function parseTerm(raw: string): TermParts | null {
  const s = (raw || '').trim().toLowerCase();
  const m = /^(\d{4})([fsu])$/.exec(s);
  if (m) {
    const year = Number(m[1]);
    if (year < 2000 || year > 2100) return null;
    return { year, season: m[2] as TermParts['season'] };
  }
  // 兼容 2024秋 / 2024-2025-1 这类口语写法
  const cn = /^(\d{4})\s*(春|夏|秋|冬)$/.exec(s);
  if (cn) {
    const year = Number(cn[1]);
    const map: Record<string, 'f' | 's' | 'u'> = { 春: 's', 夏: 'u', 秋: 'f', 冬: 'f' };
    return { year, season: map[cn[2] as string] ?? 'f' };
  }
  return null;
}

export function normalizeTerm(raw: string): string | null {
  const p = parseTerm(raw);
  return p ? `${p.year}${p.season}` : null;
}

export function termLabel(term: string): string {
  const p = parseTerm(term);
  if (!p) return term;
  return `${p.year} 年${p.season === 'f' ? '秋' : p.season === 's' ? '春' : '夏'}季学期`;
}

/** 课程展示名：没有课程名时，把内部占位代码 general 显示为「未分类」 */
export function courseLabel(code: string, name: string | null | undefined): string {
  return name || (code === 'general' ? '未分类' : code);
}

/** 由课程名生成稳定课程代码：能用 slug 就用，否则用短哈希；空名归到 general */
export function deriveCourseCode(name: string): string {
  const text = name.trim();
  if (!text) return 'general';
  const slug = slugify(text, 28);
  if (slug.length >= 2) return slug;
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `c${(h >>> 0).toString(36)}`;
}

/** 学号在邮箱前缀里；展示时整个 local-part 都遮掉，只保留域名 */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `***${email.slice(at)}`;
}

export interface NamingInput {
  courseCode: string;
  term: string;
  materialType: string;
  title: string;
  extension: string;
  seq?: number;
}

export interface NamingResult {
  repoName: string;
  tag: string;
  assetName: string;
  courseCode: string;
  term: string;
  extension: string;
  notes: string[];
}

export function buildNaming(input: NamingInput): NamingResult {
  const notes: string[] = [];
  const courseCode = normalizeCourseCode(input.courseCode);
  if (input.courseCode && courseCode !== input.courseCode.trim().toLowerCase()) {
    notes.push(`课程代码已规范化为 ${courseCode}`);
  }
  const term = normalizeTerm(input.term) ?? '2026f';
  if (input.term && normalizeTerm(input.term) !== input.term.trim().toLowerCase()) {
    notes.push(`学期已规范化为 ${term}`);
  }
  const short = typeShortCode(input.materialType);
  const seq = input.seq && input.seq > 0 ? Math.floor(input.seq) : 1;
  const tag = `${courseCode}-${term}-${short}-v${seq}`;
  const ext = normalizeExtension(input.extension) || normalizeExtension(`x.${input.extension}`) || 'pdf';
  const titleSlug = slugify(input.title, 40) || 'material';
  const base = `${courseCode}-${term}-${short}-${titleSlug}`.slice(0, ASSET_MAX - ext.length - 1);
  const assetName = `${base}.${ext}`;
  return { repoName: DEFAULT_REPO_NAME, tag, assetName, courseCode, term, extension: ext, notes };
}

/**
 * 把用户随手起的文件名改写成规范资产名：保留扩展名，其余交给 slugify。
 */
export function normalizeAssetFileName(raw: string, fallbackStem: string): { name: string; changed: boolean } {
  const ext = normalizeExtension(raw);
  if (!ext || !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return { name: raw, changed: false };
  }
  const stem = raw.replace(/\.[^.]+$/, '');
  const slugged = slugify(stem, 60);
  const name = `${slugged || fallbackStem}.${ext}`;
  return { name, changed: name !== raw };
}

export interface PrefillLinks {
  newRepoUrl: string | null;
  releaseUrl: string | null;
}

export function buildPrefillLinks(args: {
  owner?: string | null;
  repoName: string;
  tag: string;
  title: string;
}): PrefillLinks {
  const desc = encodeURIComponent('传灯索引资料仓库：学习笔记的 GitHub Release 托管点');
  const newRepoUrl = `https://github.com/new?name=${encodeURIComponent(args.repoName)}&description=${desc}`;
  const releaseUrl = args.owner
    ? `https://github.com/${encodeURIComponent(args.owner)}/${encodeURIComponent(args.repoName)}/releases/new` +
      `?tag=${encodeURIComponent(args.tag)}&title=${encodeURIComponent(args.title.slice(0, 100))}`
    : null;
  return { newRepoUrl, releaseUrl };
}

export interface ParsedRelease {
  owner: string;
  repo: string;
  tag: string;
}

/** 解析粘贴进来的 Release 链接；也接受 owner/repo + tag 两个字段分开填。 */
export function parseReleaseUrl(raw: string): ParsedRelease | null {
  const s = (raw || '').trim();
  if (!s) return null;
  let url: URL;
  try {
    url = new URL(s.startsWith('http') ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (!/(^|\.)github\.com$/i.test(url.hostname)) return null;
  // https://github.com/{owner}/{repo}/releases/tag/{tag}
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 5) return null;
  const owner = parts[0];
  const repo = parts[1];
  if (!owner || !repo) return null;
  if (parts[2] !== 'releases' || parts[3] !== 'tag') return null;
  const tag = parts.slice(4).join('/');
  return tag ? { owner, repo, tag } : null;
}

export function isValidAssetSize(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_ASSET_BYTES;
}

export function isValidSha256(s: unknown): s is string {
  return typeof s === 'string' && SHA256_RE.test(s);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
