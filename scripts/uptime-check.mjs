#!/usr/bin/env node
/**
 * 线上存活探测：任意 cron / Windows 任务计划都可以每 5–15 分钟跑一次。
 * 成功退出码 0；失败退出码 1（便于监控系统告警）。
 *
 * 用法：
 *   node scripts/uptime-check.mjs
 *   BASE_URL=https://chuandeng.xyz node scripts/uptime-check.mjs
 */
const BASE = (process.env.BASE_URL || 'https://chuandeng.xyz').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 10000);
const url = `${BASE}/api/health`;
const started = Date.now();

try {
  const res = await fetch(url, {
    headers: { 'x-requested-with': 'XMLHttpRequest' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok !== true) {
    throw new Error(`HTTP ${res.status} body=${JSON.stringify(body).slice(0, 200)}`);
  }
  console.log(`[uptime] OK ${url} ${Date.now() - started}ms ${new Date().toISOString()}`);
  process.exit(0);
} catch (err) {
  console.error(
    `[uptime] FAIL ${url} ${Date.now() - started}ms ${new Date().toISOString()} — ${
      err instanceof Error ? err.message : String(err)
    }`,
  );
  process.exit(1);
}
