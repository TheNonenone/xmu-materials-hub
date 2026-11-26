import { createSHA256 } from 'hash-wasm';

const CHUNK = 8 * 1024 * 1024;

/**
 * 流式 SHA-256：分块读文件，内存里只留 8MB。
 * 不能用 crypto.subtle.digest——那需要整个文件进内存，500MB 会崩标签页。
 */
export async function hashFile(file: Blob, onProgress?: (ratio: number) => void): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  const total = Math.max(1, file.size);
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const buf = await file.slice(offset, offset + CHUNK).arrayBuffer();
    hasher.update(new Uint8Array(buf));
    onProgress?.(Math.min(1, (offset + buf.byteLength) / total));
  }
  if (file.size === 0) hasher.update(new Uint8Array(0));
  return hasher.digest('hex');
}
