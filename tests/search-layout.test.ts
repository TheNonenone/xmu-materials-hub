import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'web/src/styles.css'), 'utf8');

function rulesFor(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1] ?? '');
}

describe('找资料页结果切换按钮布局', () => {
  it('「原词搜索」「AI智筛」所在分段容器占满整行，两个按钮等分空间并增大点击高度/字号', () => {
    const container = rulesFor('.ai-result-tabs').join('\n');
    expect(container).toMatch(/display:\s*flex/);
    expect(container).toMatch(/width:\s*100%/);
    expect(container).toMatch(/box-sizing:\s*border-box/);

    const buttons = rulesFor('.ai-result-tabs button').join('\n');
    expect(buttons).toMatch(/flex:\s*1\s+1\s+0/);
    expect(buttons).toMatch(/min-width:\s*0/);
    expect(buttons).toMatch(/min-height:\s*44px/);
    expect(buttons).toMatch(/padding:\s*10px\s+16px/);
    expect(buttons).toMatch(/font-size:\s*15px/);
    expect(buttons).toMatch(/font-weight:\s*600/);
  });

  it('AI 结果时间使用加粗的强调色，不再附加「北京时间」文字', () => {
    const time = rulesFor('.ai-result-generated .ai-result-time').join('\n');
    expect(time).toMatch(/font-weight:\s*700/);
    expect(time).toMatch(/color:\s*var\(--ink\)/);
  });
});
