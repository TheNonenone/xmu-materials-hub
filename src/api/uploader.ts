import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner } from '../auth/guard';
import { writeAudit } from '../db/audit';

const KEY = 'uploader_download_url';
// 上传助手下载地址复用同一路径；带版本查询串避免 CDN/浏览器继续拿到上一版旧包。
export const DEFAULT_UPLOADER_URL = '/downloads/chuandeng-uploader.zip?v=20261220-eye-care-settings';

interface UploaderLink {
  url: string;
  default_url: string;
  custom: boolean;
  updated_at: number | null;
}

async function load(db: D1Database): Promise<UploaderLink> {
  const row = await db
    .prepare('SELECT value, updated_at FROM site_settings WHERE key = ?')
    .bind(KEY)
    .first<{ value: string; updated_at: number }>();
  const url = row?.value?.trim();
  return {
    url: url || DEFAULT_UPLOADER_URL,
    default_url: DEFAULT_UPLOADER_URL,
    custom: Boolean(url),
    updated_at: row?.updated_at ?? null,
  };
}

function normalizeUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) fail(400, 'BAD_REQUEST', '下载链接不能为空');
  if (value.length > 500) fail(400, 'BAD_REQUEST', '下载链接过长');
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const u = new URL(value);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    // fall through
  }
  fail(400, 'BAD_REQUEST', '下载链接必须是 http(s) 地址，或以 / 开头的站内路径');
}

export async function getUploader(c: ApiContext): Promise<Response> {
  return json(await load(c.env.DB));
}

export async function setUploader(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const body = await readJson<{ url?: unknown }>(c.request);
  const url = normalizeUrl(body.url);
  const now = nowSec();
  await c.env.DB.prepare(
    `INSERT INTO site_settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(KEY, url, now, owner.id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'uploader_link_updated',
    targetType: 'setting',
    targetId: KEY,
    payload: { url },
    now,
  });
  return json({ ok: true, ...(await load(c.env.DB)) });
}

export async function resetUploader(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  await c.env.DB.prepare('DELETE FROM site_settings WHERE key = ?').bind(KEY).run();
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: 'uploader_link_reset',
    targetType: 'setting',
    targetId: KEY,
    payload: {},
    now: nowSec(),
  });
  return json({ ok: true, ...(await load(c.env.DB)) });
}
