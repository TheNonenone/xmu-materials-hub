import { describe, expect, it } from 'vitest';
import { MAX_LINKS_PER_BATCH, parseLinkInput } from '../web/src/lib/link-input';

describe('上传页链接输入', () => {
  it('一行一个链接时可以正常解析', () => {
    const parsed = parseLinkInput(
      'https://example.com/a.pdf\nhttps://example.com/b.pdf\n',
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.overflow).toBe(false);
    expect(parsed.links).toEqual(['https://example.com/a.pdf', 'https://example.com/b.pdf']);
  });

  it('兼容 Windows 换行和空行、首尾空格', () => {
    const parsed = parseLinkInput('  https://example.com/a.pdf  \r\n\r\n\thttps://example.com/b.pdf\t\r\n');
    expect(parsed.errors).toEqual([]);
    expect(parsed.links).toEqual(['https://example.com/a.pdf', 'https://example.com/b.pdf']);
  });

  it('同一行粘了多个链接会提示一行一个', () => {
    const parsed = parseLinkInput('https://example.com/a.pdf https://example.com/b.pdf');
    expect(parsed.links).toEqual([]);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0]!.line).toBe(1);
    expect(parsed.errors[0]!.message).toContain('一行一个');
  });

  it('没有协议的文本会被判为格式错误', () => {
    const parsed = parseLinkInput('example.com/a.pdf');
    expect(parsed.errors[0]!.message).toContain('http://');
  });

  it('链接里带空格会被判为格式错误', () => {
    const parsed = parseLinkInput('https://example.com/a b.pdf');
    expect(parsed.errors[0]!.message).toContain('一行一个');
  });

  it('逐行报告行号，合法行照样保留', () => {
    const parsed = parseLinkInput('https://example.com/a.pdf\n不是链接\nhttps://example.com/b.pdf');
    expect(parsed.links).toEqual(['https://example.com/a.pdf', 'https://example.com/b.pdf']);
    expect(parsed.errors).toEqual([{ line: 2, message: '链接要以 http:// 或 https:// 开头' }]);
  });

  it('超过单批上限时标记 overflow', () => {
    const ok = parseLinkInput(
      Array.from({ length: MAX_LINKS_PER_BATCH }, (_, i) => `https://example.com/${i}.pdf`).join('\n'),
    );
    expect(ok.overflow).toBe(false);
    expect(ok.links).toHaveLength(MAX_LINKS_PER_BATCH);

    const tooMany = parseLinkInput(
      Array.from({ length: MAX_LINKS_PER_BATCH + 1 }, (_, i) => `https://example.com/${i}.pdf`).join('\n'),
    );
    expect(tooMany.overflow).toBe(true);
  });
});
