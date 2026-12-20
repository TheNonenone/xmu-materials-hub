import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiContext, Env } from '../src/env';
import type { SubmissionListRow } from '../src/db/map';
import type {
  AiScreenCacheResponse,
  AiScreenCacheSaveResponse,
  AiWorkerScreenResponse,
} from '../shared/ai-screening';
import { aiScreenCacheKey, parseAiScreenScope } from '../shared/ai-screen-cache';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  listPublished: vi.fn(),
  rerank: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('../src/auth/guard', () => ({ requireUser: mocks.requireUser }));
vi.mock('../src/lib/rate-limit', () => ({ consume: mocks.consume }));
vi.mock('../src/db/submissions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/db/submissions')>();
  return { ...actual, listPublished: mocks.listPublished };
});
vi.mock('../src/ai/workers-ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/ai/workers-ai')>();
  return { ...actual, rerankWithWorkersAi: mocks.rerank };
});

import { readAiScreenCache, sanitizeAiScreenMatches, writeAiScreenCache } from '../src/ai/screen-cache';
import { getAiScreenCache, saveAiScreenCache, screenWithWorkersAi } from '../src/api/materials';

function submissionRow(overrides: Partial<SubmissionListRow> = {}): SubmissionListRow {
  return {
    id: 'm1',
    submitter_id: 'u-owner',
    status: 'published',
    repo_owner: 'demo',
    repo_name: 'physics-materials',
    tag: 'phys101-2026f-notes-v1',
    asset_id: null,
    asset_name: '大学物理期末复习.pdf',
    asset_size: 123456,
    sha256: 'a'.repeat(64),
    download_url: 'https://github.com/demo/physics-materials/releases/tag/phys101-2026f-notes-v1',
    title: '大学物理 期末复习提纲',
    description: '大学物理期末复习重点。',
    course_code: 'phys101',
    course_name: '大学物理',
    teacher: '张老师',
    term: '2026f',
    material_type: 'lecture_notes',
    quoted_sources: null,
    tags: '["大学物理","期末"]',
    source_type: 'self_authored',
    evidence_url: null,
    license_declared: 0,
    declared_at: 0,
    declared_ip: '0.0.0.0',
    claim_token: null,
    claimed_at: null,
    review_deadline: null,
    needs_arbitration: 0,
    arbitrated_at: null,
    arbitrated_by: null,
    verify_warnings: null,
    verify_mocked: 0,
    verified_at: null,
    content_kind: 'github',
    link_form: 'release',
    source_url: null,
    college: '物理科学与技术学院',
    colleges: '["物理科学与技术学院"]',
    department: null,
    preview_url: null,
    download_count: 3,
    like_count: 2,
    batch_id: null,
    created_at: 1_797_000_000,
    updated_at: 1_797_000_000,
    published_at: 1_797_000_000,
    submitter_github: 'student-demo',
    submitter_name: '小林',
    submitter_avatar: null,
    teacher_authorized: 0,
    ...overrides,
  };
}

interface CacheRow {
  cache_key: string;
  query_text: string;
  scope_json: string;
  matches_json: string;
  total: number;
  eligible: number;
  recalled: number;
  provider: string;
  model: string;
  generated_at: number;
}

