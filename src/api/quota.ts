import type { ApiContext } from '../env';
import { json } from '../lib/http';
import { nowSec } from '../lib/time';
import { requireUser } from '../auth/guard';
import { getQuota } from '../quota';

export async function myQuota(c: ApiContext): Promise<Response> {
  const user = await requireUser(c.env, c.request);
  return json({ quota: await getQuota(c.env.DB, user.id, nowSec()) });
}
