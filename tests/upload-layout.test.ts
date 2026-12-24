import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'web/src/styles.css'), 'utf8');

function rulesFor(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1] ?? '');
}

describe('上传页字段标签与控件同行布局', () => {
  it('.field-inline 用两列网格把标签和控件放在同一行，提示留在控件下方', () => {
    const field = rulesFor('.field.field-inline').join('\n');
    expect(field).toMatch(/display:\s*grid/);
    expect(field).toMatch(/grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)/);
    expect(field).toMatch(/column-gap:\s*[68]px/);

    const label = rulesFor('.field.field-inline > .field-label').join('\n');
    expect(label).toMatch(/grid-column:\s*1/);
    expect(label).toMatch(/grid-row:\s*1/);
    expect(label).toMatch(/min-height:\s*36px/);
    expect(label).toMatch(/white-space:\s*nowrap/);

    const control = rulesFor('.field.field-inline > *:not(.field-label)').join('\n');
    expect(control).toMatch(/grid-column:\s*2/);
    expect(control).toMatch(/min-width:\s*0/);

    // /submit 页面的紧凑样式覆盖了 .field 的 gap，这里必须同样以横向布局收尾。
    const scoped = rulesFor('.upload-page .field.field-inline').join('\n');
    expect(scoped).toMatch(/display:\s*grid/);
    expect(scoped).toMatch(/grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)/);
    expect(scoped).toMatch(/align-items:\s*start/);

    // 类型字段也改成标签在左，需要给「类型 必填 + 下拉框」留出最小宽度。
    const primary = rulesFor('.upload-page .upload-fields-primary').join('\n');
    expect(primary).toMatch(/minmax\(136px,\s*1\.1fr\)/);

    // 简介框纵向加高，多行简介更容易编辑。
    const description = rulesFor('.upload-page .upload-description textarea').join('\n');
    expect(description).toMatch(/min-height:\s*88px/);
    expect(description).toMatch(/max-height:\s*220px/);
  });
});
