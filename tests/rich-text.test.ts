import { describe, expect, it } from 'vitest';
import { RICH_COLORS, renderRichText } from '../shared/rich-text';

describe('公告富文本渲染', () => {
  it('支持加粗、斜体、删除线与行内代码', () => {
    expect(renderRichText('**加粗**')).toContain('<strong>加粗</strong>');
    expect(renderRichText('*斜体*')).toContain('<em>斜体</em>');
    expect(renderRichText('~~删除~~')).toContain('<del>删除</del>');
    expect(renderRichText('`code`')).toContain('<code>code</code>');
  });

  it('转义 HTML，不执行任何脚本', () => {
    const html = renderRichText('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(renderRichText('<img src=x onerror=alert(1)>')).not.toContain('<img src=x');
  });

  it('只允许 http(s) 链接和站内上传图片', () => {
    expect(renderRichText('[官网](https://chuandeng.xyz)')).toContain('href="https://chuandeng.xyz"');
    expect(renderRichText('[坏链接](javascript:alert(1))')).not.toContain('href="javascript');
    const good = renderRichText('![图](/api/images/preview_1234-abcd_abcdef12)');
    expect(good).toContain('src="/api/images/preview_1234-abcd_abcdef12"');
    expect(renderRichText('![图](https://evil.example/x.png)')).not.toContain('<img');
  });

  it('支持颜色标记，未知颜色保持原文', () => {
    expect(renderRichText('{red}红字{/red}')).toContain(`color:${RICH_COLORS.red}`);
    expect(renderRichText('{pink}粉字{/pink}')).toContain('{pink}粉字{/pink}');
  });

  it('段落、换行、列表与标题', () => {
    expect(renderRichText('第一行\n第二行')).toBe('<p>第一行<br />第二行</p>');
    expect(renderRichText('- 一\n- 二')).toContain('<ul><li>一</li><li>二</li></ul>');
    expect(renderRichText('1. 一\n2. 二')).toContain('<ol><li>一</li><li>二</li></ol>');
    expect(renderRichText('## 标题')).toContain('<h3 class="rich-h">标题</h3>');
  });

  it('段落后面紧跟列表也能正确渲染', () => {
    const html = renderRichText('说明：\n- 一\n- 二');
    expect(html).toContain('<p>说明：</p>');
    expect(html).toContain('<ul><li>一</li><li>二</li></ul>');
  });

  it('空行分隔的连续编号列表合并为一个列表', () => {
    expect(renderRichText('1. 一\n\n2. 二')).toBe('<ol><li>一</li><li>二</li></ol>');
  });
});
