import type { Env } from '../env';
import { GH_CACHE_TTL_SEC } from '../env';

export interface GhAsset {
  id: number;
  name: string;
  size: number;
  digest?: string | null;
  browser_download_url?: string;
  content_type?: string;
}

export interface GhRelease {
  id: number;
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: GhAsset[];
}

export interface GhRepo {
  id: number;
  full_name: string;
  default_branch: string | null;
  fork: boolean;
  private: boolean;
  html_url: string;
}

export type GhResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: 'not_found' | 'upstream' | 'rate_limited' | 'no_token'; status: number };

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function isValidOwner(o: string): boolean {
  return OWNER_RE.test(o);
}
export function isValidRepoName(r: string): boolean {
  return REPO_RE.test(r);
}

const inflight = new Map<string, Promise<GhResult<unknown>>>();

async function ghGet<T>(env: Env, path: string, cacheKey: string, ttl = GH_CACHE_TTL_SEC): Promise<GhResult<T>> {
  const cached = await env.KV.get(cacheKey, 'json');
  if (cached) return { ok: true, data: cached as T };

  const existing = inflight.get(cacheKey);
  if (existing) return (await existing) as GhResult<T>;

  const run = (async (): Promise<GhResult<T>> => {
    if (!env.GITHUB_PAT) {
      return { ok: false, kind: 'no_token', status: 503 };
    }
    let res: Response;
    try {
      res = await fetch(`https://api.github.com${path}`, {
        headers: {
          authorization: `Bearer ${env.GITHUB_PAT}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'chuandeng-indexer',
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      console.error('github fetch failed', path, err);
      return { ok: false, kind: 'upstream', status: 0 };
    }

    const remainingHeader = res.headers.get('x-ratelimit-remaining');
    const remaining = remainingHeader === null ? Number.NaN : Number(remainingHeader);
    if (Number.isFinite(remaining) && remaining < 500) {
      console.warn('github rate limit low', remaining);
    }

    if (res.status === 404) return { ok: false, kind: 'not_found', status: 404 };
    if (res.status === 403 || res.status === 429) {
      return { ok: false, kind: 'rate_limited', status: res.status };
    }
    if (!res.ok) return { ok: false, kind: 'upstream', status: res.status };

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return { ok: false, kind: 'upstream', status: res.status };
    }
    // 只缓存成功响应；404 不缓存，避免把"刚创建好的 release"判死
    await env.KV.put(cacheKey, JSON.stringify(data), { expirationTtl: ttl });
    return { ok: true, data: data as T };
  })();

  inflight.set(cacheKey, run as Promise<GhResult<unknown>>);
  try {
    return await run;
  } finally {
    inflight.delete(cacheKey);
  }
}

export async function getRelease(
  env: Env,
  owner: string,
  repo: string,
  tag: string,
): Promise<GhResult<GhRelease>> {
  if (!isValidOwner(owner) || !isValidRepoName(repo)) {
    return { ok: false, kind: 'not_found', status: 400 };
  }
  const key = `gh:rel:${owner.toLowerCase()}/${repo.toLowerCase()}@${tag}`;
  return ghGet<GhRelease>(env, `/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`, key);
}

export async function getRepo(env: Env, owner: string, repo: string): Promise<GhResult<GhRepo>> {
  if (!isValidOwner(owner) || !isValidRepoName(repo)) {
    return { ok: false, kind: 'not_found', status: 400 };
  }
  const key = `gh:repo:${owner.toLowerCase()}/${repo.toLowerCase()}`;
  return ghGet<GhRepo>(env, `/repos/${owner}/${repo}`, key);
}

export function releasePageUrl(owner: string, repo: string, tag: string): string {
  return `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(tag)}`;
}
