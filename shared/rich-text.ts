/**
 * 公告用的轻量富文本渲染：
 * - 只支持一个很小的 Markdown 子集，不解析原始 HTML；
 * - 所有文本先做 HTML 转义，再生成允许的标签，杜绝 XSS；
 * - 图片只允许本站 /api/images/ 下的上传图；
 * - 颜色用 {red}文字{/red} 这类标记，颜色名固定。
 */
export const RICH_COLORS = {
  red: '#c0392b',
  orange: '#c26a2e',
  green: '#2f7d5b',
  blue: '#2f5f9e',
  gray: '#6f665c',
} as const;

export type RichColor = keyof typeof RICH_COLORS;

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(text: string): string {
  let s = escapeHtml(text);

  // 图片：只允许本站上传的 /api/images/ 路径
  s = s.replace(
    /!\[([^\]]*)\]\((\/api\/images\/[A-Za-z0-9_-]+)\)/g,
    (_m, alt: string, src: string) => `<img class="rich-img" src="${src}" alt="${alt}" loading="lazy" />`,
  );

  // 链接：只允许 http(s)
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    (_m, label: string, href: string) =>
      `<a href="${href}" target="_blank" rel="noreferrer noopener">${label}</a>`,
  );

  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  s = s.replace(/\{([a-z]+)\}([\s\S]*?)\{\/\1\}/g, (match, name: string, body: string) => {
    const color = RICH_COLORS[name as RichColor];
    return color ? `<span style="color:${color}">${body}</span>` : match;
  });

  return s.replace(/\n/g, '<br />');
}

function block(text: string): string {
  const lines = text.split('\n');
  let out = '';
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out += `<p>${inline(paragraph.join('\n'))}</p>`;
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item) => `<li>${inline(item)}</li>`).join('');
    out += list.ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (heading) {
      flushParagraph();
      flushList();
      out += `<h3 class="rich-h">${inline(heading[1]!)}</h3>`;
      continue;
    }
    const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, items: [] };
      }
      list.items.push((unordered ? unordered[1] : ordered![1])!);
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      flushParagraph();
      flushList();
      out += `<blockquote>${inline(quote[1]!)}</blockquote>`;
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return out;
}

/** 把公告正文转成安全 HTML；只用于 dangerouslySetInnerHTML 之前。 */
export function renderRichText(source: string): string {
  const text = String(source ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';
  const html = text
    .split(/\n{2,}/)
    .map((part) => block(part))
    .filter(Boolean)
    .join('');
  // 空行分隔的连续列表（老公告常见写法）合并成一个列表，保持编号连续
  return html.replace(/<\/ol><ol>/g, '').replace(/<\/ul><ul>/g, '');
}
