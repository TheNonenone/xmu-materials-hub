import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(resolve(process.cwd(), 'web/public/sw.js'), 'utf8');

type AnyListener = (event: any) => void;

function loadWorker(fetchImpl: (req: unknown, init?: unknown) => Promise<Response>, initial?: Record<string, Response>) {
  const listeners = new Map<string, AnyListener>();
  const store = new Map<string, Response>(Object.entries(initial ?? {}));
  const keyOf = (key: unknown) => (typeof key === 'string' ? key : String((key as { url?: string }).url ?? key));
  const cache = {
    put: vi.fn(async (key: unknown, res: Response) => {
      store.set(keyOf(key), res);
    }),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [...new Set(store.keys())]),
    delete: vi.fn(async () => true),
    match: vi.fn(async (key: unknown) => store.get(keyOf(key))),
  };
  const fetchMock = vi.fn(fetchImpl);
  const self = {
    addEventListener: (type: string, fn: AnyListener) => listeners.set(type, fn),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
    location: { origin: 'https://chuangdeng.xyz' },
  };
  runInNewContext(source, { self, caches, fetch: fetchMock, URL, Response, Request, Promise });
  return { listeners, store, cache, caches, fetchMock };
}

function dispatchFetch(worker: ReturnType<typeof loadWorker>, request: Record<string, unknown>): Promise<Response> | undefined {
  let response: Promise<Response> | undefined;
  worker.listeners.get('fetch')?.({
    request,
    respondWith: (p: Promise<Response>) => {
      response = p;
    },
  });
  return response;
}

describe('PWA service worker 不缓存旧数据', () => {
  it('页面导航绕过 HTTP 缓存取最新壳，并升级缓存版本到 v8', async () => {
    const fresh = new Response('<!doctype html><html>fresh shell</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
    const worker = loadWorker(async () => fresh);
    const req = { method: 'GET', mode: 'navigate', url: 'https://chuangdeng.xyz/submit' };
    const res = await dispatchFetch(worker, req)!;
    expect(await res.text()).toContain('fresh shell');
    expect(worker.fetchMock).toHaveBeenCalledTimes(1);
    expect(worker.fetchMock.mock.calls[0]?.[0]).toBe(req);
    expect(worker.fetchMock.mock.calls[0]?.[1]).toEqual({ cache: 'no-store' });
    await vi.waitFor(() => expect(worker.cache.put).toHaveBeenCalled());
    expect(worker.cache.put.mock.calls[0]?.[0]).toBe('/');
    expect(worker.caches.open).toHaveBeenCalledWith('chuandeng-v8');
  });

  it('只有网络失败时才回退到离线缓存壳', async () => {
    const stale = new Response('cached shell for offline', { status: 200 });
    const worker = loadWorker(async () => {
      throw new Error('offline');
    }, { '/': stale });
    const res = await dispatchFetch(worker, {
      method: 'GET',
      mode: 'navigate',
      url: 'https://chuangdeng.xyz/submit',
    })!;
    expect(await res.text()).toBe('cached shell for offline');
    expect(worker.cache.put).not.toHaveBeenCalled();
  });

  it('API 请求完全不经过 service worker 缓存', () => {
    const worker = loadWorker(async () => new Response('{}', { status: 200 }));
    const req = { method: 'GET', mode: 'cors', url: 'https://chuangdeng.xyz/api/public/summary' };
    expect(dispatchFetch(worker, req)).toBeUndefined();
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });
});
