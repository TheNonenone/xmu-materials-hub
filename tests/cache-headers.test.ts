import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../web/src/api';
import { summary } from '../src/api/public';
import { coursePage } from '../src/api/materials';

afterEach(() => vi.unstubAllGlobals());

describe('数据库变化后前端即时可见的缓存策略', () => {
  it('前端 API 请求使用 cache: no-store，绕过浏览器 HTTP 缓存', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ total: 0 }), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await api.get('/api/public/summary');
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe('/api/public/summary');
    expect(call[1].cache).toBe('no-store');
  });

  it('公开聚合摘要返回 no-store，不再公开缓存 60 秒', async () => {
    const stmt = {
      all: async () => ({ results: [] }),
      first: async () => ({ n: 0 }),
    };
    const env = { DB: { prepare: () => stmt } };
    const res = await summary({ env } as unknown as Parameters<typeof summary>[0]);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ total: 0, courses: [], types: [] });
  });

  it('课程页接口返回 no-store，不再公开缓存 30 秒', async () => {
    const course = { code: 'math101', name: '高等数学 A', college: null, aliases: null };
    const stmt = {
      bind() {
        return this;
      },
      async first() {
        return course;
      },
      async all() {
        return { results: [] };
      },
    };
    const env = { DB: { prepare: () => stmt } };
    const res = await coursePage({ env, params: { code: 'math101' } } as unknown as Parameters<typeof coursePage>[0]);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ course, items: [], stats: { count: 0, likes: 0, downloads: 0 } });
  });
});
