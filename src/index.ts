import type { ApiContext, Env } from './env';
import { assertSameOrigin, errorResponse } from './lib/http';
import { buildRouter, type Route } from './lib/router';
import { assertProductionSafety } from './lib/dev';
import { loadUser } from './auth/guard';
import * as auth from './api/auth';
import * as health from './api/health';
import * as materials from './api/materials';
import * as submissions from './api/submissions';
import * as review from './api/review';
import * as admin from './api/admin';
import * as rights from './api/rights';
import * as dev from './api/dev';
import * as quiz from './api/quiz';
import * as publicApi from './api/public';
import * as owner from './api/owner';
import * as profile from './api/profile';
import * as links from './api/links';
import * as engagement from './api/engagement';
import * as messages from './api/messages';
import * as broken from './api/broken';
import * as userStats from './api/user-stats';
import * as quota from './api/quota';
import * as submissionEdit from './api/submission-edit';
import * as suggestions from './api/suggestions';
import * as announcement from './api/announcement';
import * as uploader from './api/uploader';
import * as linkLimits from './api/link-limits';
import * as downloadQuota from './api/download-quota';
import { serveDownload, UPLOADER_ARCHIVE_KEY } from './downloads';

const routes: Route[] = [
  // 健康检查 / 配置 / 统计
  { method: 'GET', path: '/api/health', handler: health.health },
  { method: 'GET', path: '/api/config', handler: auth.config },
  { method: 'GET', path: '/api/stats', handler: materials.stats },
  // 游客可见的聚合摘要：课程 + 类型 + 数量，不含条目
  { method: 'GET', path: '/api/public/summary', handler: publicApi.summary },

  // 认证
  { method: 'POST', path: '/api/auth/request-code', handler: auth.requestCode },
  { method: 'POST', path: '/api/auth/verify', handler: auth.verifyCode },
  { method: 'POST', path: '/api/auth/password', handler: auth.passwordLogin },
  { method: 'POST', path: '/api/suggestions', handler: suggestions.createSuggestion },
  { method: 'GET', path: '/api/announcement', handler: announcement.getAnnouncement },
  { method: 'GET', path: '/api/uploader', handler: uploader.getUploader },
  { method: 'GET', path: '/api/link-limit', handler: linkLimits.getLinkLimit },
  { method: 'GET', path: '/api/download-quota', handler: downloadQuota.getDownloadQuotaSetting },
  { method: 'GET', path: '/api/me/link-quota', handler: linkLimits.myLinkQuota },
  { method: 'POST', path: '/api/auth/logout', handler: auth.logout },
  { method: 'GET', path: '/api/me', handler: auth.me },
  { method: 'PATCH', path: '/api/me', handler: auth.updateProfile },
  { method: 'POST', path: '/api/me/password', handler: auth.setPassword },
  { method: 'PATCH', path: '/api/me/profile', handler: profile.updateProfile },
  { method: 'POST', path: '/api/me/avatar', handler: profile.uploadAvatar },
  { method: 'POST', path: '/api/previews', handler: profile.uploadPreview },
  { method: 'GET', path: '/api/images/:key', handler: profile.serveImage },

  // 浏览
  { method: 'GET', path: '/api/materials', handler: materials.listMaterials },
  { method: 'POST', path: '/api/materials/ai-candidates', handler: materials.listAiCandidates },
  { method: 'POST', path: '/api/materials/ai-screen', handler: materials.screenWithWorkersAi },
  { method: 'GET', path: '/api/materials/ai-screen/cache', handler: materials.getAiScreenCache },
  { method: 'POST', path: '/api/materials/ai-screen/cache', handler: materials.saveAiScreenCache },
  { method: 'GET', path: '/api/courses', handler: materials.courseSuggest },
  { method: 'GET', path: '/api/courses/:code', handler: materials.coursePage },
  { method: 'GET', path: '/api/me/stats', handler: userStats.myStats },
  { method: 'GET', path: '/api/me/quota', handler: quota.myQuota },
  { method: 'GET', path: '/api/messages', handler: messages.listMessages },
  { method: 'GET', path: '/api/messages/unread', handler: messages.unreadCount },
  { method: 'POST', path: '/api/messages/:id/read', handler: messages.markRead },
  { method: 'POST', path: '/api/materials/:id/broken', handler: broken.reportBroken },
  { method: 'GET', path: '/api/materials/:id/download', handler: engagement.download },
  { method: 'POST', path: '/api/materials/:id/like', handler: engagement.toggleLike },
  { method: 'GET', path: '/api/materials/:id', handler: materials.materialDetail },

  // 提交
  { method: 'POST', path: '/api/submissions/naming', handler: submissions.naming },
  { method: 'POST', path: '/api/submissions/verify', handler: submissions.verify },
  { method: 'POST', path: '/api/submissions/parse-url', handler: submissions.parseUrl },
  { method: 'POST', path: '/api/submissions/links', handler: links.createLinks },
  { method: 'GET', path: '/api/submissions/mine', handler: submissions.mine },
  { method: 'POST', path: '/api/submissions', handler: submissions.create },
  { method: 'PATCH', path: '/api/submissions/:id', handler: submissions.patch },

  // 审核
  { method: 'GET', path: '/api/review/queue', handler: review.queue },
  { method: 'GET', path: '/api/review/:id', handler: review.detail },
  { method: 'POST', path: '/api/review/:id/decision', handler: review.decide },
  { method: 'PATCH', path: '/api/review/:id/meta', handler: submissionEdit.reviewerEditMeta },

  // 管理
  { method: 'GET', path: '/api/admin/overview', handler: admin.overview },
  { method: 'GET', path: '/api/admin/arbitrations', handler: admin.arbitrations },
  { method: 'GET', path: '/api/admin/arbitrations/:id', handler: admin.arbitrationDetail },
  { method: 'POST', path: '/api/admin/arbitrate/:id', handler: admin.arbitrate },
  { method: 'GET', path: '/api/admin/submissions', handler: admin.submissions },
  { method: 'GET', path: '/api/admin/submissions/:id', handler: admin.submissionDetail },
  { method: 'PATCH', path: '/api/admin/submissions/:id/meta', handler: submissionEdit.adminEditMeta },
  { method: 'POST', path: '/api/admin/submissions/:id/status', handler: admin.forceStatus },
  { method: 'GET', path: '/api/admin/whitelist', handler: admin.whitelist },
  { method: 'POST', path: '/api/admin/whitelist', handler: admin.addWhitelist },
  { method: 'POST', path: '/api/admin/whitelist/:id/revoke', handler: admin.revokeAuth },
  { method: 'GET', path: '/api/admin/rights', handler: admin.rights },
  { method: 'POST', path: '/api/admin/rights/:id/resolve', handler: admin.resolveRights },
  { method: 'GET', path: '/api/admin/users', handler: admin.users },
  { method: 'POST', path: '/api/admin/users/:id/role', handler: admin.changeRole },
  { method: 'POST', path: '/api/admin/users/:id/status', handler: admin.changeUserStatus },
  { method: 'POST', path: '/api/admin/users/:id/quota', handler: admin.changeQuota },
  { method: 'GET', path: '/api/admin/suggestions', handler: suggestions.adminSuggestions },
  { method: 'POST', path: '/api/admin/suggestions/:id/status', handler: suggestions.markSuggestion },
  { method: 'GET', path: '/api/admin/audit', handler: admin.auditLog },

  // 权利人通道（免登录）
  { method: 'POST', path: '/api/rights', handler: rights.create },
  { method: 'GET', path: '/api/rights/target/:id', handler: rights.target },
  { method: 'POST', path: '/api/rights/track/request', handler: rights.trackRequest },
  { method: 'POST', path: '/api/rights/track/verify', handler: rights.trackVerify },

  // 临时身份答题转正
  { method: 'GET', path: '/api/quiz', handler: quiz.getQuiz },
  { method: 'POST', path: '/api/quiz/submit', handler: quiz.submitQuiz },

  // 最高权限者：题库管理 + 一票通过/否决
  { method: 'GET', path: '/api/owner/quiz/questions', handler: owner.listQuestions },
  { method: 'POST', path: '/api/owner/quiz/questions', handler: owner.addQuestion },
  { method: 'PATCH', path: '/api/owner/quiz/questions/:id', handler: owner.editQuestion },
  { method: 'DELETE', path: '/api/owner/quiz/questions/:id', handler: owner.removeQuestion },
  { method: 'GET', path: '/api/owner/quiz/attempts', handler: owner.attempts },
  { method: 'POST', path: '/api/owner/users/:id/probation', handler: owner.setUserProbation },
  { method: 'POST', path: '/api/owner/verdict/:id', handler: owner.verdict },
  { method: 'POST', path: '/api/owner/bulk-verdict', handler: owner.bulkVerdict },
  { method: 'POST', path: '/api/owner/messages', handler: messages.createMessage },
  { method: 'POST', path: '/api/owner/announcement', handler: announcement.setAnnouncement },
  { method: 'DELETE', path: '/api/owner/announcement', handler: announcement.clearAnnouncement },
  { method: 'POST', path: '/api/owner/uploader', handler: uploader.setUploader },
  { method: 'DELETE', path: '/api/owner/uploader', handler: uploader.resetUploader },
  { method: 'POST', path: '/api/owner/link-limit', handler: linkLimits.setLinkLimit },
  { method: 'DELETE', path: '/api/owner/link-limit', handler: linkLimits.resetLinkLimit },
  { method: 'POST', path: '/api/owner/download-quota', handler: downloadQuota.toggleDownloadQuota },
  { method: 'GET', path: '/api/owner/messages', handler: messages.ownerMessages },

  // 仅本地开发：E2E 用全新邮箱跑，需要临时授予角色（生产环境一律 404）
  { method: 'POST', path: '/api/dev/role', handler: dev.setRole },
];

