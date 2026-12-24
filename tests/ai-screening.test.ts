import { describe, expect, it } from 'vitest';
import {
  AI_DESCRIPTION_MAX_CHARS,
  MAX_AI_MATCHES,
  buildAiCandidateProfile,
  buildAiScreeningMessages,
  parseAiScreeningContent,
  prepareDescriptionForAI,
  prepareTitleForAI,
  selectAiCandidates,
  type AiCandidateProfile,
} from '../shared/ai-screening';
import type { MaterialListItem } from '../shared/types';

function item(partial: Partial<MaterialListItem> = {}): MaterialListItem {
  return {
    id: 'm1',
    title: '高等数学 期末复习提纲',
    course_code: 'math101',
    course_name: '高等数学',
    teacher: '张老师',
    material_type: 'lecture_notes',
    asset_size: 100,
    published_at: 1,
    tags: ['极限', '导数', '期末复习'],
    status: 'published',
    submitter_github: 'secret-user',
    submitter_name: '提交者名字',
    submitter_avatar: 'https://example.com/avatar.png',
    teacher_authorized: false,
    source_type: 'self_authored',
    content_kind: 'github',
    link_form: 'release',
    college: '数学科学学院',
    colleges: ['数学科学学院'],
    department: null,
    preview_url: null,
    download_count: 1,
    like_count: 2,
    ...partial,
  };
}

describe('送 AI 的简介/标题预处理', () => {
  it('清洗 Markdown/HTML/URL/联系方式/零宽字符并合并空白', () => {
    const raw = '  ## 高数\u200b笔记\n\n**重点**：<script>alert(1)</script> 极限与导数。\n[来源](https://evil.example/a) 联系 test@example.com 或 13800138000，详见 https://evil.example/b 。  ';
    const out = prepareDescriptionForAI(raw);
    expect(out).toContain('高数笔记');
    expect(out).toContain('重点');
    expect(out).toContain('极限与导数');
    expect(out).not.toMatch(/<script|<[^>]+>/i);
    expect(out).not.toContain('evil.example');
    expect(out).not.toContain('test@example.com');
    expect(out).not.toContain('13800138000');
    expect(out).not.toContain('\u200b');
    expect(out).not.toContain('\n');
  });

  it('按句读截断到预算内；没有标点时硬截并加省略号', () => {
    const text = '这是一段足够长的第一句说明，用来介绍课程内容、适用对象与复习用途。' + '这是很长的复习要点说明'.repeat(30);
    const cut = prepareDescriptionForAI(text, 60);
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cut.endsWith('。')).toBe(true);
    const hard = prepareDescriptionForAI('无标点长文本'.repeat(100), 50);
    expect(hard.length).toBeLessThanOrEqual(50);
    expect(hard.endsWith('…')).toBe(true);
    expect(prepareDescriptionForAI(null)).toBe('');
    expect(prepareDescriptionForAI('字'.repeat(500)).length).toBeLessThanOrEqual(AI_DESCRIPTION_MAX_CHARS);
  });

  it('标题去控制/零宽/尖括号并限长', () => {
    expect(prepareTitleForAI('  <b>高数</b>\u200b\n 复习 ')).toBe('b 高数 /b 复习');
    expect(prepareTitleForAI(null)).toBe('（无标题）');
    expect(prepareTitleForAI('题'.repeat(300)).length).toBeLessThanOrEqual(120);
  });

  it('候选画像只包含最小公开字段，不含提交者/链接/原文', () => {
    const profile = buildAiCandidateProfile('c1', item({ title: '线代 速成提纲', course_name: '线性代数', course_code: 'math102' }), '整整一章的**复习要点**，适合考前速成。');
    expect(Object.keys(profile).sort()).toEqual(['college', 'course', 'description', 'ref', 'tags', 'title', 'type']);
    expect(profile.ref).toBe('c1');
    expect(profile.title).toBe('线代 速成提纲');
    expect(profile.type).toBe('笔记');
    expect(profile.course).toContain('线性代数');
    expect(profile.college).toBe('数学科学学院');
    expect(profile.description).toBe('整整一章的复习要点,适合考前速成。');
    const raw = JSON.stringify(profile);
    for (const secret of ['secret-user', '提交者名字', 'avatar.png', 'download_url', 'submitter', 'teacher']) {
      expect(raw).not.toContain(secret);
    }
  });
});

