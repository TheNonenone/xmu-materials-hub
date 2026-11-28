const KEY = 'cd.search.recent.v1';
const MAX = 8;

/** 搜索历史只存本机，不上传服务器。 */
export function readRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX);
  } catch {
    return [];
  }
}

export function addRecentSearch(query: string): string[] {
  const value = query.trim().slice(0, 80);
  const current = readRecentSearches();
  if (!value) return current;
  const next = [value, ...current.filter((x) => x !== value)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 隐私模式下忽略
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
