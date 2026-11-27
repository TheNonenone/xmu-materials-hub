import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading, formatDate } from '../ui';

interface Announcement {
  title: string;
  body: string;
  updated_at: number;
}

export default function AdminAnnouncement() {
  useDocumentTitle('首页公告');
  const { data, error, loading, reload } = useAsync<{ announcement: Announcement | null }>(
    () => api.get<{ announcement: Announcement | null }>('/api/announcement'),
    [],
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setTitle(data?.announcement?.title ?? '');
    setBody(data?.announcement?.body ?? '');
  }, [data?.announcement?.title, data?.announcement?.body]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.post('/api/owner/announcement', { title, body });
      setNotice('已更新首页公告。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!window.confirm('清空首页公告？首页会显示「暂无」。')) return;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.del('/api/owner/announcement');
      setTitle('');
      setBody('');
      setNotice('已清空首页公告。');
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
          <h1>首页公告</h1>
          <p className="sub">直接改首页「公告」区域的内容；访客无需登录也能看到。</p>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : (
        <div className="stack">
          {notice ? <div className="notice notice-ok">{notice}</div> : null}
          {formError ? <ErrorBox error={formError} /> : null}
          <Card>
            <form className="stack" onSubmit={save}>
              <Field label="公告标题" required>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  placeholder="例如：资料收录范围调整"
                />
              </Field>
              <Field label="公告内容" required hint="纯文本，换行会保留；建议控制在一两百字以内。">
                <textarea
                  className="input"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={7}
                  maxLength={2000}
                />
              </Field>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={clear}
                  disabled={busy || (!data?.announcement && !title && !body)}
                >
                  清空公告
                </button>
                <button className="btn btn-primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>
                  {busy ? '保存中…' : '保存公告'}
                </button>
              </div>
            </form>
          </Card>

          <div className="section-title">
            <h2>当前公告</h2>
          </div>
          <Card>
            {data?.announcement ? (
              <>
                <div className="row-between">
                  <strong>{data.announcement.title}</strong>
                  <span className="tiny muted">更新于 {formatDate(data.announcement.updated_at, true)}</span>
                </div>
                <p className="small mt-1" style={{ whiteSpace: 'pre-wrap' }}>{data.announcement.body}</p>
              </>
            ) : (
              <span className="muted">暂无公告</span>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
