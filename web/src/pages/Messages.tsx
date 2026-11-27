import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, formatDate } from '../ui';
import type { MessageItem } from '../../../shared/types';

export default function Messages() {
  useDocumentTitle('信息');
  const { data, error, loading, reload } = useAsync<{ items: MessageItem[]; unread: number }>(
    () => api.get<{ items: MessageItem[]; unread: number }>('/api/messages'),
    [],
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function read(item: MessageItem) {
    setOpen(item.id);
    if (item.read) return;
    setBusy(item.id);
    try {
      await api.post(`/api/messages/${item.id}/read`);
      window.dispatchEvent(new Event('cd-unread'));
      reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>信息</h1>
          <p className="sub">来自站长的通知{data && data.unread > 0 ? ` · ${data.unread} 条未读` : ''}</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={reload}>
          刷新
        </button>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="还没有信息" hint="站长发布通知后会出现在这里。" />
      ) : (
        <div className="stack">
          {data.items.map((m) => (
            <Card key={m.id}>
              <button
                type="button"
                className="row-between"
                style={{ width: '100%', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}
                onClick={() => read(m)}
              >
                <span className="row" style={{ gap: 8 }}>
                  {!m.read ? <span className="badge badge-lamp">未读</span> : null}
                  <strong style={{ fontSize: 16 }}>{m.title}</strong>
                </span>
                <span className="tiny muted">
                  {formatDate(m.created_at, true)}
                  {busy === m.id ? ' · 保存中' : ''}
                </span>
              </button>
              {open === m.id || m.read ? (
                <p className="mt-2" style={{ whiteSpace: 'pre-wrap' }}>
                  {m.body}
                </p>
              ) : null}
              {open !== m.id && !m.read ? (
                <p className="tiny muted mt-1">点击展开</p>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <p className="tiny muted mt-3">
        信息只在本站展示，不会发邮件。若有版权异议，请走 <Link to="/rights">权利通道</Link>。
      </p>
    </>
  );
}
