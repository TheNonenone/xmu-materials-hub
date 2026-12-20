import { describe, expect, it } from 'vitest';
import {
  decodePrefillPayload,
  readPrefillFromHref,
  setPendingPrefill,
  takePendingPrefill,
} from '../web/src/lib/uploader-prefill';
import {
  MAX_AI_COLLEGE_CANDIDATES,
  MAX_AI_COURSE_CHARS,
  MAX_AI_DESCRIPTION_CHARS,
  MAX_AI_TAG_CHARS,
  MAX_AI_TAGS,
  MAX_AI_TITLE_CHARS,
} from '../shared/ai-metadata';

const URL_A = 'https://github.com/TheNonenone/xmu-materials/releases/download/v1.0/20261129-213114-1.pdf';
const URL_B = 'https://github.com/TheNonenone/xmu-materials/releases/download/v1.0/20261129-213114-2.zip';

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodePlain(rows: unknown): string {
  return `j:${encodeBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, rows })))}`;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    total += value.length;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

async function encodePacked(rows: unknown): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify({ v: 1, rows }));
  return `z:${encodeBase64Url(await deflateRaw(raw))}`;
}

describe('上传助手预填：地址解析', () => {
  it('从 #fill= 里取出数据和干净地址', () => {
    const found = readPrefillFromHref(`https://chuandeng.xyz/submit#fill=j:abcDEF123`);
    expect(found).toEqual({
      payload: 'j:abcDEF123',
      cleanUrl: 'https://chuandeng.xyz/submit',
    });
  });

  it('没有 hash 或格式不对时返回 null', () => {
    expect(readPrefillFromHref('https://chuandeng.xyz/submit')).toBeNull();
    expect(readPrefillFromHref('https://chuandeng.xyz/submit#fill=')).toBeNull();
    expect(readPrefillFromHref('https://chuandeng.xyz/submit#fill=abc')).toBeNull();
    expect(readPrefillFromHref('https://chuandeng.xyz/submit#fill=j:a b')).toBeNull();
  });

  it('pending 只取一次', () => {
    setPendingPrefill('j:abc');
    expect(takePendingPrefill()).toBe('j:abc');
    expect(takePendingPrefill()).toBeNull();
  });
});

describe('上传助手预填：数据解析', () => {
  it('解析明文 payload：链接、标题原样填回', async () => {
    const payload = encodePlain([
      [URL_A, '高等数学习题全解指南'],
      [URL_B, 'C语言程序设计_课件'],
    ]);
    const result = await decodePrefillPayload(payload, 100);
    expect(result.dropped).toBe(0);
    expect(result.rows).toEqual([
      { url: URL_A, title: '高等数学习题全解指南' },
      { url: URL_B, title: 'C语言程序设计_课件' },
    ]);
  });

  it('解析压缩 payload 与明文结果一致', async () => {
    const rows = [
      [URL_A, '标题一'],
      [URL_B, '标题二'],
    ];
    const packed = await encodePacked(rows);
    const plain = encodePlain(rows);
    expect(await decodePrefillPayload(packed, 100)).toEqual(
      await decodePrefillPayload(plain, 100),
    );
  });

  it('丢掉格式不对的链接和重复链接', async () => {
    const payload = encodePlain([
      [URL_A, '正常标题'],
      ['javascript:alert(1)', '坏链接'],
      ['http://内网主机/a.pdf', '缺域名'],
      [URL_A, '重复链接'],
    ]);
    const result = await decodePrefillPayload(payload, 100);
    expect(result.rows).toEqual([{ url: URL_A, title: '正常标题' }]);
    expect(result.dropped).toBe(3);
  });

  it('标题为空时用链接里的文件名兜底', async () => {
    const payload = encodePlain([[URL_B, '']]);
    const result = await decodePrefillPayload(payload, 100);
    expect(result.rows[0]?.title).toBe('20261129-213114-2');
  });

  it('超过单批上限时只保留前 N 条并报告丢弃数', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => [
      `https://example.com/${i}.pdf`,
      `资料 ${i}`,
    ]);
    const result = await decodePrefillPayload(encodePlain(rows), 100);
    expect(result.rows).toHaveLength(100);
    expect(result.dropped).toBe(20);
  });

  it('损坏的 payload 会抛错而不是填乱数据', async () => {
    await expect(decodePrefillPayload('j:%%%%', 100)).rejects.toThrow();
    await expect(decodePrefillPayload('x:abc', 100)).rejects.toThrow();
    // 压缩数据损坏时要尽快 reject，不能卡住
    await expect(decodePrefillPayload('z:AAAA', 100)).rejects.toThrow();
    const badRows = `j:${encodeBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1 })))}`;
    await expect(decodePrefillPayload(badRows, 100)).rejects.toThrow();
  });
});

