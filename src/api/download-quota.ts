import type { ApiContext } from '../env';
import { fail, json, readJson } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireOwner } from '../auth/guard';
import { writeAudit } from '../db/audit';
import {
  isDownloadQuotaEnabled,
  setDownloadQuotaEnabled,
  BASE_DAILY_LIMIT,
  BASE_MONTHLY_LIMIT,
  DAILY_BONUS_PER_UPLOAD,
  MONTHLY_BONUS_PER_UPLOAD,
  DAILY_BONUS_MAX,
  MONTHLY_BONUS_MAX,
} from '../quota';

export async function getDownloadQuotaSetting(c: ApiContext): Promise<Response> {
  return json({
    enabled: await isDownloadQuotaEnabled(c.env.DB),
    base_daily: BASE_DAILY_LIMIT,
    base_monthly: BASE_MONTHLY_LIMIT,
    daily_bonus_per_upload: DAILY_BONUS_PER_UPLOAD,
    monthly_bonus_per_upload: MONTHLY_BONUS_PER_UPLOAD,
    daily_bonus_max: DAILY_BONUS_MAX,
    monthly_bonus_max: MONTHLY_BONUS_MAX,
  });
}

export async function toggleDownloadQuota(c: ApiContext): Promise<Response> {
  const owner = await requireOwner(c.env, c.request);
  const body = await readJson<{ enabled?: unknown }>(c.request);
  if (typeof body.enabled !== 'boolean') fail(400, 'BAD_REQUEST', 'enabled 必须是 true 或 false');
  const now = nowSec();
  await setDownloadQuotaEnabled(c.env.DB, body.enabled, owner.id);
  await writeAudit(c.env.DB, {
    actorId: owner.id,
    action: body.enabled ? 'download_quota_enabled' : 'download_quota_disabled',
    targetType: 'setting',
    targetId: 'download_quota_enabled',
    payload: {},
    now,
  });
  return json({ ok: true, enabled: body.enabled });
}
