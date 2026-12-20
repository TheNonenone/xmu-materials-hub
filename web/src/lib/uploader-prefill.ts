/**
 * 上传助手预填
 *
 * 桌面上传助手点击「跳转到上传页并帮你填好链接和标题」时会打开
 *   https://chuandeng.xyz/submit#fill=<payload>
 * 页面启动时先把 payload 记进内存，上传页读出来填「链接」和「标题」。
 * v1 不包含资料信息；v2 只额外带经过白名单校验的 AI 字段草稿/状态，
 * 绝不包含 API Key、原文片段、提示词或模型原始回答。AI 草稿必须由用户核对确认。
 *
 * payload 格式：
 *   j:<base64url(JSON)>                   明文
 *   z:<base64url(deflate-raw(JSON))>      deflate 压缩（链接多时更短）
 * JSON：{"v":1,"rows":[[url, title], ...]}
 *       {"v":2,"rows":[[url, title, {"assist":{...}}], ...]}
 */

import { parseLinkInput } from './link-input';
import { sanitizeAssistDraft, type AssistDraft } from '../../../shared/ai-metadata';

export const PREFILL_HASH = '#fill=';
/** 超过这个长度的 hash 直接忽略，避免异常链接拖慢页面 */
export const PREFILL_MAX_RAW = 200_000;
/** 解压后的 JSON 上限，防止异常数据占用内存 */
const PREFILL_MAX_JSON = 2_000_000;
const TITLE_MAX = 120;
const URL_MAX = 2000;

let pendingPayload: string | null = null;

export interface PrefillSource {
  payload: string;
  cleanUrl: string;
}

export interface PrefillRow {
  url: string;
  title: string;
  /** 仅 v2 且带合法 AI 草稿时存在；内容已经过白名单清洗。 */
  assist?: AssistDraft;
  /** 仅 v2：助手自动上传到 GitHub Release 的第一页预览图地址。 */
  preview_url?: string;
}

export interface PrefillResult {
  rows: PrefillRow[];
  dropped: number;
}

/** 从页面地址里取出预填数据；没有就返回 null。 */
export function readPrefillFromHref(href: string): PrefillSource | null {
  const at = href.indexOf(PREFILL_HASH);
  if (at < 0) return null;
  const payload = href.slice(at + PREFILL_HASH.length);
  if (!payload || payload.length > PREFILL_MAX_RAW) return null;
  if (!/^[jz]:[A-Za-z0-9_-]+$/.test(payload)) return null;
  return { payload, cleanUrl: href.slice(0, at) };
}

export function setPendingPrefill(payload: string | null): void {
  pendingPayload = payload;
}

/** 取一次就清空，避免刷新或重渲染时重复填入。 */
export function takePendingPrefill(): string | null {
  const payload = pendingPayload;
  pendingPayload = null;
  return payload;
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('browser does not support DecompressionStream');
  }
  const stream = new DecompressionStream('deflate-raw');
  // 先把读端接上再写：有的浏览器里 close() 要等读端消费完才会 resolve
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const readAll = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (!value) continue;
      chunks.push(value);
      total += value.length;
      if (total > PREFILL_MAX_JSON) throw new Error('payload too large');
    }
  })();
  const writer = stream.writable.getWriter();
  try {
    const input = new Uint8Array(bytes.length);
    input.set(bytes);
    await writer.write(input);
    const closed = writer.close();
    closed.catch(() => undefined);
    // 解压出错时 readAll 会先 reject，避免 close() 等不到读端而卡住
    await Promise.race([closed, readAll]);
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    await readAll.catch(() => undefined);
    throw err;
  }
  await readAll;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function titleFromUrl(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  const name = path.split('/').filter(Boolean).pop() ?? '';
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    decoded = name;
  }
  return decoded.replace(/\.[A-Za-z0-9]{1,8}$/, '').slice(0, TITLE_MAX);
}

function safeGithubPreviewUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim();
  if (!text || text.length > 500) return undefined;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com' || parsed.username || parsed.password) return undefined;
    if (!parsed.pathname.includes('/releases/download/') || parsed.pathname.includes('..')) return undefined;
    return text;
  } catch {
    return undefined;
  }
}

function readRow(entry: unknown, allowAssist: boolean): { url: string; title: string; assist?: AssistDraft; preview_url?: string } | null {
  const pair = Array.isArray(entry) ? entry : null;
  if (!pair) return null;
  const url = String(pair[0] ?? '').trim();
  const title = String(pair[1] ?? '').trim();
  if (!url || url.length > URL_MAX) return null;
  const parsed = parseLinkInput(url, 1);
  if (parsed.errors.length > 0 || parsed.links.length !== 1) return null;
  const link = parsed.links[0];
  if (!link) return null;
  const row: { url: string; title: string; assist?: AssistDraft; preview_url?: string } = {
    url: link,
    title: (title || titleFromUrl(link)).slice(0, TITLE_MAX),
  };
  if (allowAssist && pair[2] && typeof pair[2] === 'object' && !Array.isArray(pair[2])) {
    const assist = sanitizeAssistDraft((pair[2] as { assist?: unknown }).assist);
    if (assist) row.assist = assist;
    const previewUrl = safeGithubPreviewUrl((pair[2] as { preview_url?: unknown }).preview_url);
    if (previewUrl) row.preview_url = previewUrl;
  }
  return row;
}

/** 解析上传助手塞进 hash 的 payload，返回可填进表单的链接和标题。 */
export async function decodePrefillPayload(raw: string, maxRows: number): Promise<PrefillResult> {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('empty payload');
  const kind = trimmed.slice(0, 2);
  let jsonBytes: Uint8Array;
  if (kind === 'j:') {
    jsonBytes = base64UrlToBytes(trimmed.slice(2));
  } else if (kind === 'z:') {
    jsonBytes = await inflateRaw(base64UrlToBytes(trimmed.slice(2)));
  } else {
    throw new Error('unknown payload format');
  }
  if (jsonBytes.length > PREFILL_MAX_JSON) throw new Error('payload too large');

  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as {
    v?: number;
    rows?: unknown;
  };
  if (!parsed || !Array.isArray(parsed.rows)) throw new Error('bad payload');
  if (parsed.v !== undefined && parsed.v !== 1 && parsed.v !== 2) throw new Error('unsupported payload version');
  const allowAssist = parsed.v === 2;

  const limit = Math.max(1, Math.floor(maxRows) || 1);
  const rows: PrefillRow[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const entry of parsed.rows) {
    const row = readRow(entry, allowAssist);
    if (!row) {
      dropped += 1;
      continue;
    }
    if (seen.has(row.url)) {
      dropped += 1;
      continue;
    }
    if (rows.length >= limit) {
      dropped += 1;
      continue;
    }
    seen.add(row.url);
    rows.push(row);
  }
  return { rows, dropped };
}
