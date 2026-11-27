import type { QuotaInfo } from '../shared/types';
import type { UserRow } from './db/types';

export const BASE_DAILY_LIMIT = 16;
export const BASE_MONTHLY_LIMIT = 150;
export const DAILY_BONUS_PER_UPLOAD = 2;
export const MONTHLY_BONUS_PER_UPLOAD = 5;
export const DAILY_BONUS_MAX = 20;
export const MONTHLY_BONUS_MAX = 50;
const CN_OFFSET = 8 * 60 * 60;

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
): QuotaInfo {
  const dailyBonus = Math.min(publishedCount * DAILY_BONUS_PER_UPLOAD, DAILY_BONUS_MAX);
  const monthlyBonus = Math.min(publishedCount * MONTHLY_BONUS_PER_UPLOAD, MONTHLY_BONUS_MAX);
  const overrideDaily = user.quota_daily_limit ?? null;
  const overrideMonthly = user.quota_monthly_limit ?? null;
  const dailyLimit = overrideDaily ?? BASE_DAILY_LIMIT + dailyBonus;
  const monthlyLimit = overrideMonthly ?? BASE_MONTHLY_LIMIT + monthlyBonus;
  return {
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
  const [user, published, daily, monthly] = await Promise.all([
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
  ]);
  return makeQuota(
    {
      quota_daily_limit: user?.quota_daily_limit ?? null,
      quota_monthly_limit: user?.quota_monthly_limit ?? null,
    },
    published?.n ?? 0,
    daily?.n ?? 0,
    monthly?.n ?? 0,
  );
}

/** 后台用户列表批量算额度，避免 N+1 */
export async function getQuotasForUsers(
  db: D1Database,
  users: UserRow[],
  now: number,
): Promise<Map<string, QuotaInfo>> {
  const result = new Map<string, QuotaInfo>();
  if (users.length === 0) return result;
  const ids = users.map((u) => u.id);
  const placeholders = ids.map(() => '?').join(',');
  const dayStart = shanghaiDayStart(now);
  const monthStart = shanghaiMonthStart(now);

  const [publishedRows, eventRows] = await Promise.all([
    db
      .prepare(
        `SELECT submitter_id AS id, COUNT(*) AS n FROM submissions
         WHERE status = 'published' AND submitter_id IN (${placeholders})
         GROUP BY submitter_id`,
      )
      .bind(...ids)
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
      .bind(dayStart, monthStart, ...ids)
      .all<{ id: string; daily: number; monthly: number }>(),
  ]);

  const publishedMap = new Map((publishedRows.results ?? []).map((r) => [r.id, r.n]));
  const eventMap = new Map((eventRows.results ?? []).map((r) => [r.id, r]));
  for (const user of users) {
    const ev = eventMap.get(user.id);
    result.set(
      user.id,
      makeQuota(user, publishedMap.get(user.id) ?? 0, ev?.daily ?? 0, ev?.monthly ?? 0),
    );
  }
  return result;
}
