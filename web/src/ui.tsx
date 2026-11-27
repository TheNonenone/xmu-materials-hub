import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ErrorCode, SubmissionStatus } from '../../shared/types';
import { STATUS_LABELS } from '../../shared/types';
import { ApiError } from './api';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function Card({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx('card', className)} style={style}>
      {children}
    </div>
  );
}

export function LampMark({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false">
      <path d="M32 8c5 7 9 12 9 19a9 9 0 1 1-18 0c0-7 4-12 9-19Z" fill="currentColor" />
      <path d="M32 21c2.4 3.3 4.2 5.7 4.2 8.6a4.2 4.2 0 1 1-8.4 0c0-2.9 1.8-5.3 4.2-8.6Z" fill="var(--lamp-soft)" />
      <rect x="22" y="40" width="20" height="4" rx="2" fill="currentColor" />
      <rect x="25" y="47" width="14" height="3.5" rx="1.75" fill="currentColor" />
      <rect x="28" y="53" width="8" height="3" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div
        className={cx('modal', wide && 'modal-wide')}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h3>{title}</h3>
        <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        {children}
      </div>
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{children}</h2>
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}

export function Field({
  label,
  hint,
  required,
  children,
  error,
}: {
  label: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  error?: string | null;
}) {
  return (
    <label className={cx('field', error && 'field-error')}>
      <span className="field-label">
        {label}
        {required ? <em className="req">必填</em> : null}
      </span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
      {error ? <span className="field-msg">{error}</span> : null}
    </label>
  );
}

export function StatusPill({ status }: { status: SubmissionStatus }) {
  return <span className={cx('pill', `pill-${status}`)}>{STATUS_LABELS[status] ?? status}</span>;
}

export function Empty({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-mark" aria-hidden>
        <LampMark size={22} />
      </div>
      <p className="empty-title">{title}</p>
      {hint ? <p className="empty-hint">{hint}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function Spinner({ label = '加载中' }: { label?: string }) {
  return (
    <span className="spinner">
      <span className="spinner-dot" aria-hidden />
      {label}…
    </span>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const code: ErrorCode | null = error instanceof ApiError ? error.code : null;
  const message = error instanceof Error ? error.message : '出错了';
  return (
    <div className="error-box" role="alert">
      <div>
        <strong>{message}</strong>
        {code ? <span className="error-code">{code}</span> : null}
      </div>
      {onRetry ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}

export function Pager({
  page,
  size,
  total,
  onChange,
}: {
  page: number;
  size: number;
  total: number;
  onChange: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        上一页
      </button>
      <span className="pager-info">
        {page} / {pages}
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        下一页
      </button>
    </div>
  );
}

export function LoginGate({ next }: { next?: string }) {
  return (
    <Card className="gate">
      <h2>登录后才能看具体条目</h2>
      <p>
        传灯只对厦大在校学生开放。用 <code>@stu.xmu.edu.cn</code> 邮箱收一个验证码即可，不需要注册，也不需要授权任何东西。
      </p>
      <Link className="btn btn-primary" to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`}>
        用校园邮箱登录
      </Link>
    </Card>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <div className="loading-row">
      <Spinner label={label} />
    </div>
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function formatDate(sec: number | null | undefined, withTime = false): string {
  if (!sec) return '—';
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}` : base;
}

export function relativeTime(sec: number | null | undefined): string {
  if (!sec) return '—';
  const diff = Date.now() / 1000 - sec;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return formatDate(sec);
}
