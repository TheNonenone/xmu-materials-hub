/** 时间统一用「秒」存 D1（INTEGER），前端展示时再乘 1000。 */
export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function inFuture(sec: number | null | undefined): boolean {
  return typeof sec === 'number' && sec > nowSec();
}

export function formatDate(sec: number | null | undefined, withTime = false): string {
  if (!sec) return '—';
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}` : base;
}
