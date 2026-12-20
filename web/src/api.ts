import { ERROR_CODES, type ErrorCode } from '../../shared/types';

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; detail?: Record<string, unknown> };
}

export class ApiError extends Error {
  status: number;
  code: ErrorCode;
  detail: Record<string, unknown> | undefined;

  constructor(status: number, code: ErrorCode, message?: string, detail?: Record<string, unknown>) {
    super(message ?? ERROR_CODES[code] ?? '请求失败');
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  headers.set('x-requested-with', 'XMLHttpRequest');
  // 数据随时可能变化（例如维护时重置数据库）：API 请求绕过浏览器 HTTP 缓存。
  // credentials 默认即 same-origin；这里显式写 cache，连同 Worker 侧 no-store 一起防旧数据残留。
  const res = await fetch(path, { ...init, headers, cache: 'no-store' });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const body = data as ApiErrorBody | null;
    const code = (body?.error?.code ?? 'INTERNAL') as ErrorCode;
    if (res.status === 401) onUnauthorized?.();
    throw new ApiError(res.status, code, body?.error?.message, body?.error?.detail);
  }
  return data as T;
}

export const api = {
  get<T>(path: string): Promise<T> {
    return request<T>(path);
  },
  post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
  },
  patch<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) });
  },
  del<T>(path: string): Promise<T> {
    return request<T>(path, { method: 'DELETE' });
  },
};

export function qs(params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export interface MeUser {
  id: string;
  edu_email: string;
  github_login: string | null;
  display_name: string | null;
  avatar: string | null;
  role: 'student' | 'reviewer' | 'admin';
  status: string;
  is_owner: boolean;
  probation: boolean;
  has_password: boolean;
  created_at: number;
  last_login_at: number | null;
}

export interface AppConfig {
  edu_domain: string;
  turnstile_site_key: string | null;
  dev_mode: boolean;
}
