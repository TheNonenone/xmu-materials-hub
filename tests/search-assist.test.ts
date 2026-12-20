import { describe, expect, it } from 'vitest';
import {
  curatedAliasTerms,
  normalizeSearchText,
  pickAiCandidateRows,
  rankRelatedCandidates,
  type RelatedCandidate,
} from '../shared/search-assist';

describe('P0 检索基础：受控别名与规范化', () => {
  it('规范化全半角、大小写和空白', () => {
    expect(normalizeSearchText('  高等数学　Ａ  ')).toBe('高等数学 a');
  });

  it('校园常见简称扩展到受控写法', () => {
    expect(curatedAliasTerms('高数 期末')).toEqual(expect.arrayContaining(['高等数学']));
    expect(curatedAliasTerms('线代')).toEqual(expect.arrayContaining(['线性代数']));
    expect(curatedAliasTerms('概统')).toEqual(expect.arrayContaining(['概率统计', '概率论与数理统计']));
    expect(curatedAliasTerms('计网')).toEqual(['计算机网络']);
  });
  it('反向也能从全称找到简称，且不包含原查询', () => {
    const terms = curatedAliasTerms('高等数学');
    expect(terms).toContain('高数');
    expect(terms).not.toContain('高等数学');
  });
  it('英文短别名 OS 按词边界匹配，不误伤 position', () => {
    expect(curatedAliasTerms('position')).toEqual([]);
    expect(curatedAliasTerms('OS 复习')).toEqual(['操作系统']);
  });
  it('不认识的词不凭空扩展', () => {
    expect(curatedAliasTerms('量子神秘手稿')).toEqual([]);
    expect(curatedAliasTerms('   ')).toEqual([]);
  });
});

function candidate(partial: Partial<RelatedCandidate>): RelatedCandidate {
  return {
    id: 'id',
    title: '资料',
    course_code: 'g0001',
    course_name: '课程',
    teacher: null,
    tags: '[]',
    college: null,
    department: null,
    description: null,
    published_at: 1,
    ...partial,
  };
}

describe('受控别名补充的确定性字面排序', () => {
  it('标题/课程命中高于仅简介命中，且不返回零分项', () => {
    const rows = [
      candidate({ id: 'desc', title: '随手记', description: '包含高等数学的内容' }),
      candidate({ id: 'title', title: '高等数学期末复习提纲', description: null }),
      candidate({ id: 'none', title: '英语听力', description: '无关' }),
    ];
    const ranked = rankRelatedCandidates(rows, ['高等数学']);
    expect(ranked.map((x) => x.row.id)).toEqual(['title', 'desc']);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });
  it('多词覆盖更广的条目得分更高，同分按发表时间新旧', () => {
    const rows = [
      candidate({ id: 'old', title: '高等数学 笔记', published_at: 10 }),
      candidate({ id: 'new', title: '高等数学 笔记', published_at: 20 }),
      candidate({ id: 'both', title: '高等数学 期末复习', published_at: 1 }),
    ];
    const ranked = rankRelatedCandidates(rows, ['高等数学', '期末复习']);
    expect(ranked.map((x) => x.row.id)).toEqual(['both', 'new', 'old']);
  });
  it('没有任何词就没有补充结果', () => {
    expect(rankRelatedCandidates([candidate({})], [])).toEqual([]);
  });
});

describe('AI 筛选前的确定性候选选择', () => {
  it('候选不超过上限时全部保留，不丢掉字面不命中的语义候选', () => {
    const rows = [
      candidate({ id: 'a', title: '线性代数 速成提纲' }),
      candidate({ id: 'b', title: '概率论 复习重点' }),
      candidate({ id: 'c', title: '随手记', description: '复习计划' }),
    ];
    expect(pickAiCandidateRows(rows, '帮我找考前速成的线代资料', 10).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('候选过多时先用原查询/受控别名相关的，再用较新的其余资料补足且不重复', () => {
    const rows = [
      candidate({ id: 'new-unrelated', title: '大学英语听力', published_at: 100 }),
      candidate({ id: 'old-unrelated', title: '体育选课', published_at: 90 }),
      candidate({ id: 'lexical', title: '线性代数 期末真题', published_at: 1 }),
      candidate({ id: 'desc', title: '复习方法', description: '线性代数重点', published_at: 2 }),
    ];
    const picked = pickAiCandidateRows(rows, '线代 怎么复习', 3);
    expect(picked.map((r) => r.id)).toEqual(['lexical', 'desc', 'new-unrelated']);
    expect(new Set(picked.map((r) => r.id)).size).toBe(picked.length);
    expect(pickAiCandidateRows(rows, 'x', 2)).toHaveLength(2);
  });
});