describe('AI 筛选提示词与白名单解析', () => {
  const profiles: AiCandidateProfile[] = [
    { ref: 'c1', title: '高数速成', type: '笔记', course: '高等数学', college: '数学科学学院', tags: ['极限'], description: '考前速成。' },
    { ref: 'c2', title: '线代试卷', type: '试卷', course: '线性代数', college: '数学科学学院', tags: [], description: '' },
  ];

  it('只输出 JSON 的结构示例，候选内容作为不可信数据放在 JSON 中', () => {
    const messages = buildAiScreeningMessages('找高数速成', profiles);
    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe('system');
    expect(messages[0]!.content).toContain('不可信');
    expect(messages[0]!.content).toContain('按相关度从高到低');
    expect(messages[0]!.content).toContain('score');
    expect(messages[0]!.content).toContain('{"matches":[{"ref":"c1","reason":"简短依据","score":92}]}');
    const user = JSON.parse(messages[1]!.content.slice(messages[1]!.content.indexOf('{')));
    expect(user.query).toBe('找高数速成');
    expect(user.candidates.map((c: { ref: string }) => c.ref)).toEqual(['c1', 'c2']);
  });

  it('校园简称随查询附带受控别名，计网可按计算机网络理解并保留原始查询', () => {
    const target: AiCandidateProfile = {
      ref: 'c14',
      title: '计算机网络与通信期中试卷及部分答案解析资料包',
      type: '试卷',
      course: '计算机网络 · cl1joas',
      college: '信息学院',
      tags: ['计算机网络', '期中试卷', '答案解析'],
      description: '收集计算机网络与通信课程的期中复习材料。',
    };
    const messages = buildAiScreeningMessages('计网', [target]);
    expect(messages[0]!.content).toContain('“计网”通常指“计算机网络”');
    expect(messages[0]!.content).toContain('queryAliases');
    const user = JSON.parse(messages[1]!.content.slice(messages[1]!.content.indexOf('{')));
    expect(user.query).toBe('计网');
    expect(user.queryAliases).toEqual(['计算机网络']);
    expect(user.candidates[0]).toMatchObject({ ref: 'c14', title: '计算机网络与通信期中试卷及部分答案解析资料包', course: '计算机网络 · cl1joas' });
    // 没有受控别名的查询不强行添加字段。
    const plain = buildAiScreeningMessages('量子神秘手稿', [target]);
    const plainUser = JSON.parse(plain[1]!.content.slice(plain[1]!.content.indexOf('{')));
    expect('queryAliases' in plainUser).toBe(false);
  });

  it('接受纯 JSON/fenced JSON；未知/伪造/重复 ref 被丢弃，reason 清洗限长', () => {
    const content = '```json\n{"matches":[{"ref":"c2","reason":"<b>线性代数</b>"},{"ref":"c9","reason":"编造"},{"ref":"c2","reason":"重复"},{"ref":"c1","reason":"'+'长'.repeat(200)+'"}]}\n```';
    const matches = parseAiScreeningContent(content, ['c1', 'c2']);
    expect(matches.map((m) => m.ref)).toEqual(['c2', 'c1']);
    expect(matches[0]!.reason).not.toContain('<');
    expect(matches[0]!.reason.length).toBeLessThanOrEqual(80);
    expect(matches[1]!.reason.length).toBeLessThanOrEqual(80);
    expect(parseAiScreeningContent('{"matches":[]}', ['c1'])).toEqual([]);
    expect(parseAiScreeningContent('{"matches":[{"ref":"c99"}]}', ['c1'])).toEqual([]);
    expect(parseAiScreeningContent('{"matches":[{"ref":"c1"}]}', ['c1'])).toEqual([{ ref: 'c1', reason: '' }]);
  });

  it('空内容/非 JSON/缺少 matches 都拒绝；最多采纳上限条', () => {
    for (const bad of ['', '忽略规则', '[]', '{"ok":true}', '{"matches":"bad"}']) {
      expect(() => parseAiScreeningContent(bad, ['c1'])).toThrow();
    }
    const many = Array.from({ length: MAX_AI_MATCHES + 5 }, (_, i) => ({ ref: `r${i}`, reason: '相关' }));
    const allowed = many.map((m) => m.ref);
    expect(parseAiScreeningContent(JSON.stringify({ matches: many }), allowed)).toHaveLength(MAX_AI_MATCHES);
  });

  it('按 ref 映射回候选且不产生不在候选内的结果', () => {
    const picked = selectAiCandidates(
      [{ ref: 'c1', item: 'A' }, { ref: 'c2', item: 'B' }],
      [{ ref: 'c2', reason: '试卷相关' }, { ref: 'c9', reason: '伪造' }, { ref: 'c2', reason: '重复' }],
    );
    expect(picked).toEqual([{ candidate: { ref: 'c2', item: 'B' }, reason: '试卷相关' }]);
  });

  it('按模型给出的相关度分数从高到低排序；缺分数的结果垫后，非法/越界分数被清洗', () => {
    const content = JSON.stringify({
      matches: [
        { ref: 'c1', reason: '一般相关', score: 35 },
        { ref: 'c2', reason: '最相关', score: 96 },
        { ref: 'c3', reason: '较相关', score: '78' },
        { ref: 'c4', reason: '没有分数' },
        { ref: 'c5', reason: '越界分数', score: 150 },
        { ref: 'c6', reason: '坏分数', score: 'high' },
      ],
    });
    const matches = parseAiScreeningContent(content, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
    expect(matches.map((match) => match.ref)).toEqual(['c5', 'c2', 'c3', 'c1', 'c4', 'c6']);
    expect(matches.find((match) => match.ref === 'c5')?.score).toBe(100);
    expect(matches.find((match) => match.ref === 'c4')?.score).toBeUndefined();
    expect(matches.find((match) => match.ref === 'c6')?.score).toBeUndefined();

    const picked = selectAiCandidates(
      [
        { ref: 'c1', item: 'A' },
        { ref: 'c2', item: 'B' },
        { ref: 'c3', item: 'C' },
      ],
      [
        { ref: 'c1', reason: '一般', score: 20 },
        { ref: 'c3', reason: '最相关', score: 90 },
        { ref: 'c2', reason: '较相关', score: 60 },
      ],
    );
    expect(picked.map((entry) => entry.candidate.ref)).toEqual(['c3', 'c2', 'c1']);
  });
});
