import type { Env } from './env';

/** R2 对象 key：带版本号，方便以后替换时保留旧对象。 */
const DEV_SIDECAR_KEY = 'dev-sidecar/dev-sidecar-2.3.5-x64.zip';
const DEV_SIDECAR_NAME = 'dev-sidecar.zip';
/** 带第一页预览渲染依赖的上传助手较大（超过静态资产单文件上限），可由 R2 托管。 */
export const UPLOADER_ARCHIVE_KEY = 'uploader/chuandeng-uploader-20261224-task12-fix1.zip';
/** 上一版保留，旧链接仍可下载。 */
const PREV_UPLOADER_ARCHIVE_KEY = 'uploader/chuandeng-uploader-20261224-task12.zip';
const LEGACY_UPLOADER_ARCHIVE_KEY = 'uploader/chuandeng-uploader-20261224-task11.zip';

const DOWNLOADS: Record<string, { key: string; filename: string }> = {
  '/downloads/dev-sidecar.zip': { key: DEV_SIDECAR_KEY, filename: DEV_SIDECAR_NAME },
  '/downloads/chuandeng-uploader.zip': { key: UPLOADER_ARCHIVE_KEY, filename: 'chuandeng-uploader.zip' },
  // 固定路径曾被边缘缓存过一份回退 HTML；带版本的站内路径不经过旧缓存，默认下载改用这个。
  '/downloads/chuandeng-uploader-20261224-task12.zip': {
    key: PREV_UPLOADER_ARCHIVE_KEY,
    filename: 'chuandeng-uploader.zip',
  },
  '/downloads/chuandeng-uploader-20261224-task12-fix1.zip': {
    key: UPLOADER_ARCHIVE_KEY,
    filename: 'chuandeng-uploader.zip',
  },
  '/downloads/chuandeng-uploader-20261224-task11.zip': {
    key: LEGACY_UPLOADER_ARCHIVE_KEY,
    filename: 'chuandeng-uploader.zip',
  },
};

function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

/**
 * 站内静态下载：从 R2 读取对象，支持 HEAD 与 Range，文件名固定为 dev-sidecar.zip。
 * 不经过 D1、不消耗 Worker CPU 解码；R2 负责大文件存储与流量。
 */
export async function serveDownload(request: Request, env: Env, pathname: string): Promise<Response> {
  const target = DOWNLOADS[pathname];
  if (!target) return notFound();
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  if (!env.DOWNLOADS) return notFound();

  const meta = await env.DOWNLOADS.head(target.key);
  if (!meta) return notFound();

  const etag = meta.httpEtag;
  const etagKey = etag?.replace(/^W\//, '');
  const ifNoneMatch = request.headers
    .get('if-none-match')
    ?.split(',')
    .map((x) => x.trim().replace(/^W\//, ''));
  if (etag && etagKey && ifNoneMatch?.includes(etagKey)) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'public, max-age=86400' } });
  }

  const size = meta.size;
  const rangeHeader = request.headers.get('range');
  let start = 0;
  let end = size - 1;
  let status = 200;

  if (rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!m || (!m[1] && !m[2])) {
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } });
    }
    if (!m[1]) {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2]) end = Number(m[2]);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } });
    }
    end = Math.min(end, size - 1);
    status = 206;
  }

  const length = end - start + 1;
  const headers = new Headers({
    'content-type': meta.httpMetadata?.contentType || 'application/zip',
    'content-disposition': `attachment; filename="${target.filename}"`,
    'accept-ranges': 'bytes',
    // 上传助手下载路径固定、内容随版本更新：让浏览器每次用 ETag 重新验证，避免旧包被缓存一整天。
    'cache-control': target.filename === 'chuandeng-uploader.zip' ? 'public, max-age=0, must-revalidate' : 'public, max-age=86400',
  });
  if (etag) headers.set('etag', etag);
  if (meta.uploaded) headers.set('last-modified', meta.uploaded.toUTCString());
  headers.set('content-length', String(length));
  if (status === 206) headers.set('content-range', `bytes ${start}-${end}/${size}`);

  if (request.method === 'HEAD') return new Response(null, { status, headers });

  const object = await env.DOWNLOADS.get(
    target.key,
    status === 206 ? { range: { offset: start, length } } : undefined,
  );
  if (!object) return notFound();

  return new Response(object.body, { status, headers });
}
