import { afterEach, describe, expect, it, vi } from 'vitest';
import { isReloadNavigation } from '../web/src/lib/navigation';

afterEach(() => vi.restoreAllMocks());

describe('搜索页刷新判定', () => {
  it('reload 返回 true', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload' }] as never);
    expect(isReloadNavigation()).toBe(true);
  });

  it('普通导航与空数据返回 false', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate' }] as never);
    expect(isReloadNavigation()).toBe(false);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([] as never);
    expect(isReloadNavigation()).toBe(false);
  });
});
