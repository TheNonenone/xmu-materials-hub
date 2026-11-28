import { describe, expect, it } from 'vitest';
import { detectLinkForm } from '../shared/link-form';

describe('链接形式识别', () => {
  it('GitHub 仓库首页识别为 repo', () => {
    expect(detectLinkForm('https://github.com/owner/repo')).toBe('repo');
    expect(detectLinkForm('https://github.com/owner/repo/')).toBe('repo');
    expect(detectLinkForm('https://www.github.com/owner/repo')).toBe('repo');
  });

  it('Release 页面与资产识别为 release', () => {
    expect(detectLinkForm('https://github.com/owner/repo/releases')).toBe('release');
    expect(detectLinkForm('https://github.com/owner/repo/releases/tag/v1.0')).toBe('release');
    expect(detectLinkForm('https://github.com/owner/repo/releases/download/v1/a.pdf')).toBe('release');
    expect(detectLinkForm('https://objects.githubusercontent.com/a/b')).toBe('release');
  });

  it('仓库子页面、raw 和其他链接识别为 direct', () => {
    expect(detectLinkForm('https://github.com/owner/repo/tree/main/notes')).toBe('direct');
    expect(detectLinkForm('https://github.com/owner/repo.git')).toBe('direct');
    expect(detectLinkForm('https://raw.githubusercontent.com/owner/repo/main/a.pdf')).toBe('direct');
    expect(detectLinkForm('https://example.com/a.pdf')).toBe('direct');
    expect(detectLinkForm('not-a-url')).toBe('direct');
  });
});
