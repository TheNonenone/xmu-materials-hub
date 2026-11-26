import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashFile } from '../web/src/lib/hash';

function nodeHash(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

describe('流式 SHA-256 (DESIGN §4.2)', () => {
  it('与 node:crypto 结果一致', async () => {
    const buf = Buffer.alloc(5 * 1024 * 1024 + 12345);
    for (let i = 0; i < buf.length; i += 1) buf[i] = i % 251;
    const blob = new Blob([buf]);
    const got = await hashFile(blob);
    expect(got).toBe(nodeHash(buf));
  });

  it('跨多个 8MB 分块仍然正确（模拟大文件）', async () => {
    const size = 40 * 1024 * 1024 + 7;
    const buf = Buffer.alloc(size, 7);
    const blob = new Blob([buf]);
    const progress: number[] = [];
    const got = await hashFile(blob, (p) => progress.push(p));
    expect(got).toBe(nodeHash(buf));
    expect(progress.length).toBeGreaterThan(1);
    expect(progress[progress.length - 1]).toBeCloseTo(1, 6);
  });

  it('空文件也能算出哈希', async () => {
    const got = await hashFile(new Blob([]));
    expect(got).toBe(nodeHash(Buffer.alloc(0)));
  });
});
