import type { QuotaInfo } from '../shared/types';
import type { UserRow } from './db/types';

export const BASE_DAILY_LIMIT = 16;
export const BASE_MONTHLY_LIMIT = 150;
export const DAILY_BONUS_PER_UPLOAD = 2;
export const MONTHLY_BONUS_PER_UPLOAD = 5;
export const DAILY_BONUS_MAX = 20;
export const MONTHLY_BONUS_MAX = 50;
const CN_OFFSET = 8 * 60 * 60;
const ENABLED_KEY = 'download_quota_enabled';

export async function isDownloadQuotaEnabled(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare('SELECT value FROM site_settings WHERE key = ?')
    .bind(ENABLED_KEY)
    .first<{ value: string }>();
  return row?.value === '1';
}

export async function setDownloadQuotaEnabled(
  db: D1Database,
  enabled: boolean,
  updatedBy: string | null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_at, updated_by)
       VALUES (?, ?, unixepoch(), ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(ENABLED_KEY, enabled ? '1' : '0', updatedBy)
    .run();
}

/** 每天 0 点按北京时间重置 */
export function shanghaiDayStart(now: number): number {
  return Math.floor((now + CN_OFFSET) / 86400) * 86400 - CN_OFFSET;
}

/** 每月 1 日 0 点按北京时间重置 */
export function shanghaiMonthStart(now: number): number {
  const d = new Date((now + CN_OFFSET) * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 - CN_OFFSET;
}

function makeQuota(
  user: Pick<UserRow, 'quota_daily_limit' | 'quota_monthly_limit'>,
  publishedCount: number,
  dailyUsed: number,
  monthlyUsed: number,
  enabled: boolean,
): QuotaInfo {
  const dailyBonus = Math.min(publishedCount * DAILY_BONUS_PER_UPLOAD, DAILY_BONUS_MAX);
  const monthlyBonus = Math.min(publishedCount * MONTHLY_BONUS_PER_UPLOAD, MONTHLY_BONUS_MAX);
  const overrideDaily = user.quota_daily_limit ?? null;
  const overrideMonthly = user.quota_monthly_limit ?? null;
  const dailyLimit = overrideDaily ?? BASE_DAILY_LIMIT + dailyBonus;
  const monthlyLimit = overrideMonthly ?? BASE_MONTHLY_LIMIT + monthlyBonus;
  return {
    enabled,
    daily_limit: dailyLimit,
    daily_used: dailyUsed,
    daily_remaining: Math.max(0, dailyLimit - dailyUsed),
    monthly_limit: monthlyLimit,
    monthly_used: monthlyUsed,
    monthly_remaining: Math.max(0, monthlyLimit - monthlyUsed),
    daily_bonus: dailyBonus,
    monthly_bonus: monthlyBonus,
    published_count: publishedCount,
    override_daily: overrideDaily,
    override_monthly: overrideMonthly,
  };
}

export async function getQuota(db: D1Database, userId: string, now: number): Promise<QuotaInfo> {
  const dayStart = shanghaiDayStart(now);
  const monthStart = shanghaiMonthStart(now);
  const [user, published, daily, monthly, enabled] = await Promise.all([
    db
      .prepare('SELECT quota_daily_limit, quota_monthly_limit FROM users WHERE id = ?')
      .bind(userId)
      .first<{ quota_daily_limit: number | null; quota_monthly_limit: number | null }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM submissions WHERE submitter_id = ? AND status = 'published'")
      .bind(userId)
      .first<{ n: number }>(),
    db
      .prepare('SELECT COUNT(*) AS n FROM download_events WHERE user_id = ? AND created_at >= ?')
      .bind(userId, dayStart)
      .first<{ n: number }>(),
    db
      .prepare('SELECT COUNT(*) AS n FROM download_events WHERE user_id = ? AND created_at >= ?')
      .bind(userId, monthStart)
      .first<{ n: number }>(),
    isDownloadQuotaEnabled(db),
  ]);
  return makeQuota(
    {
      quota_daily_limit: user?.quota_daily_limit ?? null,
      quota_monthly_limit: user?.quota_monthly_limit ?? null,
    },
    published?.n ?? 0,
    daily?.n ?? 0,
    monthly?.n ?? 0,
    enabled,
  );
}

/** 后台用户列表批量算额度，避免 N+1；D1 的 SQL 变量上限是 100，按 50 一批查询。 */
export async function getQuotasForUsers(
  db: D1Database,
  users: UserRow[],
  now: number,
): Promise<Map<string, QuotaInfo>> {
  const result = new Map<string, QuotaInfo>();
  if (users.length === 0) return result;
  const ids = users.map((u) => u.id);
  const dayStart = shanghaiDayStart(now);
  const monthStart = shanghaiMonthStart(now);
  const enabled = await isDownloadQuotaEnabled(db);

  const publishedMap = new Map<string, number>();
  const eventMap = new Map<string, { daily: number; monthly: number }>();
  const CHUNK = 50;
  for (let start = 0; start < ids.length; start += CHUNK) {
    const chunk = ids.slice(start, start + CHUNK);
    const placeholders = chunk.map(() => '?').join(',');
    const [publishedRows, eventRows] = await Promise.all([
      db
        .prepare(
          `SELECT submitter_id AS id, COUNT(*) AS n FROM submissions
           WHERE status = 'published' AND submitter_id IN (${placeholders})
           GROUP BY submitter_id`,
        )
        .bind(...chunk)
        .all<{ id: string; n: number }>(),
      db
        .prepare(
          `SELECT user_id AS id,
             SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS daily,
             COUNT(*) AS monthly
           FROM download_events
           WHERE created_at >= ? AND user_id IN (${placeholders})
           GROUP BY user_id`,
        )
        .bind(dayStart, monthStart, ...chunk)
        .all<{ id: string; daily: number; monthly: number }>(),
    ]);
    for (const row of publishedRows.results ?? []) publishedMap.set(row.id, row.n);
    for (const row of eventRows.results ?? []) eventMap.set(row.id, row);
  }

  for (const user of users) {
    const ev = eventMap.get(user.id);
    result.set(
      user.id,
      makeQuota(user, publishedMap.get(user.id) ?? 0, ev?.daily ?? 0, ev?.monthly ?? 0, enabled),
    );
  }
  return result;
}
