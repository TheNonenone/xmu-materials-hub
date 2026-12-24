import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { serveDownload, UPLOADER_ARCHIVE_KEY } from '../src/downloads';
import { DEFAULT_UPLOADER_URL } from '../src/api/uploader';

const SIZE = 1024;

function makeEnv(options: { missing?: boolean } = {}): { env: Env; calls: Array<{ offset: number; length: number }> } {
  const calls: Array<{ offset: number; length: number }> = [];
  const meta = {
    size: SIZE,
    httpEtag: '"test-etag"',
    httpMetadata: { contentType: 'application/zip' },
    uploaded: new Date('2026-11-29T00:00:00Z'),
  };
  const bucket = {
    head: async () => (options.missing ? null : meta),
    get: async (_key: string, opts?: { range?: { offset: number; length: number } }) => {
      const offset = opts?.range?.offset ?? 0;
      const length = opts?.range?.length ?? SIZE;
      calls.push({ offset, length });
      const bytes = new Uint8Array(length).fill(0x50);
      return { ...meta, body: new Response(bytes).body };
    },
  } as unknown as R2Bucket;
  return { env: { DOWNLOADS: bucket } as Env, calls };
}

describe('R2 站内下载路由', () => {
  it('上传助手默认下载指向 task_12 版本化路径与同一 R2 对象', () => {
    expect(UPLOADER_ARCHIVE_KEY).toBe('uploader/chuandeng-uploader-20261224-task12-fix1.zip');
    expect(DEFAULT_UPLOADER_URL).toBe('/downloads/chuandeng-uploader-20261224-task12-fix1.zip');
  });

  it('返回 zip 附件头与完整长度', async () => {
    const { env } = makeEnv();
    const res = await serveDownload(
      new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip'),
      env,
      '/downloads/dev-sidecar.zip',
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="dev-sidecar.zip"');
    expect(res.headers.get('content-length')).toBe(String(SIZE));
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('etag')).toBe('"test-etag"');
  });

  it('支持 Range 并返回 206', async () => {
    const { env, calls } = makeEnv();
    const res = await serveDownload(
      new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip', { headers: { range: 'bytes=10-19' } }),
      env,
      '/downloads/dev-sidecar.zip',
    );
    expect(res.status).toBe(206);
    expect(res.headers.get('content-length')).toBe('10');
    expect(res.headers.get('content-range')).toBe(`bytes 10-19/${SIZE}`);
    expect(calls).toEqual([{ offset: 10, length: 10 }]);
  });

  it('非法 Range 返回 416，缺失对象返回 404', async () => {
    const { env } = makeEnv();
    const bad = await serveDownload(
      new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip', { headers: { range: 'bytes=9999-' } }),
      env,
      '/downloads/dev-sidecar.zip',
    );
    expect(bad.status).toBe(416);
    expect(bad.headers.get('content-range')).toBe(`bytes */${SIZE}`);

    const missing = makeEnv({ missing: true });
    const notFound = await serveDownload(
      new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip'),
      missing.env,
      '/downloads/dev-sidecar.zip',
    );
    expect(notFound.status).toBe(404);
  });

  it('非约定路径返回 404，非 GET/HEAD 返回 405', async () => {
    const { env } = makeEnv();
    expect((await serveDownload(new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip'), env, '/other')).status).toBe(404);
    expect(
      (
        await serveDownload(
          new Request('https://chuandeng.xyz/downloads/dev-sidecar.zip', { method: 'POST' }),
          env,
          '/downloads/dev-sidecar.zip',
        )
      ).status,
    ).toBe(405);
  });
});