describe('上传助手预填 v2：只接受白名单 AI 草稿', () => {
  it('解析建议/不确定/简介草稿，去掉未知字段与脚本', async () => {
    const fields = {
      material_type: { status: 'suggested', value: 'lecture_notes', reason: 'review' },
      course_name: { status: 'suggested', value: '高等数学' },
      college: { status: 'uncertain', value: null, candidates: ['信息学院', '坏学院', '数学科学学院'], reason: 'MULTIPLE_COLLEGES' },
      description: { status: 'draft', value: '围绕极限与导数整理的复习提纲。' },
      evil: { status: 'suggested', value: 'x' },
    };
    const assist = { fields, unresolved: ['college'], api_key: 'sk-never-send', raw_excerpt: '原始正文', provider: 'deepseek', model: 'deepseek-flash' };
    const raw = JSON.stringify({ v: 2, rows: [[URL_A, '高数提纲.pdf', { assist }]] });
    const payload = `j:${encodeBase64Url(new TextEncoder().encode(raw))}`;
    const result = await decodePrefillPayload(payload, 100);
    expect(result.dropped).toBe(0);
    expect(result.rows[0]!.url).toBe(URL_A);
    expect(result.rows[0]!.assist?.fields.material_type).toEqual({ status: 'suggested', value: 'lecture_notes' });
    expect(result.rows[0]!.assist?.fields.college).toEqual({ status: 'uncertain', candidates: ['信息学院', '数学科学学院'], reason: 'MULTIPLE_COLLEGES' });
    expect(result.rows[0]!.assist?.fields.description).toEqual({ status: 'draft', value: '围绕极限与导数整理的复习提纲。' });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('sk-never-send');
    expect(serialized).not.toContain('原始正文');
    expect(serialized).not.toContain('evil');
  });

  it('v2 未带/带坏草稿仍保留链接标题；AI 不能把“其他”当确定学院或用非法类型', async () => {
    const raw = JSON.stringify({
      v: 2,
      rows: [
        [URL_A, '标题一', { assist: { fields: { material_type: { status: 'suggested', value: 'hacked' }, college: { status: 'suggested', value: '其他' }, description: { status: 'draft', value: '  长度 ' + '字'.repeat(500) } } } }],
        [URL_B, '标题二'],
      ],
    });
    const result = await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]).toEqual({ url: URL_B, title: '标题二' });
    const assist = result.rows[0]!.assist;
    expect(assist?.fields.material_type).toBeUndefined();
    expect(assist?.fields.college).toBeUndefined();
    expect(assist?.fields.description?.value?.length).toBeLessThanOrEqual(250);
    expect(MAX_AI_DESCRIPTION_CHARS).toBe(250);
  });

  it('AI 多行简介保留换行并统一 CRLF/空白；单行字段的换行折叠为空格，课程上限 20 字', async () => {
    const raw = JSON.stringify({
      v: 2,
      rows: [[URL_A, '笔记.pdf', { assist: { fields: {
        title: { status: 'suggested', value: '高等数学\n期末复习' },
        course_name: { status: 'suggested', value: '高等数学' },
        description: { status: 'draft', value: '  资料类型：课堂笔记  \r\n覆盖内容：极限、导数\r\n\r\n\r\n适用：期末复习\t优先  \u0000 ' },
      } } }]],
    });
    const row = (await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100)).rows[0]!;
    expect(row.assist?.fields.description?.value).toBe('资料类型：课堂笔记\n覆盖内容：极限、导数\n\n适用：期末复习 优先');
    expect(row.assist?.fields.title?.value).toBe('高等数学 期末复习');
    const courseOk = '课'.repeat(20);
    const okRaw = JSON.stringify({ v: 2, rows: [[URL_A, '笔记.pdf', { assist: { fields: { course_name: { status: 'suggested', value: courseOk } } } }]] });
    const ok = (await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(okRaw))}`, 100)).rows[0]!;
    expect(ok.assist?.fields.course_name?.value).toBe(courseOk);
    const longRaw = JSON.stringify({ v: 2, rows: [[URL_A, '笔记.pdf', { assist: { fields: { course_name: { status: 'suggested', value: '课'.repeat(21) } } } }]] });
    const tooLong = (await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(longRaw))}`, 100)).rows[0]!;
    expect(tooLong.assist).toBeUndefined();
    expect(MAX_AI_COURSE_CHARS).toBe(20);
  });

  it('学院不确定时最多保留 4 个受控候选供上传者多选或全选', async () => {
    const candidates = ['信息学院', '数学科学学院', '外文学院', '法学院', '经济学院', '管理学院', '医学院', '坏学院'];
    const raw = JSON.stringify({
      v: 2,
      rows: [[URL_A, '跨学院资料.pdf', { assist: { fields: { college: { status: 'uncertain', value: null, candidates, reason: 'MULTIPLE_COLLEGES' } } } }]],
    });
    const result = await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100);
    expect(result.rows[0]!.assist?.fields.college).toEqual({
      status: 'uncertain',
      candidates: candidates.slice(0, 4),
      reason: 'MULTIPLE_COLLEGES',
    });
    expect(MAX_AI_COLLEGE_CANDIDATES).toBe(4);
  });

  it('AI 标题建议是可选白名单字段：旧草稿没有也兼容，合法建议保留，非法建议忽略', async () => {
    const decode = async (fields: Record<string, unknown>) => {
      const raw = JSON.stringify({ v: 2, rows: [[URL_A, '原始文件名.pdf', { assist: { fields } }]] });
      return (await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100)).rows[0]!;
    };
    const okRow = await decode({ title: { status: 'suggested', value: '  线性代数期末复习资料包  ' }, course_name: { status: 'suggested', value: '线性代数' } });
    expect(okRow.assist?.fields.title).toEqual({ status: 'suggested', value: '线性代数期末复习资料包' });
    expect(okRow.assist?.unresolved).not.toContain('title');
    const oneChar = await decode({ title: { status: 'suggested', value: '题' }, course_name: { status: 'suggested', value: '线性代数' } });
    expect(oneChar.assist?.fields.title).toEqual({ status: 'suggested', value: '题' });
    const joined = await decode({ title: { status: 'suggested', value: '高数\n期末 复习' } });
    expect(joined.assist?.fields.title?.value).toBe('高数 期末 复习');
    const legacy = await decode({ course_name: { status: 'suggested', value: '高等数学' } });
    expect(legacy.assist?.fields.title).toBeUndefined();
    for (const bad of ['', '   ', '<script>alert(1)</script>', '题'.repeat(MAX_AI_TITLE_CHARS + 1)]) {
      const row = await decode({ title: { status: 'suggested', value: bad }, course_name: { status: 'suggested', value: '高等数学' } });
      expect(row.assist?.fields.title).toBeUndefined();
      expect(row.assist?.fields.course_name?.value).toBe('高等数学');
    }
    const wrongStatus = await decode({ title: { status: 'uncertain', value: '线性代数复习资料' } });
    expect(wrongStatus.assist?.fields.title).toBeUndefined();
    expect(MAX_AI_TITLE_CHARS).toBe(50);
  });

  it('v1 不接受夹带的第三项草稿；未知版本仍拒绝', async () => {
    const raw = JSON.stringify({ v: 1, rows: [[URL_A, '标题', { assist: { fields: { material_type: { status: 'suggested', value: 'exam_notes' } } } }]] });
    const result = await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100);
    expect(result.rows).toEqual([{ url: URL_A, title: '标题' }]);
    const bad = JSON.stringify({ v: 3, rows: [] });
    await expect(decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(bad))}`, 100)).rejects.toThrow();
  });

  it('v2 解析 AI 标签与 GitHub Release 第一页预览图地址，过滤非白名单值', async () => {
    const raw = JSON.stringify({
      v: 2,
      rows: [[URL_A, '标题', {
        assist: {
          fields: {
            material_type: { status: 'suggested', value: 'lecture_notes' },
            tags: { status: 'suggested', value: [
              '#极限', '极限', '导数', '资料', '<script>', '这是一条明显超过十二个字符限制的标签不应该被保留下来', '期末复习',
              '矩阵', '行列式', '特征值', '概率论', '单', '标'.repeat(13),
            ] },
          },
        },
        preview_url: 'https://github.com/demo/xmu-materials/releases/download/v1/preview-timestamp.jpg',
      }]],
    });
    const result = await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100);
    expect(result.rows[0]!.assist?.tags).toEqual(['极限', '导数', '期末复习', '矩阵', '行列式', '特征值']);
    expect(result.rows[0]!.assist?.tags?.every((t) => [...t].length >= 2 && [...t].length <= MAX_AI_TAG_CHARS)).toBe(true);
    expect(MAX_AI_TAGS).toBe(6);
    expect(MAX_AI_TAG_CHARS).toBe(12);
    expect(result.rows[0]!.preview_url).toBe('https://github.com/demo/xmu-materials/releases/download/v1/preview-timestamp.jpg');
  });

  it('v2 不把非 GitHub Release 预览地址带给上传页', async () => {
    for (const bad of ['javascript:alert(1)', 'https://evil.example/a.jpg', 'https://github.com.evil.example/releases/download/a.jpg', 'https://github.com/demo/repo/raw/a.jpg', 'http://github.com/demo/repo/releases/download/a.jpg']) {
      const raw = JSON.stringify({ v: 2, rows: [[URL_A, '标题', { assist: { fields: { material_type: { status: 'suggested', value: 'lecture_notes' } } }, preview_url: bad }]] });
      const result = await decodePrefillPayload(`j:${encodeBase64Url(new TextEncoder().encode(raw))}`, 100);
      expect(result.rows[0]!.preview_url).toBeUndefined();
      expect(result.rows[0]!.assist?.fields.material_type?.value).toBe('lecture_notes');
    }
  });
});
