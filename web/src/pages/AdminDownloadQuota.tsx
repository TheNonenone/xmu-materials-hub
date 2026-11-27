import { useState } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Loading } from '../ui';

interface DownloadQuotaSetting {
  enabled: boolean;
  base_daily: number;
  base_monthly: number;
  daily_bonus_per_upload: number;
  monthly_bonus_per_upload: number;
  daily_bonus_max: number;
  monthly_bonus_max: number;
}

export default function AdminDownloadQuota() {
  useDocumentTitle('下载额度');
  const { data, error, loading, reload } = useAsync<DownloadQuotaSetting>(
    () => api.get<DownloadQuotaSetting>('/api/download-quota'),
    [],
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  async function toggle() {
    if (!data) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post('/api/owner/download-quota', { enabled: !data.enabled });
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>下载额度</h1>
          <p className="sub">可以一键启停；停用期间不限制下载，也不再累计下载事件。</p>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : data ? (
        <div className="stack">
          {actionError ? <ErrorBox error={actionError} /> : null}
          <Card>
            <div className="row-between">
              <div>
                <b>当前状态</b>
                <div className="tiny muted">
                  {data.enabled ? '已启用：按每日/每月额度限制下载' : '已停用：所有登录用户下载不受次数限制'}
                </div>
              </div>
              <span className={`badge ${data.enabled ? 'badge-green' : 'badge-blue'}`}>
                {data.enabled ? '已启用' : '已停用'}
              </span>
            </div>
            <div className="row mt-3">
              <button className={`btn ${data.enabled ? 'btn-danger' : 'btn-primary'}`} onClick={toggle} disabled={busy}>
                {busy ? '处理中…' : data.enabled ? '停用下载额度' : '启用下载额度'}
              </button>
            </div>
          </Card>

          <Card>
            <b>启用后的规则</b>
            <ul className="small muted" style={{ margin: '10px 0 0', paddingLeft: 20 }}>
              <li>基础额度：每日 {data.base_daily} 次、每月 {data.base_monthly} 次。</li>
              <li>
                每份已发布资料：每日 +{data.daily_bonus_per_upload}（最多 +{data.daily_bonus_max}），每月 +
                {data.monthly_bonus_per_upload}（最多 +{data.monthly_bonus_max}）。
              </li>
              <li>按北京时间每天 0 点 / 每月 1 日重置。</li>
              <li>单个用户的额度仍可在「用户与角色」里手动调整。</li>
            </ul>
          </Card>
        </div>
      ) : null}
    </>
  );
}
