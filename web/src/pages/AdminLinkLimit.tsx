import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading, formatDate } from '../ui';

interface LimitInfo {
  limit: number;
  custom: boolean;
  updated_at: number | null;
  default_limit: number;
}

export default function AdminLinkLimit() {
  useDocumentTitle('链接提交额度');
  const { data, error, loading, reload } = useAsync<LimitInfo>(
    () => api.get<LimitInfo>('/api/link-limit'),
    [],
  );
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setValue(data?.custom ? String(data.limit) : '');
  }, [data?.custom, data?.limit]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.post('/api/owner/link-limit', { limit: Number(value) });
      setNotice('每日链接提交上限已更新。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm(`恢复为默认每天 ${data?.default_limit ?? 100} 个链接？`)) return;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.del('/api/owner/link-limit');
      setValue('');
      setNotice('已恢复默认额度。');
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
          <h1>链接提交额度</h1>
          <p className="sub">限制每个用户每天最多能提交多少条链接资料。</p>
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
                <b>当前每日上限</b>
                <div className="tiny muted">
                  {data?.limit} 个链接
                  {data?.custom ? ' · 手动设置' : ' · 默认值'}
                  {data?.updated_at ? ` · 更新于 ${formatDate(data.updated_at, true)}` : ''}
                </div>
              </div>
            </div>
            <p className="small muted mt-2">
              每天按北京时间 0 点重置。用户每提交一条链接计 1 个，审核通过前也会占用当日额度。
            </p>
          </Card>

          <Card>
            <form className="stack" onSubmit={save}>
              <Field
                label="每天最多提交链接数"
                required
                hint="范围 1–1000；默认 100。"
              >
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={1000}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={String(data?.default_limit ?? 100)}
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
                <button className="btn btn-primary" type="submit" disabled={busy || !value.trim()}>
                  {busy ? '保存中…' : '保存额度'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
