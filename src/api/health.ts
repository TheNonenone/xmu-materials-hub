import type { ApiContext } from '../env';
import { json } from '../lib/http';
import { nowSec } from '../lib/time';

/** M1 验收点：本地 wrangler dev 起得来，GET /api/health 返回 200 */
export async function health(c: ApiContext): Promise<Response> {
  const checks: Record<string, string> = {};
  let ok = true;

  try {
    const r = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    checks.d1 = r?.ok === 1 ? 'ok' : 'empty';
    if (r?.ok !== 1) ok = false;
  } catch (err) {
    checks.d1 = `error: ${(err as Error).message}`;
    ok = false;
  }

  try {
    await c.env.KV.put('health:ping', String(nowSec()), { expirationTtl: 60 });
    const v = await c.env.KV.get('health:ping');
    checks.kv = v ? 'ok' : 'missing';
    if (!v) ok = false;
  } catch (err) {
    checks.kv = `error: ${(err as Error).message}`;
    ok = false;
  }

  checks.github_pat = c.env.GITHUB_PAT ? 'configured' : 'missing';
  checks.mail = c.env.RESEND_API_KEY ? 'configured' : 'missing';
  checks.turnstile = c.env.TURNSTILE_SECRET ? 'configured' : 'missing';
  checks.environment = c.env.ENVIRONMENT ?? 'unknown';

  // 生产环境只回 ok，不暴露配置细节（本地保留完整 checks 方便排查）
  if (c.env.ENVIRONMENT === 'production') {
    return json({ ok, time: nowSec() }, ok ? 200 : 500);
  }
  return json({ ok, time: nowSec(), checks }, ok ? 200 : 500);
}
