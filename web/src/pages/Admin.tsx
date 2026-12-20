import { useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Field, Loading, Modal, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES } from '../../../shared/types';
import { ACTION_LABELS, OwnerVerdict, adminNav } from './AdminParts';
import { AuditPage, RightsPage, SubmissionsPage, SuggestionsPage, UsersPage } from './AdminManage';
import AdminBulkApprove from './AdminBulkApprove';
import AdminQuiz from './AdminQuiz';
import AdminAnnouncement from './AdminAnnouncement';
import AdminUploader from './AdminUploader';
import AdminLinkLimit from './AdminLinkLimit';
import AdminDownloadQuota from './AdminDownloadQuota';
import AdminMessages from './AdminMessages';

interface Overview {
  stats: {
    pending: number;
    arbitrations: number;
    openClaims: number;
    published: number;
    suspended: number;
    users: number;
    probation: number;
    whitelistActive: number;
  };
  recent_audit: AuditItem[];
}

interface AuditItem {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  created_at: number;
  payload: Record<string, unknown> | null;
}

interface ArbitrationItem {
  id: string;
  title: string;
  course_code: string;
  material_type: string;
  submitter_github: string | null;
  created_at: number;
  asset_size: number;
  content_kind: 'github' | 'link';
  source_type: string;
}

interface ArbitrationDetail {
  item: {
    id: string;
    title: string;
    description: string | null;
    course_code: string;
    course_name: string | null;
    teacher: string | null;
    material_type: string;
    tags: string[];
    quoted_sources: Record<string, unknown> | null;
    source_type: string;
    evidence_url: string | null;
    download_url: string;
    asset_name: string;
    asset_size: number;
    sha256: string;
    repo_owner: string;
    repo_name: string;
    tag: string;
    submitter_github: string | null;
    status: string;
    created_at: number;
    declared_at: number;
    declared_ip: string;
    verify_warnings: string[];
    verify_mocked: number;
    needs_arbitration: number;
    teacher_authorized: boolean;
    content_kind?: 'github' | 'link';
    source_url?: string | null;
  };
  reviews: {
    id: string;
    reviewer_github: string | null;
    decision: 'approve' | 'reject';
    reason_codes: string[];
    notes: string | null;
    suggested_category: string | null;
    created_at: number;
  }[];
  audit: AuditItem[];
}

export default function Admin() {
  const { user } = useAuth();
  const overview = useAsync<Overview>(() => api.get<Overview>('/api/admin/overview'), []);
  const stats = overview.data?.stats;
  const nav = adminNav.filter((item) => !item.ownerOnly || user?.is_owner);

  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="label">管理后台</div>
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <span>{item.label}</span>
            {item.countKey && stats && stats[item.countKey] > 0 ? (
              <span className="count">{stats[item.countKey]}</span>
            ) : null}
          </NavLink>
        ))}
      </aside>
      <div style={{ minWidth: 0 }}>
        <Routes>
          <Route index element={<OverviewPage data={overview.data} loading={overview.loading} error={overview.error} />} />
          <Route path="arbitrations" element={<ArbitrationsPage />} />
          <Route path="arbitrations/:id" element={<ArbitrationDetailPage />} />
          <Route path="submissions" element={<SubmissionsPage />} />
          <Route path="bulk-approve" element={<AdminBulkApprove />} />
          <Route path="rights" element={<RightsPage />} />
          <Route path="suggestions" element={<SuggestionsPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="quiz" element={<AdminQuiz />} />
          <Route path="announcement" element={<AdminAnnouncement />} />
          <Route path="uploader" element={<AdminUploader />} />
          <Route path="link-limit" element={<AdminLinkLimit />} />
          <Route path="download-quota" element={<AdminDownloadQuota />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="audit" element={<AuditPage />} />
          <Route path="*" element={<Empty title="页面不存在" hint="后台没有这个页面。" />} />
        </Routes>
      </div>
    </div>
  );
}

