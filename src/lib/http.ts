import type { ErrorCode } from '../../shared/types';
import { ERROR_CODES } from '../../shared/types';
import { MAX_JSON_BODY } from '../env';

export class HttpError extends Error {
  status: number;
  code: ErrorCode;
  detail?: Record<string, unknown>;

  constructor(status: number, code: ErrorCode, message?: string, detail?: Record<string, unknown>) {
    super(message ?? ERROR_CODES[code]);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function fail(status: number, code: ErrorCode, message?: string, detail?: Record<string, unknown>): never {
  throw new HttpError(status, code, message, detail);
}

const NO_STORE = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function json<T>(data: T, status = 200, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...(extra ?? {}) },
  });
}

export function text(body: string, status = 200, contentType = 'text/plain; charset=utf-8'): Response {
  return new Response(body, { status, headers: { 'content-type': contentType, ...NO_STORE } });
}

export interface ErrorLogContext {
  path?: string;
  method?: string;
  ray?: string | null;
}

export function errorResponse(err: unknown, ctx?: ErrorLogContext): Response {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message, detail: err.detail } }, err.status);
  }
  // 结构化日志：Cloudflare Workers Logs / Observability 里可直接按 ray、path 检索
  console.error(
    JSON.stringify({
      level: 'error',
      path: ctx?.path,
      method: ctx?.method,
      ray: ctx?.ray,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack?.split('\n').slice(0, 4).join(' | ') : undefined,
    }),
  );
  return json({ error: { code: 'INTERNAL', message: ERROR_CODES.INTERNAL } }, 500);
}

export async function readJson<T = Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BODY,
): Promise<T> {
  const len = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > maxBytes) {
    fail(413, 'BAD_REQUEST', '请求体过大');
  }
  const ct = request.headers.get('content-type') ?? '';
  if (!ct.includes('application/json')) {
    fail(415, 'BAD_REQUEST', '请求需为 application/json');
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    fail(400, 'BAD_REQUEST', '请求体不是合法 JSON');
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    fail(400, 'BAD_REQUEST', '请求体需为 JSON 对象');
  }
  return body as T;
}

export function str(v: unknown, field: string, opts: { min?: number; max?: number } = {}): string {
  if (typeof v !== 'string') fail(400, 'BAD_REQUEST', `缺少字段 ${field}`);
  const s = v.trim();
  const min = opts.min ?? 1;
  const max = opts.max ?? 2000;
  if (s.length < min || s.length > max) {
    fail(400, 'BAD_REQUEST', `字段 ${field} 长度需在 ${min}–${max} 之间`);
  }
  return s;
}

export function optionalStr(v: unknown, field: string, max = 2000): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') fail(400, 'BAD_REQUEST', `字段 ${field} 需为字符串`);
  const s = v.trim();
  if (s.length > max) fail(400, 'BAD_REQUEST', `字段 ${field} 过长（上限 ${max}）`);
  return s || null;
}

export function intField(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    fail(400, 'BAD_REQUEST', `字段 ${field} 需为整数`);
  }
  return v;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    '0.0.0.0'
  );
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export function serializeCookie(
  name: string,
  value: string,
  opts: { maxAge?: number; secure?: boolean; path?: string } = {},
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path ?? '/'}`, 'HttpOnly', 'SameSite=Lax'];
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(opts.maxAge)}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * CSRF：写操作要求自定义头（浏览器跨站表单发不出来），并校验 Origin。
 * 非浏览器客户端（脚本、e2e）只要带上 X-Requested-With 即可。
 */
export function assertSameOrigin(request: Request, url: URL, appOrigin?: string): void {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return;
  if (request.headers.get('x-requested-with') !== 'XMLHttpRequest') {
    fail(403, 'FORBIDDEN', '缺少 X-Requested-With 请求头');
  }
  const origin = request.headers.get('origin');
  if (!origin) return;
  const allowed = new Set<string>([url.origin]);
  if (appOrigin) {
    const base = appOrigin.replace(/\/$/, '');
    allowed.add(base);
    try {
      const u = new URL(base);
      if (!u.hostname.startsWith('www.')) {
        // www 会在 Worker 里 308 回主域；重定向请求的 Origin 仍是 www，这里放行
        allowed.add(`${u.protocol}//www.${u.hostname}${u.port ? `:${u.port}` : ''}`);
      }
    } catch {
      /* appOrigin 不是合法 URL 时忽略 */
    }
  }
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
    allowed.add(`http://localhost:${url.port}`);
    allowed.add(`http://127.0.0.1:${url.port}`);
  }
  if (!allowed.has(origin.replace(/\/$/, ''))) {
    fail(403, 'FORBIDDEN', '来源不被允许');
  }
}
