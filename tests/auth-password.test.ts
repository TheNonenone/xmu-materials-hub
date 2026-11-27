import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  verifyPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
} from '../src/auth/password';

async function legacySha256(password: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256$${salt}$${hex}`;
}

describe('密码哈希', () => {
  it('同一密码每次盐不同，但都能校验通过', async () => {
    const a = await hashPassword('lampada-2026');
    const b = await hashPassword('lampada-2026');
    expect(a).not.toBe(b);
    expect(a.startsWith('pbkdf2$100000$')).toBe(true);
    await expect(verifyPassword('lampada-2026', a)).resolves.toBe(true);
    await expect(verifyPassword('lampada-2026', b)).resolves.toBe(true);
    await expect(verifyPassword('lampada-2027', a)).resolves.toBe(false);
  });

  it('兼容预置测试账号的 salted SHA-256 格式', async () => {
    const stored = await legacySha256('legacy-pass', 'fixed-salt');
    await expect(verifyPassword('legacy-pass', stored)).resolves.toBe(true);
    await expect(verifyPassword('wrong-pass', stored)).resolves.toBe(false);
  });

  it('空哈希与损坏哈希一律不通过', async () => {
    await expect(verifyPassword('x', null)).resolves.toBe(false);
    await expect(verifyPassword('x', '')).resolves.toBe(false);
    await expect(verifyPassword('x', 'pbkdf2$1$bad')).resolves.toBe(false);
    await expect(verifyPassword('x', 'sha256$only-two-parts')).resolves.toBe(false);
  });

  it('长度边界是 8–72 位', () => {
    expect(PASSWORD_MIN).toBe(8);
    expect(PASSWORD_MAX).toBe(72);
  });
});
