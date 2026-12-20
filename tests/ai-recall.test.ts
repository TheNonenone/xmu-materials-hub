import { describe, expect, it } from 'vitest';
import {
  buildEmbeddingText,
  cosineSimilarity,
  decodeEmbeddingVector,
  encodeEmbeddingVector,
  fuseRecallCandidates,
  lexicalQueryTerms,
  rankSemanticCandidates,
} from '../shared/ai-recall';
import type { MaterialListItem } from '../shared/types';

type Row = { id: string; published_at: number };

const rows: Row[] = Array.from({ length: 120 }, (_, i) => ({ id: `doc-${i}`, published_at: 10_000 - i }));

describe('多路召回的查询词与融合', () => {
  it('原查询与按空格/标点拆出的词都参与字面路，并去重', () => {
    expect(lexicalQueryTerms('计网 期末')).toEqual(['计网 期末', '计网', '期末']);
    expect(lexicalQueryTerms('高数,期末;高数')).toEqual(['高数,期末;高数', '高数', '期末']);
    expect(lexicalQueryTerms(' x ')).toEqual(['x']);
    expect(lexicalQueryTerms('   ')).toEqual([]);
  });

  it('全库不超过上限时全部进入精排，字面不沾边的条目也不丢', () => {
    const small = rows.slice(0, 12);
    expect(fuseRecallCandidates(small, { lexical: [small[10]!], alias: [], semantic: [] }, 12)).toHaveLength(12);
  });

  it('不再只取最新：120 份资料时较早的语义相近资料仍可被召回送审', () => {
    const oldSemantic = [...rows].reverse();
    const picked = fuseRecallCandidates(rows, { lexical: [], alias: [], semantic: oldSemantic }, 80);
    expect(picked).toHaveLength(80);
    expect(new Set(picked.map((x) => x.id)).size).toBe(80);
    // 最旧的一份排在语义路第一位，必须进入精排；不会被“最新 80 份”挤掉。
    expect(picked.some((x) => x.id === 'doc-119')).toBe(true);
    expect(picked.some((x) => x.id === 'doc-0')).toBe(false);
  });

  it('字面/别名路靠前命中即使不在语义路前列也会被保留，三路合并且不重复', () => {
    const semantic = rows.slice(0, 100);
    const oldLexical = rows[119]!;
    const oldAlias = rows[118]!;
    const picked = fuseRecallCandidates(
      rows,
      { lexical: [oldLexical], alias: [oldAlias], semantic },
      80,
    );
    expect(picked).toHaveLength(80);
    expect(picked.some((x) => x.id === oldLexical.id)).toBe(true);
    expect(picked.some((x) => x.id === oldAlias.id)).toBe(true);
    expect(new Set(picked.map((x) => x.id)).size).toBe(80);
  });

  it('语义路缺席且字面路命中不足时，才按较新的资料补足', () => {
    const picked = fuseRecallCandidates(rows, { lexical: [rows[50]!], alias: [], semantic: [] }, 10);
    expect(picked).toHaveLength(10);
    expect(picked[0]!.id).toBe('doc-50');
    expect(picked.slice(1).map((x) => x.id)).toEqual(rows.slice(0, 9).map((x) => x.id));
  });
});

describe('语义向量工具', () => {
  it('按余弦相似度选出语义更接近的旧资料，负/零相似度不进入', () => {
    const vectors = new Map<string, Float32Array>([
      ['new-unrelated', Float32Array.from([0, 1])],
      ['old-related', Float32Array.from([1, 0])],
      ['negative', Float32Array.from([-1, 0])],
    ]);
    const ranked = rankSemanticCandidates(
      [
        { id: 'new-unrelated', published_at: 100 },
        { id: 'old-related', published_at: 1 },
        { id: 'negative', published_at: 200 },
        { id: 'not-indexed', published_at: 300 },
      ],
      vectors,
      Float32Array.from([2, 0]),
    );
    expect(ranked.map((r) => r.id)).toEqual(['old-related']);
    expect(cosineSimilarity(Float32Array.from([1, 0]), Float32Array.from([0, 1]))).toBe(0);
  });

  it('向量编码可无损往返并保持余弦；损坏数据返回 null', () => {
    const original = Float32Array.from([0.1, -0.25, 0.75, 1]);
    const decoded = decodeEmbeddingVector(encodeEmbeddingVector(original))!;
    expect(Array.from(decoded).map((n) => Number(n.toFixed(5)))).toEqual(Array.from(original).map((n) => Number(n.toFixed(5))));
    expect(cosineSimilarity(original, decoded)).toBeGreaterThan(0.9999);
    expect(decodeEmbeddingVector('not-base64!')).toBeNull();
    expect(decodeEmbeddingVector('')).toBeNull();
  });

  it('文档向量文本只含清洗后的公开画像，不带原文链接、联系方式、提交者身份', () => {
    const item: MaterialListItem = {
      id: 'm1', title: '高等数学 期末复习提纲', course_code: 'math101', course_name: '高等数学', teacher: '张老师',
      material_type: 'lecture_notes', asset_size: 100, published_at: 1, tags: ['极限', '期末复习'], status: 'published',
      submitter_github: 'secret-user', submitter_name: '提交者名字', submitter_avatar: 'https://example.com/a.png',
      teacher_authorized: false, source_type: 'self_authored', content_kind: 'github', link_form: 'release',
      college: '数学科学学院', colleges: ['数学科学学院'], department: null, preview_url: null, download_count: 1, like_count: 2,
    };
    const text = buildEmbeddingText(item, '**极限与导数**速成 https://evil.example/x 联系 test@example.com 或 13800138000。');
    expect(text).toContain('标题：高等数学 期末复习提纲');
    expect(text).toContain('课程：高等数学 · math101');
    expect(text).toContain('标签：极限、期末复习');
    expect(text).toContain('极限与导数');
    for (const secret of ['secret-user', '提交者名字', 'evil.example', 'test@example.com', '13800138000', 'https://']) {
      expect(text).not.toContain(secret);
    }
  });
});
