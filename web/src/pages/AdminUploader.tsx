import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading, formatDate } from '../ui';

interface UploaderLink {
  url: string;
  default_url: string;
  custom: boolean;
  updated_at: number | null;
}

export default function AdminUploader() {
  useDocumentTitle('上传助手下载');
  const { data, error, loading, reload } = useAsync<UploaderLink>(
    () => api.get<UploaderLink>('/api/uploader'),
    [],
  );
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setUrl(data?.custom ? data.url : '');
  }, [data?.custom, data?.url]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.post('/api/owner/uploader', { url });
      setNotice('下载链接已更新。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm('恢复为站内默认的 /downloads/chuandeng-uploader.zip？')) return;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.del('/api/owner/uploader');
      setUrl('');
      setNotice('已恢复默认下载链接。');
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
          <h1>上传助手下载</h1>
          <p className="sub">管理上传页面「下载上传助手」按钮指向的地址。</p>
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
            <div className="row-between">
              <div>
                <b>当前下载链接</b>
                <div className="tiny muted">
                  {data?.custom ? '自定义链接' : '站内默认文件'}
                  {data?.updated_at ? ` · 更新于 ${formatDate(data.updated_at, true)}` : ''}
                </div>
              </div>
              <a className="btn btn-ghost btn-sm" href={data?.url} target="_blank" rel="noreferrer noopener">
                打开链接
              </a>
            </div>
            <p className="mono tiny mt-2" style={{ wordBreak: 'break-all' }}>{data?.url}</p>
            <p className="tiny muted mt-1">默认：{data?.default_url}</p>
          </Card>

          <Card>
            <form className="stack" onSubmit={save}>
              <Field
                label="自定义下载链接"
                hint="留空不会保存；支持 https:// 外链或以 / 开头的站内路径。"
              >
                <input
                  className="input"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={data?.default_url}
                  maxLength={500}
                />
              </Field>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={reset}
                  disabled={busy || !data?.custom}
                >
                  恢复默认
                </button>
                <button className="btn btn-primary" type="submit" disabled={busy || !url.trim()}>
                  {busy ? '保存中…' : '保存链接'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
