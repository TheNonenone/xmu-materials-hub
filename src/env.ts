export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  ASSETS: Fetcher;
  /** Cloudflare Workers AI 免费额度通道；可选，未绑定时仅影响该备用通道。 */
  AI?: Ai;
  /** 魔搭 ModelScope API-Inference 备用通道的站点访问令牌；只通过 Worker 秘密配置，绝不下发浏览器。 */
  MODELSCOPE_API_KEY?: string;
  /** 可选：覆盖魔搭 API-Inference 接口地址，默认 https://api-inference.modelscope.cn/v1。 */
  MODELSCOPE_BASE_URL?: string;
  /** 站内可下载文件（R2），如 dev-sidecar.zip；未配置时下载路由返回 404。 */
  DOWNLOADS?: R2Bucket;

  ENVIRONMENT?: string;
  APP_ORIGIN?: string;

  GITHUB_PAT?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  SESSION_SECRET?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;

  /** 仅本地开发：把验证码打到控制台、跳过 Turnstile。生产必须为空。 */
  DEV_AUTH_BYPASS?: string;
  /** 仅本地开发：不访问 api.github.com，用于把提交向导点通。 */
  DEV_GITHUB_MOCK?: string;
}

export interface ApiContext {
  env: Env;
  request: Request;
  url: URL;
  ctx: ExecutionContext;
  params: Record<string, string>;
}

export const SESSION_COOKIE = 'cd_sid';
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;
export const OTP_TTL_SEC = 10 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_LOCK_SEC = 30 * 60;
export const GH_CACHE_TTL_SEC = 300;
export const MAX_JSON_BODY = 64 * 1024;
