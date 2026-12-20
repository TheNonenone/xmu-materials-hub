/** 链接形式：Release 资产 / GitHub 仓库首页 / 其他链接。与资料类型分开，不混在一起。 */
export const LINK_FORM_META = [
  { value: 'release', label: 'Release', hint: '可直接下载的 Release 资产' },
  { value: 'repo', label: '仓库', hint: 'GitHub 仓库首页，需要进入仓库' },
  { value: 'direct', label: '其他链接', hint: '其他可直接打开或下载的链接' },
] as const;

export type LinkForm = (typeof LINK_FORM_META)[number]['value'];

export const LINK_FORM_VALUES: LinkForm[] = LINK_FORM_META.map((x) => x.value);

export function linkFormLabel(value: string | null | undefined): string {
  return LINK_FORM_META.find((x) => x.value === value)?.label ?? '';
}

/**
 * 根据 URL 判断链接形式：
 * - github.com/{owner}/{repo} → repo（仓库首页）
 * - 任意 GitHub /releases/ 链接 → release
 * - 其他（包括 raw、网盘、普通 PDF）→ direct
 */
export function detectLinkForm(raw: string): LinkForm {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'direct';
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, '');
  if (host === 'github.com' || host === 'www.github.com') {
    if (/\/releases(\/|$)/i.test(path)) return 'release';
    const parts = path.split('/').filter(Boolean);
    if (parts.length === 2 && !parts[1]!.endsWith('.git')) return 'repo';
    return 'direct';
  }
  if (host === 'objects.githubusercontent.com' || host === 'codeload.github.com') return 'release';
  return 'direct';
}
