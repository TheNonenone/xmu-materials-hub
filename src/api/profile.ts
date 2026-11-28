import type { ApiContext } from '../env';
import { fail, json, readJson, str, optionalStr } from '../lib/http';
import { nowSec } from '../lib/time';
import { randomHex } from '../lib/crypto';
import { requireUser } from '../auth/guard';
import { findUserById } from '../db/users';
import { writeAudit } from '../db/audit';

const IMAGE_RE = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;
const KEY_RE = /^(avatar|preview)_[0-9a-f-]{36}_[0-9a-z]{8,32}$/;

export const AVATAR_MAX_BYTES = 800 * 1024;
export const PREVIEW_MAX_BYTES = 600 * 1024;
/** 图片以 dataURL 传输，base64 会膨胀约 1/3，这里单独放宽请求体上限（其余接口仍是 64KB） */
const IMAGE_JSON_MAX_BYTES = 2 * 1024 * 1024;

interface StoreOptions {
  kind: 'avatar' | 'preview';
  maxBytes: number;
}

async function storeImage(c: ApiContext, dataUrl: unknown, opts: StoreOptions): Promise<string> {
  if (typeof dataUrl !== 'string') fail(400, 'BAD_REQUEST', '缺少图片数据');
  const m = IMAGE_RE.exec(dataUrl);
  if (!m) fail(400, 'BAD_REQUEST', '只支持 PNG / JPEG / WebP 图片');
  const mime = m[1]!;
  const b64 = m[3]!;
  let bytes: Uint8Array;
  try {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  } catch {
    fail(400, 'BAD_REQUEST', '图片数据损坏');
  }
  if (bytes.byteLength > opts.maxBytes) {
    fail(413, 'UPLOAD_TOO_LARGE', `图片不能超过 ${Math.round(opts.maxBytes / 1024)}KB`);
  }
  const user = await requireUser(c.env, c.request);
  const key = `${opts.kind}_${user.id}_${randomHex(8)}`;
  await c.env.KV.put(key, bytes, { metadata: { type: mime } });
  return `/api/images/${key}`;
}

/** 更新用户名：2–20 个字；不允许清空（否则会再次触发注册取名弹层）。 */
export async function updateProfile(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<{ display_name?: unknown }>(c.request);
  const raw = optionalStr(body.display_name, 'display_name', 20);
  const name = (raw ?? '').replace(/[<>\r\n\t]/g, '').trim();
  if (name.length < 2 || name.length > 20) fail(400, 'BAD_REQUEST', '用户名需为 2–20 个字');
  await c.env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(name, user.id).run();
  await writeAudit(c.env.DB, {
    actorId: user.id,
    action: 'update_profile',
    targetType: 'user',
    targetId: user.id,
    payload: { display_name: name },
    now: nowSec(),
  });
  const fresh = await findUserById(c.env.DB, user.id);
  return json({ ok: true, display_name: fresh?.display_name ?? null });
}

export async function uploadAvatar(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  const body = await readJson<{ dataUrl?: unknown }>(c.request, IMAGE_JSON_MAX_BYTES);
  const url = await storeImage(c, body.dataUrl, { kind: 'avatar', maxBytes: AVATAR_MAX_BYTES });
  // 旧头像不再引用就删掉，避免 KV 里堆垃圾
  if (user.avatar?.startsWith('/api/images/')) {
    const oldKey = user.avatar.slice('/api/images/'.length);
    if (KEY_RE.test(oldKey)) await c.env.KV.delete(oldKey).catch(() => undefined);
  }
  await c.env.DB.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(url, user.id).run();
  return json({ ok: true, avatar: url });
}

export async function uploadPreview(c: ApiContext): Promise<Response> {
  await requireUser(c.env, c.request);
  const body = await readJson<{ dataUrl?: unknown }>(c.request, IMAGE_JSON_MAX_BYTES);
  const url = await storeImage(c, body.dataUrl, { kind: 'preview', maxBytes: PREVIEW_MAX_BYTES });
  return json({ ok: true, url });
}

/** 公开读取头像 / 预览图：KV 里存的是小图，不是资料文件 */
export async function serveImage(c: ApiContext): Promise<Response> {
  const key = c.params.key ?? '';
  if (!KEY_RE.test(key)) fail(404, 'NOT_FOUND');
  const got = await c.env.KV.getWithMetadata<{ type?: string }>(key, 'arrayBuffer');
  if (!got.value) fail(404, 'NOT_FOUND');
  return new Response(got.value, {
    status: 200,
    headers: {
      'content-type': got.metadata?.type ?? 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
