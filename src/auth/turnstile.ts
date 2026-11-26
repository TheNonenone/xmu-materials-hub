import type { Env } from '../env';
import { fail } from '../lib/http';

interface TurnstileResponse {
  success: boolean;
  'error-codes'?: string[];
}

export async function assertTurnstile(
  env: Env,
  token: string | null | undefined,
  ip: string,
  devBypass: boolean,
): Promise<void> {
  if (devBypass) return;
  if (!env.TURNSTILE_SECRET) {
    fail(503, 'INTERNAL', '人机校验未配置，请联系管理员');
  }
  if (!token) fail(403, 'TURNSTILE_FAILED');
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip });
  let data: TurnstileResponse;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    data = (await res.json()) as TurnstileResponse;
  } catch (err) {
    console.error('turnstile verify failed', err);
    fail(502, 'TURNSTILE_FAILED');
  }
  if (!data.success) {
    console.warn('turnstile rejected', data['error-codes']);
    fail(403, 'TURNSTILE_FAILED');
  }
}
