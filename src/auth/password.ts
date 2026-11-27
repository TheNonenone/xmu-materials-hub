import { constantTimeEqual, toHex } from '../lib/crypto';

// Cloudflare Workers 的 CPU 限制下，PBKDF2 150k 次以上会在线上校验失败；
// 100k 是生产实测可用的上限（2026-11-28 用真实账号验证过）。
const ITERATIONS = 100000;
const PREFIX = 'pbkdf2';

/** 用户自设密码的长度范围（与前端提示保持一致） */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

function b64(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return btoa(out);
}

function fromB64(value: string): Uint8Array {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** 生成新的 PBKDF2 哈希（用户自设密码；salt 每次随机） */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const derived = await derive(password, salt, ITERATIONS);
  return `${PREFIX}$${ITERATIONS}$${b64(salt)}$${b64(derived)}`;
}

/** 校验已存的密码哈希；预置测试账号仍是旧的快速 salted SHA-256 格式 */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length === 3 && parts[0] === 'sha256') {
    const salt = parts[1]!;
    const expected = parts[2]!;
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${salt}:${password}`),
    );
    return constantTimeEqual(toHex(new Uint8Array(digest)), expected);
  }
  if (parts.length !== 4 || parts[0] !== PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  try {
    const salt = fromB64(parts[2]!);
    const expected = parts[3]!;
    const actual = b64(await derive(password, salt, iterations));
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}
