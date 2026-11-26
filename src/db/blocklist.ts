export interface BlocklistHit {
  kind: 'source' | 'account' | 'keyword';
  value: string;
  note: string | null;
}

/**
 * 来源黑名单检查（DESIGN §13.4）。表为空时恒不命中；
 * 命中即拒，并写 audit_log（由调用方负责）。
 */
export async function scanText(
  db: D1Database,
  text: string,
  account: string | null,
): Promise<BlocklistHit | null> {
  const rows = await db.prepare('SELECT kind, value, note FROM blocklist').all<BlocklistHit>();
  const list = rows.results ?? [];
  if (list.length === 0) return null;
  const haystack = text.toLowerCase();
  const accountLc = (account ?? '').toLowerCase();
  for (const row of list) {
    const needle = row.value.toLowerCase().trim();
    if (!needle) continue;
    if (row.kind === 'account') {
      if (accountLc && accountLc === needle) return row;
      continue;
    }
    if (haystack.includes(needle)) return row;
  }
  return null;
}
