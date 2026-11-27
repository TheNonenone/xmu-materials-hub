import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Field, Loading, formatDate } from '../ui';

interface OwnerMessage {
  id: string;
  title: string;
  body: string;
  created_at: number;
  read_count: number;
}

export default function AdminMessages() {
  useDocumentTitle('站内信息');
  const { data, error, loading, reload } = useAsync<{ items: OwnerMessage[] }>(
    () => api.get<{ items: OwnerMessage[] }>('/api/owner/messages'),
    [],
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.post('/api/owner/messages', { title, body });
      window.dispatchEvent(new Event('cd-unread'));
      setTitle('');
      setBody('');
      setNotice('已发送给所有用户');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>站内信息</h1>
          <p className="sub">发给全站用户的站内通知；用户会在「信息」里看到未读提示。</p>
        </div>
      </div>

      {notice ? <div className="notice notice-success" style={{ marginBottom: 12 }}>{notice}</div> : null}

      <Card>
        <h2 style={{ fontSize: 17, marginBottom: 10 }}>发一条</h2>
        {formError ? <div style={{ marginBottom: 12 }}><ErrorBox error={formError} /></div> : null}
        <form className="stack" onSubmit={send}>
          <Field label="标题" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="例如：资料收录范围调整" />
          </Field>
          <Field label="内容" required hint="纯文本，换行会保留">
            <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={2000} />
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>
              {busy ? '发送中…' : '发送'}
            </button>
          </div>
        </form>
      </Card>

      <div className="section-title">
        <h2>已发送</h2>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="还没有发过信息" />
      ) : (
        <div className="stack">
          {data.items.map((m) => (
            <Card key={m.id}>
              <div className="row-between">
                <strong>{m.title}</strong>
                <span className="tiny muted">
                  {formatDate(m.created_at, true)} · {m.read_count} 人已读
                </span>
              </div>
              <p className="small mt-1" style={{ whiteSpace: 'pre-wrap' }}>
                {m.body}
              </p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
