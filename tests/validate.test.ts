import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyRelease, type VerifyInput } from '../src/github/validate';
import type { Env } from '../src/env';

const SHA = 'a'.repeat(64);

function makeKV(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    KV: makeKV(),
    ASSETS: {} as Fetcher,
    GITHUB_PAT: 'test-pat',
    ENVIRONMENT: 'development',
    ...overrides,
  } as Env;
}

interface RouteSpec {
  status: number;
  body?: unknown;
}

function stubFetch(routes: (url: URL) => RouteSpec | null): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(raw);
      const spec = routes(url);
      if (!spec) throw new Error(`unexpected fetch: ${url.pathname}`);
      return new Response(spec.body === undefined ? null : JSON.stringify(spec.body), {
        status: spec.status,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
}

const input: VerifyInput = {
  repoOwner: 'alice',
  repoName: 'xmu-materials',
  tag: 'math101-2024f-notes-v1',
  assetName: 'math101-2024f-notes-final.pdf',
  assetSize: 1024,
  sha256: SHA,
};

function releaseBody(assetOverrides: Record<string, unknown> = {}, releaseOverrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    tag_name: input.tag,
    html_url: `https://github.com/${input.repoOwner}/${input.repoName}/releases/tag/${input.tag}`,
    draft: false,
    prerelease: false,
    assets: [
      {
        id: 10,
        name: input.assetName,
        size: input.assetSize,
        digest: `sha256:${SHA}`,
        ...assetOverrides,
      },
    ],
    ...releaseOverrides,
  };
}

function repoBody(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    full_name: `${input.repoOwner}/${input.repoName}`,
    default_branch: 'main',
    fork: false,
    private: false,
    html_url: `https://github.com/${input.repoOwner}/${input.repoName}`,
    ...overrides,
  };
}

/** 每个用例用不同的 owner/repo，避免 KV 与单飞缓存串味 */
function routeFor(opts: { release?: RouteSpec | null; repo?: RouteSpec | null }) {
  return (url: URL): RouteSpec | null => {
    if (/\/releases\/tags\//.test(url.pathname)) return opts.release ?? null;
    if (/^\/repos\/[^/]+\/[^/]+$/.test(url.pathname)) return opts.repo ?? null;
    return null;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitHub 校验 (DESIGN §6)', () => {
  it('全部匹配 → 通过，带 digest', async () => {
    stubFetch(routeFor({ release: { status: 200, body: releaseBody() }, repo: { status: 200, body: repoBody() } }));
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.ok).toBe(true);
    expect(res.asset?.digest).toBe(`sha256:${SHA}`);
    expect(res.warnings).toEqual([]);
  });

  it('Release 不存在 → RELEASE_NOT_FOUND', async () => {
    stubFetch(routeFor({ release: { status: 404 }, repo: { status: 200, body: repoBody() } }));
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('RELEASE_NOT_FOUND');
    expect(res.message).toContain('Publish release');
  });

  it('仓库不存在 → REPO_NOT_FOUND（而不是含糊的失败）', async () => {
    stubFetch(routeFor({ release: { status: 404 }, repo: { status: 404 } }));
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('REPO_NOT_FOUND');
  });

  it('草稿 Release → RELEASE_NOT_FOUND', async () => {
    stubFetch(
      routeFor({ release: { status: 200, body: releaseBody({}, { draft: true }) }, repo: { status: 200, body: repoBody() } }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('RELEASE_NOT_FOUND');
    expect(res.message).toMatch(/草稿/);
  });

  it('没有附件 → NO_ASSETS', async () => {
    stubFetch(
      routeFor({ release: { status: 200, body: releaseBody({}, { assets: [] }) }, repo: { status: 200, body: repoBody() } }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('NO_ASSETS');
  });

  it('大小不一致 → SIZE_MISMATCH（拒绝）', async () => {
    stubFetch(
      routeFor({
        release: { status: 200, body: releaseBody({ size: 2048 }) },
        repo: { status: 200, body: repoBody() },
      }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('SIZE_MISMATCH');
  });

  it('哈希不一致 → DIGEST_MISMATCH（拒绝）', async () => {
    stubFetch(
      routeFor({
        release: { status: 200, body: releaseBody({ digest: `sha256:${'b'.repeat(64)}` }) },
        repo: { status: 200, body: repoBody() },
      }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('DIGEST_MISMATCH');
  });

  it('拿不到 digest → 通过但带警告', async () => {
    stubFetch(
      routeFor({
        release: { status: 200, body: releaseBody({ digest: null }) },
        repo: { status: 200, body: repoBody() },
      }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.ok).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('DIGEST_UNAVAILABLE');
  });

  it('资产名不一致 → 警告放行', async () => {
    stubFetch(
      routeFor({
        release: { status: 200, body: releaseBody({ name: 'some-other-name.pdf' }) },
        repo: { status: 200, body: repoBody() },
      }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.ok).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('NAME_MISMATCH');
    expect(res.asset?.name).toBe('some-other-name.pdf');
  });

  it('fork 仓库 → 警告', async () => {
    stubFetch(
      routeFor({ release: { status: 200, body: releaseBody() }, repo: { status: 200, body: repoBody({ fork: true }) } }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.ok).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('FORK_REPO');
  });

  it('私有仓库 → 拒绝', async () => {
    stubFetch(
      routeFor({ release: { status: 200, body: releaseBody() }, repo: { status: 200, body: repoBody({ private: true }) } }),
    );
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('REPO_NOT_FOUND');
  });

  it('GitHub 429 → UPSTREAM_ERROR', async () => {
    stubFetch(routeFor({ release: { status: 429 }, repo: { status: 429 } }));
    const res = await verifyRelease(makeEnv(), input, { mock: false });
    expect(res.code).toBe('UPSTREAM_ERROR');
  });

  it('没有 PAT → INTERNAL，提示配置缺失', async () => {
    stubFetch(routeFor({ release: { status: 200, body: releaseBody() }, repo: { status: 200, body: repoBody() } }));
    const res = await verifyRelease(makeEnv({ GITHUB_PAT: undefined }), input, { mock: false });
    expect(res.code).toBe('INTERNAL');
    expect(res.message).toContain('GITHUB_PAT');
  });

  it('本地格式问题直接拒绝，不打 GitHub', async () => {
    stubFetch(() => {
      throw new Error('should not call github');
    });
    const env = makeEnv();
    expect((await verifyRelease(env, { ...input, tag: 'BAD TAG' }, { mock: false })).code).toBe('NAME_INVALID');
    expect((await verifyRelease(env, { ...input, assetName: '中文名.pdf' }, { mock: false })).code).toBe('NAME_INVALID');
    expect((await verifyRelease(env, { ...input, sha256: 'xyz' }, { mock: false })).code).toBe('BAD_REQUEST');
    expect((await verifyRelease(env, { ...input, assetSize: 0 }, { mock: false })).code).toBe('BAD_REQUEST');
  });

  it('开发模式 mock 不访问 GitHub', async () => {
    stubFetch(() => {
      throw new Error('should not call github');
    });
    const res = await verifyRelease(makeEnv(), input, { mock: true });
    expect(res.ok).toBe(true);
    expect(res.mocked).toBe(true);
    expect(res.warnings.map((w) => w.code)).toContain('DEV_MOCK');
  });
});