/** 仅模拟本功能用到的 D1 语句；SQL 语法另由本地真实 D1 迁移/运行验证。 */
class FakeD1 {
  cache = new Map<string, CacheRow>();
  submissions = new Map<string, SubmissionListRow>();
  statements: Array<{ sql: string; args: unknown[] }> = [];
  failReads = false;
  failWrites = false;

  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const stmt = {
      bind(...values: unknown[]) {
        args = values;
        return stmt;
      },
      async first<T>(): Promise<T | null> {
        db.statements.push({ sql, args });
        if (db.failReads) throw new Error('d1 unavailable');
        if (sql.includes('FROM ai_screen_cache')) {
          const row = db.cache.get(String(args[0]));
          return (row ? { ...row } : null) as T | null;
        }
        return null;
      },
      async all<T>(): Promise<{ results: T[] }> {
        db.statements.push({ sql, args });
        if (db.failReads) throw new Error('d1 unavailable');
        if (sql.includes('FROM submissions s') && sql.includes('s.id IN')) {
          const wanted = args.map(String);
          const rows: SubmissionListRow[] = [];
          for (const id of wanted) {
            const row = db.submissions.get(id);
            if (row && row.status === 'published') rows.push(row);
          }
          return { results: rows as unknown as T[] };
        }
        return { results: [] };
      },
      async run() {
        db.statements.push({ sql, args });
        if (db.failWrites) throw new Error('d1 unavailable');
        if (sql.includes('INSERT INTO ai_screen_cache')) {
          const [
            cache_key,
            query_text,
            scope_json,
            matches_json,
            total,
            eligible,
            recalled,
            provider,
            model,
            generated_at,
          ] = args;
          const row: CacheRow = {
            cache_key: String(cache_key),
            query_text: String(query_text),
            scope_json: String(scope_json),
            matches_json: String(matches_json),
            total: Number(total),
            eligible: Number(eligible),
            recalled: Number(recalled),
            provider: String(provider),
            model: String(model),
            generated_at: Number(generated_at),
          };
          db.cache.set(row.cache_key, row);
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }
}

function envWith(db: FakeD1): Env {
  return { DB: db.asD1(), KV: {} as KVNamespace } as unknown as Env;
}

function apiContext(
  env: Env,
  path: string,
  options: { method?: string; body?: Record<string, unknown> } = {},
): ApiContext {
  const method = options.method ?? 'GET';
  const request = new Request(`https://chuangdeng.xyz${path}`, {
    method,
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return {
    env,
    request,
    url: new URL(request.url),
    ctx: {} as ExecutionContext,
    params: {},
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue({ id: 'u-reader', status: 'active' });
  mocks.consume.mockResolvedValue({ allowed: true, count: 1 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AI 智筛缓存键与输入清洗', () => {
  it('同一目标的全半角、大小写、多余空白归一；硬筛选不同则使用不同键', () => {
    const scope = parseAiScreenScope({ q: '  ＧＲＥ　期末   ', type: 'lecture_notes', form: 'release' });
    expect(scope.q).toBe('GRE 期末');
    expect(scope.type).toBe('lecture_notes');
    expect(scope.form).toBe('release');
    const equivalent = parseAiScreenScope({ q: 'gre 期末', type: ' lecture_notes ', form: 'release' });
    expect(aiScreenCacheKey(equivalent)).toBe(aiScreenCacheKey(scope));

    const otherQuery = parseAiScreenScope({ q: '大物', type: 'lecture_notes', form: 'release' });
    const otherType = parseAiScreenScope({ q: '大物', type: 'exam_notes', form: 'release' });
    const otherForm = parseAiScreenScope({ q: '大物', type: 'lecture_notes', form: 'repo' });
    const unfiltered = parseAiScreenScope({ q: '大物', type: 'unknown', form: 'bogus' });
    expect(new Set([
      aiScreenCacheKey(otherQuery),
      aiScreenCacheKey(otherType),
      aiScreenCacheKey(otherForm),
      aiScreenCacheKey(unfiltered),
    ]).size).toBe(4);
    expect(unfiltered.type).toBe('');
    expect(unfiltered.form).toBe('');
    expect(parseAiScreenScope({ q: '\u200b大物\u0000   期末' }).q).toBe('大物 期末');
    expect(parseAiScreenScope({ q: '   ' }).q).toBe('');
  });

  it('结果只保留 id 与去标签/控制字符、限长的依据，丢重复与非法项', () => {
    const dirty = `<b>${'相关'.repeat(100)}</b>\u200b\u0000`;
    const matches = sanitizeAiScreenMatches([
      { id: 'm1', reason: dirty, item: { title: '客户端伪造快照' }, key: '不应进入' },
      { id: 'm1', reason: '重复' },
      { id: '', reason: '空 id' },
      { id: 'm2', reason: 123 },
      null,
    ]);
    expect(matches).toHaveLength(2);
    expect(matches[0]!.id).toBe('m1');
    expect(matches[0]!.reason.length).toBeLessThanOrEqual(80);
    expect(matches[0]!.reason).not.toMatch(/[<>]|\u200b|\u0000/);
    expect(matches[0]!.reason).toContain('相关');
    expect(matches[1]).toEqual({ id: 'm2', reason: '' });
    expect(Object.keys(matches[0]!).sort()).toEqual(['id', 'reason']);
    expect(sanitizeAiScreenMatches(Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, reason: '相关' })))).toHaveLength(20);
  });
});

describe('D1 共享缓存：最近一次成功结果、跨用户读取与安全降级', () => {
  it('写入后其他用户可读取；同键重筛覆盖为唯一一行，跨通道共享，下架条目不再露出', async () => {
    const db = new FakeD1();
    db.submissions.set('m1', submissionRow());
    db.submissions.set('m2', submissionRow({ id: 'm2', title: '大学物理 期末试卷' }));
    const env = envWith(db);
    const scope = parseAiScreenScope({ q: '大物', type: '', form: '' });
    const firstAt = Math.floor(new Date('2026-12-21T03:45:00+08:00').getTime() / 1000);
    const first = await writeAiScreenCache(env, scope, {
      matches: [{ id: 'm1', reason: '<b>大学物理复习命中</b>' }, { id: 'ghost', reason: '已不存在' }],
      total: 34,
      eligible: 34,
      recalled: 50,
      provider: 'worker-ai',
      model: 'GLM-4.7-Flash',
      generated_at: firstAt,
    });
    expect(first).toBe(true);
    expect(db.cache.size).toBe(1);

    const readByAnotherUser = await readAiScreenCache(env, scope);
    expect(readByAnotherUser).toMatchObject({
      provider: 'worker-ai',
      mode: 'worker_ai_rerank',
      model: 'GLM-4.7-Flash',
      generated_at: firstAt,
      total: 34,
      eligible: 34,
      recalled: 50,
      limit: 80,
    });
    expect(readByAnotherUser!.items.map((x) => x.item.id)).toEqual(['m1']);
    expect(readByAnotherUser!.items[0]!.item.title).toBe('大学物理 期末复习提纲');
    expect(readByAnotherUser!.items[0]!.reason).not.toMatch(/[<>]/);

    // DeepSeek BYOK 的更新结果覆盖同一条 Worker 结果；不保存历史版本。
    const secondAt = firstAt + 300;
    expect(await writeAiScreenCache(env, scope, {
      matches: [{ id: 'm2', reason: '第二轮新依据' }],
      total: 35,
      eligible: 35,
      recalled: 48,
      provider: 'deepseek',
      model: 'deepseek-flash',
      generated_at: secondAt,
    })).toBe(true);
    expect(db.cache.size).toBe(1);
    const latest = await readAiScreenCache(env, scope);
    expect(latest).toMatchObject({
      provider: 'deepseek',
      mode: 'ai_screening',
      model: 'deepseek-flash',
      generated_at: secondAt,
      total: 35,
      recalled: 48,
    });
    expect(latest!.items.map((x) => x.item.id)).toEqual(['m2']);
    expect(latest!.items[0]!.reason).toBe('第二轮新依据');

    // 命中条目后来全部下架/删除：旧缓存不再返回。
    db.submissions.set('m2', submissionRow({ id: 'm2', status: 'pending' }));
    expect(await readAiScreenCache(env, scope)).toBeNull();
    // 筛选不同不复用“无筛选”的结果。
    expect(await readAiScreenCache(env, parseAiScreenScope({ q: '大物', type: 'exam_notes' }))).toBeNull();
  });

  it('合法的空结果也缓存；D1 读/写失败只返回 null/false 并记安全日志，不泄露查询内容', async () => {
    const db = new FakeD1();
    const env = envWith(db);
    const scope = parseAiScreenScope({ q: '冷门课程' });
    expect(await writeAiScreenCache(env, scope, {
      matches: [],
      total: 0,
      eligible: 0,
      recalled: 0,
      provider: 'worker-ai',
      model: 'GLM-4.7-Flash',
      generated_at: 1_797_000_100,
    })).toBe(true);
    const empty = await readAiScreenCache(env, scope);
    expect(empty).not.toBeNull();
    expect(empty!.items).toEqual([]);
    expect(empty!.total).toBe(0);

    const logs: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logs.push(args);
    });
    db.failWrites = true;
    expect(await writeAiScreenCache(env, scope, {
      matches: [],
      total: 0,
      eligible: 0,
      recalled: 0,
      provider: 'worker-ai',
      model: 'GLM-4.7-Flash',
      generated_at: 1_797_000_200,
    })).toBe(false);
    db.failWrites = false;
    db.failReads = true;
    expect(await readAiScreenCache(env, scope)).toBeNull();
    expect(logs.flat().join(' ')).not.toContain('冷门课程');
  });
});

describe('AI 智筛 API：缓存优先、显式重筛、BYOK 回存校验', () => {
  it('Worker AI 默认先读共享缓存且不扣次数；显式 refresh:true 才重新精排并覆盖', async () => {
    const db = new FakeD1();
    const row = submissionRow();
    db.submissions.set(row.id, row);
    const env = envWith(db);
    mocks.listPublished.mockResolvedValue({ items: [row], total: 1 });
    mocks.rerank
      .mockResolvedValueOnce([{ ref: 'c1', reason: '第一轮:物理复习命中' }])
      .mockResolvedValueOnce([{ ref: 'c1', reason: '第二轮:重新精排的新依据' }]);

    const firstRes = await screenWithWorkersAi(apiContext(env, '/api/materials/ai-screen', {
      method: 'POST',
      body: { q: '　大物　', type: '', form: '' },
    }));
    expect(firstRes.status).toBe(200);
    const first = await firstRes.json() as AiWorkerScreenResponse;
    expect(first).toMatchObject({
      provider: 'worker-ai',
      mode: 'worker_ai_rerank',
      model: 'GLM-4.7-Flash',
      total: 1,
      eligible: 1,
      recalled: 1,
      cached: false,
    });
    expect(first.generated_at).toBeGreaterThan(1_700_000_000);
    expect(first.items.map((x) => [x.item.id, x.reason])).toEqual([['m1', '第一轮:物理复习命中']]);
    expect(mocks.consume).toHaveBeenCalledTimes(1);
    expect(mocks.rerank).toHaveBeenCalledTimes(1);
    expect(mocks.listPublished).toHaveBeenCalledTimes(1);
    expect(db.cache.size).toBe(1);
    const storedFirst = [...db.cache.values()][0]!;
    expect(storedFirst.query_text).toBe('大物');
    expect(storedFirst.generated_at).toBe(first.generated_at);

    // 另一个用户/同一查询：直接返回保存结果，不消耗 Worker AI 次数、不召回、不精排。
    mocks.requireUser.mockResolvedValue({ id: 'u-second', status: 'active' });
    const hitRes = await screenWithWorkersAi(apiContext(env, '/api/materials/ai-screen', {
      method: 'POST',
      body: { q: '大物', type: '', form: '' },
    }));
    const hit = await hitRes.json() as AiWorkerScreenResponse;
    expect(hit).toMatchObject({ cached: true, generated_at: first.generated_at, provider: 'worker-ai' });
    expect(hit.items.map((x) => x.reason)).toEqual(['第一轮:物理复习命中']);
    expect(mocks.consume).toHaveBeenCalledTimes(1);
    expect(mocks.rerank).toHaveBeenCalledTimes(1);
    expect(mocks.listPublished).toHaveBeenCalledTimes(1);

    // B 明确决定重新筛选：只覆盖同一键，旧依据被新结果替换；仍只有一行。
    const freshRes = await screenWithWorkersAi(apiContext(env, '/api/materials/ai-screen', {
      method: 'POST',
      body: { q: '大物', type: '', form: '', refresh: true },
    }));
    const fresh = await freshRes.json() as AiWorkerScreenResponse;
    expect(fresh).toMatchObject({ cached: false, provider: 'worker-ai' });
    expect(fresh.items.map((x) => x.reason)).toEqual(['第二轮:重新精排的新依据']);
    expect(mocks.consume).toHaveBeenCalledTimes(2);
    expect(mocks.rerank).toHaveBeenCalledTimes(2);
    expect(db.cache.size).toBe(1);
    const storedFresh = [...db.cache.values()][0]!;
    expect(storedFresh.generated_at).toBe(fresh.generated_at);
    expect(storedFresh.matches_json).toContain('第二轮:重新精排的新依据');
    expect(storedFresh.matches_json).not.toContain('第一轮');
    const readFresh = await readAiScreenCache(env, parseAiScreenScope({ q: '大物' }));
    expect(readFresh!.items[0]!.reason).toBe('第二轮:重新精排的新依据');
  });

  it('BYOK 回存只接受已发布资料的 id/理由：忽略伪造快照与未发布项，服务端写来源/时间，GET 可共享读取', async () => {
    const db = new FakeD1();
    db.submissions.set('m1', submissionRow());
    db.submissions.set('m2', submissionRow({ id: 'm2', status: 'pending', title: '尚未发布，不应进入缓存' }));
    const env = envWith(db);
    const saveRes = await saveAiScreenCache(apiContext(env, '/api/materials/ai-screen/cache', {
      method: 'POST',
      body: {
        q: '大物',
        type: '',
        form: '',
        items: [
          { id: 'm1', reason: '<b>相关</b>\u200b', title: '伪造标题', item: { title: '伪造快照' } },
          { id: 'm2', reason: '未发布，应忽略' },
          { id: 'missing', reason: '不存在' },
          { id: 'm1', reason: '重复应忽略' },
        ],
        total: 34,
        eligible: 35,
        recalled: 999,
        provider: 'worker-ai',
        model: 'evil-model',
        generated_at: 1,
        apiKey: 'sk-client-secret-never-store',
      },
    }));
    expect(saveRes.status).toBe(200);
    const saved = await saveRes.json() as AiScreenCacheSaveResponse;
    expect(saved.result).toMatchObject({
      provider: 'deepseek',
      model: 'deepseek-flash',
      mode: 'ai_screening',
      total: 34,
      eligible: 35,
      recalled: 80,
      limit: 80,
    });
    expect(saved.result.generated_at).toBeGreaterThan(1_700_000_000);
    expect(saved.result.items).toHaveLength(1);
    expect(saved.result.items[0]!.item.id).toBe('m1');
    expect(saved.result.items[0]!.item.title).toBe('大学物理 期末复习提纲');
    expect(saved.result.items[0]!.reason).not.toMatch(/[<>]|\u200b/);
    expect(saved.result.items[0]!.reason).toContain('相关');
    expect(db.cache.size).toBe(1);
    const stored = [...db.cache.values()][0]!;
    expect(stored.provider).toBe('deepseek');
    expect(stored.model).toBe('deepseek-flash');
    expect(stored.generated_at).toBe(saved.result.generated_at);
    expect(stored.matches_json).not.toContain('伪造');
    expect(stored.matches_json).not.toContain('sk-client-secret');
    expect(stored.matches_json).not.toContain('m2');

    // 另一位已登录用户只读查询；全角/大小写/空白规范化后仍命中同一键。
    mocks.requireUser.mockResolvedValue({ id: 'u-b', status: 'active' });
    const getRes = await getAiScreenCache(apiContext(
      env,
      `/api/materials/ai-screen/cache?q=${encodeURIComponent('  大物  ')}&type=&form=`,
    ));
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json() as AiScreenCacheResponse;
    expect(fetched.result).toMatchObject({
      provider: 'deepseek',
      generated_at: saved.result.generated_at,
      total: 34,
    });
    expect(fetched.result!.items.map((x) => x.item.id)).toEqual(['m1']);
    expect(mocks.listPublished).not.toHaveBeenCalled();

    // 合法空结果覆盖旧的命中：同一键仍然只有一行，读取返回空数组而不是旧结果。
    const emptyRes = await saveAiScreenCache(apiContext(env, '/api/materials/ai-screen/cache', {
      method: 'POST',
      body: { q: '大物', type: '', form: '', items: [], total: 34, eligible: 35, recalled: 0 },
    }));
    expect(emptyRes.status).toBe(200);
    expect(db.cache.size).toBe(1);
    const afterEmpty = await readAiScreenCache(env, parseAiScreenScope({ q: '大物' }));
    expect(afterEmpty!.items).toEqual([]);
    expect(afterEmpty!.generated_at).toBeGreaterThanOrEqual(saved.result.generated_at);
  });

  it('缺失查询、伪造结构/仅未发布项/超限条目都拒绝，不写坏全局缓存', async () => {
    const db = new FakeD1();
    db.submissions.set('m1', submissionRow());
    db.submissions.set('m2', submissionRow({ id: 'm2', status: 'pending' }));
    const env = envWith(db);
    const save = (body: Record<string, unknown>) => saveAiScreenCache(apiContext(env, '/api/materials/ai-screen/cache', {
      method: 'POST',
      body,
    }));
    await expect(save({ q: '  ', items: [] })).rejects.toMatchObject({ status: 400 });
    await expect(save({ q: '大物', items: 'bad' })).rejects.toMatchObject({ status: 400 });
    await expect(save({ q: '大物', items: [{ id: 'm2', reason: '未发布' }] })).rejects.toMatchObject({ status: 400 });
    await expect(save({ q: '大物', items: [{ title: '没有 id' }] })).rejects.toMatchObject({ status: 400 });
    await expect(save({
      q: '大物',
      items: Array.from({ length: 21 }, (_, i) => ({ id: i === 0 ? 'm1' : `x${i}`, reason: '相关' })),
    })).rejects.toMatchObject({ status: 400 });
    expect(db.cache.size).toBe(0);
    await expect(getAiScreenCache(apiContext(env, '/api/materials/ai-screen/cache?q='))).rejects.toMatchObject({ status: 400 });
  });
});
