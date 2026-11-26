import type { ApiContext } from '../env';

export type RouteHandler = (c: ApiContext) => Promise<Response>;

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  handler: RouteHandler;
}

interface CompiledRoute extends Route {
  re: RegExp;
  keys: string[];
}

function compile(path: string): { re: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = path
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { re: new RegExp(`^${source}/?$`), keys };
}

export function buildRouter(routes: Route[]) {
  const compiled: CompiledRoute[] = routes.map((r) => ({ ...r, ...compile(r.path) }));
  return async (c: ApiContext): Promise<Response> => {
    let pathMatched = false;
    for (const r of compiled) {
      const m = r.re.exec(c.url.pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== c.request.method) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => {
        params[k] = decodeURIComponent(m[i + 1] ?? '');
      });
      return r.handler({ ...c, params });
    }
    if (pathMatched) {
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: '方法不被支持' } }), {
        status: 405,
        headers: { 'content-type': 'application/json; charset=utf-8', allow: '' },
      });
    }
    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: '接口不存在' } }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
}
