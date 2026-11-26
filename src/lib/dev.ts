import type { Env } from '../env';

export function isLocalRequest(url: URL): boolean {
  const h = url.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0';
}

/**
 * 开发模式闸门。三件事同时成立才生效：
 *   1. ENVIRONMENT 不是 production
 *   2. 显式设置了 DEV_* 开关（1）
 *   3. 请求来自 localhost
 * 生产环境若误开开关，直接 500，宁可打不开也不能静默降级安全。
 */
export function devFlag(env: Env, url: URL, flag: string): boolean {
  if (env.ENVIRONMENT === 'production') return false;
  const value = env[flag as keyof Env];
  // wrangler 在部分版本会把 .dev.vars 里的 "1" 解析成数字 1，这里统一转字符串比较
  if (value === undefined || value === null || String(value) !== '1') return false;
  return isLocalRequest(url);
}

export function devAuthBypass(env: Env, url: URL): boolean {
  return devFlag(env, url, 'DEV_AUTH_BYPASS');
}

export function devGithubMock(env: Env, url: URL): boolean {
  return devFlag(env, url, 'DEV_GITHUB_MOCK');
}

/** 启动即自检：生产环境带了开发开关就硬失败。 */
export function assertProductionSafety(env: Env): void {
  if (env.ENVIRONMENT !== 'production') return;
  const bad = ['DEV_AUTH_BYPASS', 'DEV_GITHUB_MOCK'].filter((k) => {
    const v = env[k as keyof Env];
    return v !== undefined && v !== null && String(v) === '1';
  });
  if (bad.length > 0) {
    throw new Error(`production 环境不允许开启 ${bad.join(', ')}，请删除对应 secret/var 后重新部署`);
  }
}
