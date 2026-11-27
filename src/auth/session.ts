import { SESSION_COOKIE, SESSION_TTL_SEC, type Env } from '../env';
import { parseCookies, serializeCookie } from '../lib/http';
import { randomHex } from '../lib/crypto';

/** 登录方式：验证码会话可以当作"邮箱所有权"的证明，用于忘记密码时重设 */
export type LoginMethod = 'code' | 'password';

export interface SessionData {
  userId: string;
  role: string;
  exp: number;
  method?: LoginMethod;
}

function key(sid: string): string {
  return `sess:${sid}`;
}

export async function createSession(
  env: Env,
  userId: string,
  role: string,
  secure: boolean,
  method: LoginMethod,
): Promise<string> {
  const sid = randomHex(32);
  const data: SessionData = { userId, role, exp: Date.now() / 1000 + SESSION_TTL_SEC, method };
  await env.KV.put(key(sid), JSON.stringify(data), { expirationTtl: SESSION_TTL_SEC });
  return serializeCookie(SESSION_COOKIE, sid, { maxAge: SESSION_TTL_SEC, secure });
}

export async function readSession(env: Env, request: Request): Promise<{ sid: string; data: SessionData } | null> {
  const sid = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
  const raw = await env.KV.get(key(sid));
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as SessionData;
    if (!data.userId || typeof data.exp !== 'number') return null;
    if (data.exp < Date.now() / 1000) {
      await env.KV.delete(key(sid));
      return null;
    }
    return { sid, data };
  } catch {
    return null;
  }
}

export async function destroySession(env: Env, request: Request, secure: boolean): Promise<string> {
  const sid = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (sid && /^[0-9a-f]{64}$/.test(sid)) await env.KV.delete(key(sid));
  return serializeCookie(SESSION_COOKIE, '', { maxAge: 0, secure });
}
