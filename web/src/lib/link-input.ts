/**
 * 上传页的链接输入解析：一个方框粘贴多行，一行一个链接。
 * 解析出合法链接和逐行错误，供页面提示「链接格式有误」。
 */

export const MAX_LINKS_PER_BATCH = 100;

export interface LinkLineError {
  /** 1-based 行号 */
  line: number;
  message: string;
}

export interface ParsedLinkInput {
  links: string[];
  errors: LinkLineError[];
  /** 合法链接超过单批上限 */
  overflow: boolean;
}

const URL_START = /https?:\/\//gi;

export function parseLinkInput(text: string, max = MAX_LINKS_PER_BATCH): ParsedLinkInput {
  const lines = text.split(/\r?\n/);
  const links: string[] = [];
  const errors: LinkLineError[] = [];

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const lineNo = index + 1;

    const starts = line.match(URL_START)?.length ?? 0;
    if (starts > 1) {
      errors.push({ line: lineNo, message: '这一行里有多个链接，请一行一个' });
      return;
    }
    if (/\s/.test(line)) {
      errors.push({ line: lineNo, message: '链接里不能有空格；如果粘了多个链接，请一行一个' });
      return;
    }
    if (!/^https?:\/\//i.test(line)) {
      errors.push({ line: lineNo, message: '链接要以 http:// 或 https:// 开头' });
      return;
    }
    let url: URL;
    try {
      url = new URL(line);
    } catch {
      errors.push({ line: lineNo, message: '链接格式有误' });
      return;
    }
    if (!url.hostname.includes('.')) {
      errors.push({ line: lineNo, message: '链接格式有误（缺少域名）' });
      return;
    }
    links.push(line);
  });

  return { links, errors, overflow: links.length > max };
}