const api = buildRouter(routes);

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  // 预览图可由上传助手上传到分享者自己的 GitHub Release；只允许 GitHub 图片域。
  "img-src 'self' data: https://github.com https://*.githubusercontent.com",
  // 浏览器只直连默认主通道 DeepSeek 官方（用户自带 Key）；Worker AI 免费通道经同源 Worker 调用，不暴露平台 Key。
  "connect-src 'self' https://challenges.cloudflare.com https://api.deepseek.com",
  "frame-src https://challenges.cloudflare.com",
  "font-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(headers: Headers, url: URL): void {
  headers.set('content-security-policy', CSP);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (url.protocol === 'https:') {
    headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
  }
}

function withHeaders(res: Response, url: URL): Response {
  const headers = new Headers(res.headers);
  securityHeaders(headers, url);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function serveSpa(env: Env, request: Request, url: URL, status = 200): Promise<Response> {
  const indexUrl = new URL('/index.html', url);
  const assetRes = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET' }));
  if (!assetRes.ok) {
    return withHeaders(new Response('页面未构建：请先运行 pnpm build', { status: 500 }), url);
  }
  const headers = new Headers(assetRes.headers);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(assetRes.body, { status, headers });
}

function isGuardedPage(pathname: string): 'admin' | 'review' | 'owner' | null {
  const p = pathname.replace(/\/+$/, '') || '/';
  // 题库与站内信息由站点所有者管理；比 /admin 更严，先判
  if (p === '/admin/quiz' || p.startsWith('/admin/quiz/')) return 'owner';
  if (p === '/admin/messages' || p.startsWith('/admin/messages/')) return 'owner';
  if (p === '/admin' || p.startsWith('/admin/')) return 'admin';
  if (p === '/review' || p.startsWith('/review/')) return 'review';
  return null;
}

/** www.chuandeng.xyz → chuandeng.xyz；API 用 308 保留方法，页面用 301 */
function canonicalHostRedirect(url: URL, appOrigin?: string): Response | null {
  if (!appOrigin) return null;
  let apex: URL;
  try {
    apex = new URL(appOrigin);
  } catch {
    return null;
  }
  if (!url.hostname.startsWith('www.') || url.hostname !== `www.${apex.hostname}`) return null;
  const target = new URL(url.toString());
  target.protocol = apex.protocol;
  target.hostname = apex.hostname;
  target.port = apex.port;
  return Response.redirect(target.toString(), url.pathname.startsWith('/api/') ? 308 : 301);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    assertProductionSafety(env);
    const url = new URL(request.url);

    const canonical = canonicalHostRedirect(url, env.APP_ORIGIN);
    if (canonical) return withHeaders(canonical, url);

    // 站内静态下载：R2 大文件直出（dev-sidecar.zip）
    if (url.pathname === '/downloads/dev-sidecar.zip') {
      return withHeaders(await serveDownload(request, env, url.pathname), url);
    }
    // 上传助手带预览渲染组件后超过静态资产大小上限：R2 有新版时由 R2 直出；否则继续走静态旧包/自定义外链兜底。
    if (url.pathname === '/downloads/chuandeng-uploader.zip' && env.DOWNLOADS) {
      try {
        if (await env.DOWNLOADS.head(UPLOADER_ARCHIVE_KEY)) {
          return withHeaders(await serveDownload(request, env, url.pathname), url);
        }
      } catch {
        // R2 临时不可用时退回静态资产，不阻塞下载页。
      }
    }

    if (url.pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: { allow: 'GET, POST, PATCH, OPTIONS' } });
      }
      try {
        assertSameOrigin(request, url, env.APP_ORIGIN);
        const res = await api({ env, request, url, ctx, params: {} });
        return withHeaders(res, url);
      } catch (err) {
        return withHeaders(
          errorResponse(err, {
            path: url.pathname,
            method: request.method,
            ray: request.headers.get('cf-ray'),
          }),
          url,
        );
      }
    }

    // DESIGN §10.4：/admin/* 与 /review/* 必须由 Worker 在静态资源之前鉴权。
    // 未授权返回 404（页面内容用 SPA 的 404 页），不暴露页面存在。
    const guard = isGuardedPage(url.pathname);
    if (guard) {
      const user = await loadUser(env, request);
      const allowed =
        user &&
        user.status === 'active' &&
        (guard === 'owner'
          ? user.is_owner === 1
          : guard === 'admin'
            ? user.role === 'admin'
            : user.role === 'reviewer' || user.role === 'admin');
      if (!allowed) {
        return withHeaders(await serveSpa(env, request, url, 404), url);
      }
    }

    try {
      const res = await env.ASSETS.fetch(request);
      return withHeaders(res, url);
    } catch {
      return withHeaders(await serveSpa(env, request, url), url);
    }
  },

  /**
   * M1 只保留 Cron binding，不写巡检逻辑（AGENTS §6 M1 / DESIGN §15）。
   * 上线三个月内条目少，人工看；实现时务必调 releases/tags API 并比对 asset.digest。
   */
  async scheduled(_controller: ScheduledController, _env: Env, _ctx: ExecutionContext): Promise<void> {
    console.log('cron: link-check 尚未启用（M1 只保留 binding，见 DESIGN §15）');
  },
} satisfies ExportedHandler<Env>;
