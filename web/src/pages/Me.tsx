import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, StatusPill, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES, STATUS_HINTS, type MaterialType, type SubmissionStatus } from '../../../shared/types';
import { termLabel } from '../../../shared/naming';

interface MineItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  term: string;
  material_type: MaterialType;
  status: SubmissionStatus;
  asset_name: string;
  asset_size: number;
  download_url: string;
  sha256: string;
  tags: string[];
  source_type: string;
  created_at: number;
  updated_at: number;
  published_at: number | null;
  needs_arbitration: number;
  reject_reasons: { reason_codes: string[]; notes: string | null; created_at: number }[];
}

export default function Me() {
  useDocumentTitle('我的提交');
  const { user, refresh } = useAuth();
  const [github, setGithub] = useState(user?.github_login ?? '');
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const { data, error, loading, reload } = useAsync<{ items: MineItem[] }>(
    () => api.get<{ items: MineItem[] }>('/api/submissions/mine'),
    [],
  );

  async function saveGithub() {
    setSaving(true);
    setProfileError(null);
    setSaved(false);
    try {
      await api.patch('/api/me', { github_login: github });
      await refresh();
      setSaved(true);
    } catch (err) {
      setProfileError(err);
    } finally {
      setSaving(false);
    }
  }

  const items = data?.items ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>我的提交</h1>
          <p className="sub">{user?.edu_email} · 角色：{roleLabel(user?.role)}</p>
        </div>
        <Link className="btn btn-primary" to="/submit">
          分享新的笔记
        </Link>
      </div>

      <Card>
        <h2 style={{ fontSize: 17, marginBottom: 6 }}>GitHub 用户名</h2>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Release 预填链接需要它。改 GitHub 账号时记得回来更新，否则链接会指错人。
        </p>
        <div className="row">
          <input
            className="input"
            style={{ maxWidth: 280 }}
            value={github}
            onChange={(e) => setGithub(e.target.value.replace(/^@/, ''))}
            placeholder="GitHub 用户名"
          />
          <button className="btn btn-ghost" onClick={saveGithub} disabled={saving || !github}>
            {saving ? '保存中…' : '保存'}
          </button>
          {saved ? <span className="badge badge-green">已保存</span> : null}
        </div>
        {profileError ? <div className="mt-1"><ErrorBox error={profileError} /></div> : null}
      </Card>

      <div className="section-title">
        <h2>提交记录</h2>
        <p>共 {items.length} 条</p>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <Empty
          title="还没有提交过资料"
          hint="整理好的笔记，值得让下一届少走一点弯路。"
          action={
            <Link className="btn btn-primary" to="/submit">
              开始分享
            </Link>
          }
        />
      ) : (
        <div className="stack">
          {items.map((item) => (
            <Card key={item.id}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <StatusPill status={item.status} />
                    {item.needs_arbitration === 1 ? <span className="badge badge-blue">仲裁中</span> : null}
                    <span className="badge badge-lamp">
                      {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}
                    </span>
                  </div>
                  <h3 style={{ fontSize: 17, marginTop: 8 }}>
                    {item.status === 'published' ? <Link to={`/m/${item.id}`}>{item.title}</Link> : item.title}
                  </h3>
                  <p className="meta muted small">
                    {item.course_code}
                    {item.course_name ? ` · ${item.course_name}` : ''} · {termLabel(item.term)} ·{' '}
                    {formatBytes(item.asset_size)} · 提交于 {formatDate(item.created_at, true)}
                  </p>
                  <p className="tiny muted mt-1">{STATUS_HINTS[item.status]}</p>
                </div>
                <div className="item-links">
                  {item.status === 'published' ? (
                    <a className="btn btn-ghost btn-sm" href={item.download_url} target="_blank" rel="noreferrer noopener">
                      打开 Release
                    </a>
                  ) : null}
                  {item.status === 'rejected' || (item.status === 'pending' && item.needs_arbitration === 0) ? (
                    <Link className="btn btn-ghost btn-sm" to={`/me/${item.id}/edit`}>
                      修改并重提
                    </Link>
                  ) : null}
                </div>
              </div>

              {item.reject_reasons.length > 0 ? (
                <div className="notice notice-danger mt-2">
                  <strong>驳回理由</strong>
                  {item.reject_reasons.map((r, i) => (
                    <p key={i} style={{ marginTop: 6 }}>
                      {r.reason_codes.join('、')}
                      {r.notes ? `：${r.notes}` : ''}
                      <span className="tiny muted">（{formatDate(r.created_at)}）</span>
                    </p>
                  ))}
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function roleLabel(role?: string): string {
  if (role === 'admin') return '管理员';
  if (role === 'reviewer') return '审核员';
  return '学生';
}