function OverviewPage({ data, loading, error }: { data: Overview | null; loading: boolean; error: unknown }) {
  useDocumentTitle('后台总览');
  const { user } = useAuth();
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  const s = data.stats;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>总览</h1>
          <p className="sub">
            待办、库存与最近的操作记录。已发布和已挂起是互斥状态：挂起条目暂不公开，不计入已发布。
          </p>
        </div>
      </div>
      {user?.is_owner ? (
        <div className="notice notice-info" style={{ marginBottom: 16 }}>
          你是<strong>站点所有者</strong>：在「条目管理」里可以直接一票通过 / 一票否决任何条目，
          也可以在「题库与答题」里维护转正题目。这两个入口只有你能打开。
        </div>
      ) : null}
      <div className="stat-grid">
        <Link className="stat-card" to="/admin/arbitrations" style={{ color: 'inherit' }}>
          <b className={s.arbitrations > 0 ? '' : ''}>{s.arbitrations}</b>
          <span>待仲裁（一过一拒）</span>
        </Link>
        <Link className="stat-card" to="/admin/rights" style={{ color: 'inherit' }}>
          <b className={s.openClaims > 0 ? 'alert' : ''}>{s.openClaims}</b>
          <span>待处置投诉</span>
        </Link>
        <Link className="stat-card" to="/admin/submissions?status=pending" style={{ color: 'inherit' }}>
          <b>{s.pending}</b>
          <span>待审条目</span>
        </Link>
        <Link className="stat-card" to="/admin/submissions?status=published" style={{ color: 'inherit' }}>
          <b>{s.published}</b>
          <span>已发布</span>
        </Link>
        <Link className="stat-card" to="/admin/submissions?status=suspended" style={{ color: 'inherit' }}>
          <b>{s.suspended}</b>
          <span>已挂起（暂不公开）</span>
        </Link>
        <div className="stat-card">
          <b>{s.probation}</b>
          <span>临时身份（待转正）</span>
        </div>
        <div className="stat-card">
          <b>{s.users}</b>
          <span>用户</span>
        </div>
      </div>

      <div className="section-title">
        <h2>最近操作</h2>
        <p>所有审核、状态变更、下架动作都写在这里（INV-9）</p>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>时间</th>
              <th>动作</th>
              <th>目标</th>
              <th>详情</th>
            </tr>
          </thead>
          <tbody>
            {data.recent_audit.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  还没有记录
                </td>
              </tr>
            ) : (
              data.recent_audit.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{formatDate(a.created_at, true)}</td>
                  <td>
                    <span className="badge badge-lamp">{ACTION_LABELS[a.action] ?? a.action}</span>
                  </td>
                  <td className="mono tiny">{a.target_type}/{a.target_id?.slice(0, 8)}</td>
                  <td className="tiny muted" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {a.payload ? JSON.stringify(a.payload).slice(0, 120) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ArbitrationsPage() {
  useDocumentTitle('仲裁队列');
  const { data, error, loading, reload } = useAsync<{ items: ArbitrationItem[]; total: number }>(
    () => api.get<{ items: ArbitrationItem[]; total: number }>('/api/admin/arbitrations?limit=50'),
    [],
  );
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>仲裁队列</h1>
          <p className="sub">一位审核通过、一位驳回的条目，必须由管理员终审，不能靠再找一位审核员绕过。</p>
        </div>
        <button className="btn btn-ghost" onClick={reload}>
          刷新
        </button>
      </div>
      {!data || data.items.length === 0 ? (
        <Empty title="没有待仲裁的条目" hint="审核结论不一致时才会出现在这里。" />
      ) : (
        <div className="stack">
          {data.items.map((item) => (
            <Card key={item.id}>
              <div className="row-between">
                <div>
                  <h3 style={{ fontSize: 16 }}>{item.title}</h3>
                  <p className="small muted meta">
                    {item.course_code !== 'general' ? `${item.course_code} · ` : ''}
                    {item.content_kind === 'link' ? '链接上传' : formatBytes(item.asset_size)} · 提交于{' '}
                    {formatDate(item.created_at, true)}
                  </p>
                </div>
                <Link className="btn btn-primary btn-sm" to={`/admin/arbitrations/${item.id}`}>
                  去仲裁
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function ArbitrationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync<ArbitrationDetail>(
    () => api.get<ArbitrationDetail>(`/api/admin/arbitrations/${id}`),
    [id],
  );
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<'publish' | 'reject' | null>(null);
  useDocumentTitle(data?.item.title ?? '仲裁');

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return null;
  const { item, reviews } = data;
  const sourceHref =
    item.content_kind === 'github'
      ? `https://github.com/${item.repo_owner}/${item.repo_name}/releases/tag/${item.tag}`
      : item.source_url ?? item.download_url;

  async function decide(decision: 'publish' | 'reject') {
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/api/admin/arbitrate/${id}`, { decision, notes });
      navigate('/admin/arbitrations');
    } catch (err) {
      setActionError(err);
      setBusy(false);
      setConfirm(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{item.title}</h1>
          <p className="sub">
            {item.course_code !== 'general' ? item.course_code : ''}
            {item.course_name && item.course_code !== 'general' ? ` · ${item.course_name}` : ''}
            {item.course_code !== 'general' ? ' · ' : ''}
            提交于 {formatDate(item.created_at, true)}
          </p>
        </div>
        <Link className="btn btn-ghost" to="/admin/arbitrations">
          返回队列
        </Link>
      </div>

      {actionError ? <div style={{ marginBottom: 14 }}><ErrorBox error={actionError} /></div> : null}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <Card>
          <h2 style={{ fontSize: 17, marginBottom: 10 }}>条目</h2>
          <dl className="kv">
            <dt>类型</dt>
            <dd>{MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}</dd>
            <dt>来源</dt>
            <dd>
              <a className="mono tiny" href={sourceHref} target="_blank" rel="noreferrer noopener" style={{ wordBreak: 'break-all' }}>
                {sourceHref}
              </a>
              {item.evidence_url ? (
                <>
                  {' · '}
                  <a href={item.evidence_url} target="_blank" rel="noreferrer noopener">
                    凭证
                  </a>
                </>
              ) : null}
              {item.content_kind === 'link' ? <div className="tiny muted">链接上传：需打开链接核对</div> : null}
            </dd>
            <dt>整理者</dt>
            <dd>{item.submitter_github ? `@${item.submitter_github}` : '—'}</dd>
            {item.content_kind === 'link' ? (
              <>
                <dt>上传方式</dt>
                <dd>链接（审核员需打开链接核对）</dd>
              </>
            ) : (
              <>
                <dt>文件</dt>
                <dd className="mono tiny">{item.asset_name}</dd>
                <dt>大小</dt>
                <dd>{formatBytes(item.asset_size)}</dd>
                <dt>SHA-256</dt>
                <dd className="hash">{item.sha256}</dd>
              </>
            )}
            <dt>承诺</dt>
            <dd className="tiny">
              {formatDate(item.declared_at, true)} · IP {item.declared_ip}
            </dd>
          </dl>
          {item.description ? <p className="small mt-2" style={{ whiteSpace: 'pre-wrap' }}>{item.description}</p> : null}
          <div className="row mt-2">
            <a
              className="btn btn-ghost btn-sm"
              href={item.content_kind === 'link' ? item.source_url ?? item.download_url : item.download_url}
              target="_blank"
              rel="noreferrer noopener"
            >
              打开文件
            </a>
          </div>
          {item.verify_warnings.length ? (
            <div className="notice notice-warn mt-2">
              {item.verify_warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          ) : null}
        </Card>

        <div>
          <Card>
            <h2 style={{ fontSize: 17, marginBottom: 10 }}>双方结论</h2>
            {reviews.length === 0 ? (
              <p className="muted small">还没有审核结论。</p>
            ) : (
              reviews.map((r) => (
                <div key={r.id} className="review-note" style={{ marginBottom: 14 }}>
                  <p className="small">
                    <strong>{r.decision === 'approve' ? '✓ 通过' : '✗ 驳回'}</strong> ·{' '}
                    {r.reviewer_github ? `@${r.reviewer_github}` : '审核员'} · {formatDate(r.created_at, true)}
                  </p>
                  {r.reason_codes.length ? (
                    <p className="tiny muted">理由码：{r.reason_codes.join('、')}</p>
                  ) : null}
                  {r.suggested_category ? <p className="tiny muted">建议分类：{r.suggested_category}</p> : null}
                  {r.notes ? <p className="small">{r.notes}</p> : null}
                </div>
              ))
            )}
          </Card>

          <Card className="mt-2">
            <h2 style={{ fontSize: 17, marginBottom: 10 }}>终审</h2>
            <Field label="理由（必填，会写进审计日志）">
              <textarea
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="例如：内容实为教材整章扫描，按 INV-11 驳回。"
              />
            </Field>
            <div className="row mt-2">
              <button
                className="btn btn-primary"
                disabled={busy || !notes.trim()}
                onClick={() => setConfirm('publish')}
              >
                终审通过并发布
              </button>
              <button
                className="btn btn-danger"
                disabled={busy || !notes.trim()}
                onClick={() => setConfirm('reject')}
              >
                终审驳回
              </button>
            </div>
            {user?.is_owner ? (
              <div className="notice mt-2">
                <strong>站点所有者：</strong>也可以跳过仲裁表单直接一票处理。
                <div className="mt-1">
                  <OwnerVerdict submissionId={item.id} onDone={() => navigate('/admin/arbitrations')} />
                </div>
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      {confirm ? (
        <Modal
          title={confirm === 'publish' ? '确认发布？' : '确认驳回？'}
          onClose={() => setConfirm(null)}
        >
          <p className="small">
            {confirm === 'publish'
              ? '发布后条目立刻对全体登录用户可见，并会出现在搜索里。'
              : '驳回后提交者会看到你写的理由，可以修改后重新提交。'}
          </p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirm(null)} disabled={busy}>
              取消
            </button>
            <button
              className={`btn ${confirm === 'publish' ? 'btn-primary' : 'btn-danger'}`}
              onClick={() => void decide(confirm)}
              disabled={busy}
            >
              {busy ? '处理中…' : '确认'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
