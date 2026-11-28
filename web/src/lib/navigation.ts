/**
 * 是否由浏览器「刷新」触发的页面加载。
 * 只用于搜索页：刷新后清空搜索框，SPA 内跳转（从首页搜索进来）不触发。
 */
export function isReloadNavigation(): boolean {
  try {
    const entries = performance.getEntriesByType('navigation') as unknown as Array<{ type?: string }>;
    return entries[0]?.type === 'reload';
  } catch {
    return false;
  }
}
