import type { Env } from '../env';

interface ConsumeResult {
  allowed: boolean;
  count: number;
}

/**
 * KV 计数限流。KV 不是原子自增，极端并发下可能少记一两次；
 * 对验证码/提交限流来说够用，真正的硬约束在 D1 的唯一索引与状态机。
 */
export async function consume(env: Env, key: string, limit: number, windowSec: number): Promise<ConsumeResult> {
  const k = `rl:${key}`;
  const raw = await env.KV.get(k);
  const current = raw ? Number(raw) : 0;
  const count = (Number.isFinite(current) ? current : 0) + 1;
  await env.KV.put(k, String(count), { expirationTtl: windowSec });
  return { allowed: count <= limit, count };
}

export async function hit(env: Env, key: string, windowSec: number, amount = 1): Promise<number> {
  const k = `rl:${key}`;
  const raw = await env.KV.get(k);
  const current = raw ? Number(raw) : 0;
  const count = (Number.isFinite(current) ? current : 0) + amount;
  await env.KV.put(k, String(count), { expirationTtl: windowSec });
  return count;
}

export async function isLocked(env: Env, key: string): Promise<boolean> {
  return (await env.KV.get(`lock:${key}`)) !== null;
}

export async function lock(env: Env, key: string, seconds: number): Promise<void> {
  await env.KV.put(`lock:${key}`, '1', { expirationTtl: seconds });
}

export async function unlock(env: Env, key: string): Promise<void> {
  await env.KV.delete(`lock:${key}`);
}
