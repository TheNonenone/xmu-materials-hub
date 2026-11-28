import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import {
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Modal,
  Pager,
  StatusPill,
  formatBytes,
  formatDate,
} from '../ui';
import { MATERIAL_TYPES, STATUSES, STATUS_LABELS, type QuotaInfo, type SubmissionStatus } from '../../../shared/types';
import { ACTION_LABELS, OwnerVerdict } from './AdminParts';
import { MetadataEditor, type EditableMeta } from '../MetadataEditor';

const PAGE_SIZE = 25;

/* ------------------------------- 条目管理 ------------------------------- */

interface AdminSubmission {
  id: string;
  title: string;
  course_code: string;
  material_type: string;
  status: SubmissionStatus;
  submitter_github: string | null;
  created_at: number;
  published_at: number | null;
  needs_arbitration: number;
  asset_size: number;
  content_kind: 'github' | 'link';
}

export function SubmissionsPage() {
  useDocumentTitle('条目管理');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [qInput, setQInput] = useState(q);
  const [target, setTarget] = useState<AdminSubmission | null>(null);
  const [editTarget, setEditTarget] = useState<EditableMeta | null>(null);
  const [nextStatus, setNextStatus] = useState<string>('suspended');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const { data, error, loading, reload } = useAsync<{ items: AdminSubmission[]; total: number }>(
    () => api.get<{ items: AdminSubmission[]; total: number }>(`/api/admin/submissions${qs({ status, q, page, limit: PAGE_SIZE })}`),
    [status, q, page],
  );

  function update(next: Record<string, string>) {
    const merged: Record<string, string> = { status, q, page: String(page) };
    Object.assign(merged, next);
    for (const k of Object.keys(merged)) {
      if (!merged[k] || (k === 'page' && merged[k] === '1')) delete merged[k];
    }
    setParams(merged);
  }

  async function applyStatus() {
    if (!target) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/api/admin/submissions/${target.id}/status`, { status: nextStatus, reason });
      setTarget(null);
      setReason('');
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function openMetaEditor(item: AdminSubmission) {
    setBusy(true);
    setActionError(null);
    try {
      const res = await api.get<{ item: EditableMeta }>(`/api/admin/submissions/${item.id}`);
      setEditTarget(res.item);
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
          <h1>条目管理</h1>
          <p className="sub">全部状态都能看到。改状态会写审计日志。</p>
        </div>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          placeholder="标题 / 课程 / 教师 / 用户名"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') update({ q: qInput.trim(), page: '1' });
          }}
        />
        <select className="input" value={status} onChange={(e) => update({ status: e.target.value, page: '1' })}>
          <option value="">全部状态</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <button className="btn btn-ghost" onClick={() => update({ q: qInput.trim(), page: '1' })}>
          筛选
        </button>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="没有符合条件的条目" />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>条目</th>
                  <th>课程</th>
                  <th>状态</th>
                  <th>整理者</th>
                  <th>时间</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.title}</div>
                      <div className="tiny muted">
                        {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type} ·{' '}
                        {item.content_kind === 'link' ? '链接' : formatBytes(item.asset_size)}
                        {item.needs_arbitration ? ' · 待仲裁' : ''}
                      </div>
                    </td>
                    <td className="nowrap">
                      {item.course_code === 'general' ? '' : item.course_code}
                    </td>
                    <td>
                      <StatusPill status={item.status} />
                    </td>
                    <td className="nowrap tiny">{item.submitter_github ?? '—'}</td>
                    <td className="nowrap tiny">
                      提交 {formatDate(item.created_at)}
                      <br />
                      发布 {formatDate(item.published_at)}
                    </td>
                    <td className="right nowrap">
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => openMetaEditor(item)}
                        disabled={busy}
                      >
                        编辑信息
                      </button>{' '}
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setTarget(item);
                          setNextStatus(item.status === 'published' ? 'suspended' : 'published');
                          setReason('');
                          setActionError(null);
                        }}
                      >
                        改状态
                      </button>
                      {item.status !== 'published' && user?.is_owner ? (
                        <div className="mt-1">
                          <OwnerVerdict submissionId={item.id} onDone={reload} />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} size={PAGE_SIZE} total={data.total} onChange={(p) => update({ page: String(p) })} />
        </>
      )}

      {target ? (
        <Modal title={`改状态：${target.title}`} onClose={() => setTarget(null)}>
          {actionError ? <ErrorBox error={actionError} /> : null}
          <div className="stack mt-2">
            <Field label="新状态">
              <select className="input" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="理由"
              required={nextStatus === 'removed' || nextStatus === 'suspended'}
              hint="下架或挂起必须写理由，审计日志会用到"
            >
              <textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setTarget(null)} disabled={busy}>
              取消
            </button>
            <button className="btn btn-primary" onClick={applyStatus} disabled={busy}>
              {busy ? '处理中…' : '确认修改'}
            </button>
          </div>
        </Modal>
      ) : null}

      {editTarget ? (
        <MetadataEditor
          item={editTarget}
          endpoint={`/api/admin/submissions/${editTarget.id}/meta`}
          pending={editTarget.status === 'pending'}
          onClose={() => setEditTarget(null)}
          onSaved={() => {
            setEditTarget(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

/* ------------------------------- 投诉工单 ------------------------------- */

interface Claim {
  id: string;
  submission_id: string;
  submission_title: string | null;
  submission_status: string | null;
  claim_type: string;
  evidence_url: string | null;
  contact_email: string;
  statement: string;
  status: string;
  created_at: number;
  resolved_at: number | null;
  resolution: string | null;
}

const CLAIM_STATUS: Record<string, string> = {
  open: '待处置',
  upheld: '已成立',
  rejected: '不成立',
  withdrawn: '已撤回',
};

const CLAIM_TYPE: Record<string, string> = {
  copyright: '著作权',
  privacy: '隐私 / 个人信息',
  trademark: '商标 / 品牌',
  other: '其他',
};

export function RightsPage() {
  useDocumentTitle('投诉工单');
  const [status, setStatus] = useState('open');
  const [target, setTarget] = useState<Claim | null>(null);
  const [decision, setDecision] = useState<'upheld' | 'rejected'>('upheld');
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const { data, error, loading, reload } = useAsync<{ items: Claim[]; total: number }>(
    () => api.get<{ items: Claim[]; total: number }>(`/api/admin/rights${qs({ status, limit: 50 })}`),
    [status],
  );

  async function resolve() {
    if (!target) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/api/admin/rights/${target.id}/resolve`, { decision, resolution });
      setTarget(null);
      setResolution('');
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
          <h1>投诉工单</h1>
          <p className="sub">投诉提交时条目已自动下架。这里做核实与终局处置：成立 → 下架，不成立 → 恢复。</p>
        </div>
        <select className="input" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">全部</option>
          <option value="open">待处置</option>
          <option value="upheld">已成立</option>
          <option value="rejected">不成立</option>
        </select>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="没有工单" hint="权利人通道很清静，这是好事。" />
      ) : (
        <div className="stack">
          {data.items.map((claim) => (
            <Card key={claim.id}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row">
                    <span className="badge badge-lamp">{claim.id}</span>
                    <span className="badge">{CLAIM_TYPE[claim.claim_type] ?? claim.claim_type}</span>
                    <span className={`badge ${claim.status === 'open' ? 'badge-red' : 'badge-green'}`}>
                      {CLAIM_STATUS[claim.status] ?? claim.status}
                    </span>
                  </div>
                  <h3 style={{ fontSize: 16, marginTop: 8 }}>
                    {claim.submission_title ?? '（条目已不存在）'}
                    {claim.submission_status ? (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        {claim.submission_status}
                      </span>
                    ) : null}
                  </h3>
                  <p className="small muted">投诉人：{claim.contact_email} · {formatDate(claim.created_at, true)}</p>
                  <p className="small mt-1" style={{ whiteSpace: 'pre-wrap' }}>{claim.statement}</p>
                  {claim.evidence_url ? (
                    <p className="small mt-1">
                      <a href={claim.evidence_url} target="_blank" rel="noreferrer noopener">
                        权利凭证
                      </a>
                    </p>
                  ) : null}
                  {claim.resolution ? (
                    <p className="small notice mt-1">
                      <strong>处置：</strong>
                      {claim.resolution}
                      {claim.resolved_at ? `（${formatDate(claim.resolved_at, true)}）` : ''}
                    </p>
                  ) : null}
                </div>
                {claim.status === 'open' ? (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setTarget(claim);
                      setDecision('upheld');
                      setResolution('');
                      setActionError(null);
                    }}
                  >
                    处置
                  </button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      {target ? (
        <Modal title={`处置 ${target.id}`} onClose={() => setTarget(null)}>
          {actionError ? <ErrorBox error={actionError} /> : null}
          <div className="notice notice-warn mt-1">
            {decision === 'upheld'
              ? '成立：条目会变为「已下架」，提交者记一次成立侵权。第 2 次暂停提交 90 天，第 3 次永久封禁。'
              : '不成立：条目会从「挂起」恢复为「已发布」。'}
          </div>
          <div className="stack mt-2">
            <Field label="处置结论">
              <select className="input" value={decision} onChange={(e) => setDecision(e.target.value as 'upheld' | 'rejected')}>
                <option value="upheld">投诉成立，下架</option>
                <option value="rejected">投诉不成立，恢复发布</option>
              </select>
            </Field>
            <Field label="处置说明" required hint="会写进工单与审计日志">
              <textarea className="input" value={resolution} onChange={(e) => setResolution(e.target.value)} />
            </Field>
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setTarget(null)} disabled={busy}>
              取消
            </button>
            <button
              className={`btn ${decision === 'upheld' ? 'btn-danger' : 'btn-primary'}`}
              onClick={resolve}
              disabled={busy || resolution.trim().length < 2}
            >
              {busy ? '处理中…' : '确认处置'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/* ------------------------------- 教师授权 ------------------------------- */

interface WhitelistItem {
  id: string;
  course_code: string;
  teacher_name: string;
  evidence_url: string | null;
  evidence_note: string | null;
  granted_by: string | null;
  created_at: number;
  status: 'active' | 'revoked';
  revoked_at: number | null;
}

export function WhitelistPage() {
  useDocumentTitle('教师授权');
  const { data, error, loading, reload } = useAsync<{ items: WhitelistItem[]; total: number }>(
    () => api.get<{ items: WhitelistItem[]; total: number }>('/api/admin/whitelist?limit=100'),
    [],
  );
  const [form, setForm] = useState({ course_code: '', teacher_name: '', evidence_url: '', evidence_note: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [revokeTarget, setRevokeTarget] = useState<WhitelistItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const [result, setResult] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setFormError(null);
    setResult(null);
    try {
      await api.post('/api/admin/whitelist', {
        course_code: form.course_code,
        teacher_name: form.teacher_name,
        evidence_url: form.evidence_url || undefined,
        evidence_note: form.evidence_note || undefined,
      });
      setForm({ course_code: '', teacher_name: '', evidence_url: '', evidence_note: '' });
      setResult('已录入授权。该课程的课件现在可以提交了。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!revokeTarget) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await api.post<{ affected_submissions: number }>(
        `/api/admin/whitelist/${revokeTarget.id}/revoke`,
        { reason: revokeReason },
      );
      setResult(`已撤销授权，同时下架了 ${res.affected_submissions} 条课件。`);
      setRevokeTarget(null);
      setRevokeReason('');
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
          <h1>教师授权白名单</h1>
          <p className="sub">只有命中这里的「课程 + 教师」，才允许提交课件。</p>
        </div>
      </div>

      {result ? <div className="notice notice-success" style={{ marginBottom: 14 }}>{result}</div> : null}

      <Card>
        <h2 style={{ fontSize: 17, marginBottom: 12 }}>新增授权</h2>
        {formError ? <div style={{ marginBottom: 12 }}><ErrorBox error={formError} /></div> : null}
        <div className="form-grid">
          <Field label="课程代码" required>
            <input
              className="input"
              value={form.course_code}
              onChange={(e) => setForm({ ...form, course_code: e.target.value })}
              placeholder="如 math101"
            />
          </Field>
          <Field label="授课教师" required hint="换老师即失效，必须与提交时填写的姓名一致">
            <input
              className="input"
              value={form.teacher_name}
              onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
              placeholder="如 张三"
            />
          </Field>
          <Field label="凭证链接" hint="群聊截图 / 邮件 / 公开页面">
            <input
              className="input"
              value={form.evidence_url}
              onChange={(e) => setForm({ ...form, evidence_url: e.target.value })}
              placeholder="https://…"
            />
          </Field>
          <Field label="口头授权记录" hint="谁、何时、在哪说的">
            <input
              className="input"
              value={form.evidence_note}
              onChange={(e) => setForm({ ...form, evidence_note: e.target.value })}
              placeholder="2026-11-20 课程群内老师同意公开"
            />
          </Field>
        </div>
        <div className="row mt-2" style={{ justifyContent: 'flex-end' }}>
          <button
            className="btn btn-primary"
            onClick={add}
            disabled={busy || !form.course_code.trim() || !form.teacher_name.trim() || (!form.evidence_url && !form.evidence_note)}
          >
            {busy ? '提交中…' : '录入授权'}
          </button>
        </div>
      </Card>

      <div className="section-title">
        <h2>授权记录</h2>
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="还没有授权记录" hint="拿到老师的明确同意后再录，不要靠推定。" />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>课程</th>
                <th>教师</th>
                <th>凭证</th>
                <th>状态</th>
                <th>时间</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((w) => (
                <tr key={w.id}>
                  <td className="mono">{w.course_code}</td>
                  <td>{w.teacher_name}</td>
                  <td className="tiny" style={{ maxWidth: 260 }}>
                    {w.evidence_url ? (
                      <a href={w.evidence_url} target="_blank" rel="noreferrer noopener">
                        链接
                      </a>
                    ) : null}
                    {w.evidence_note ? <div className="muted">{w.evidence_note}</div> : null}
                  </td>
                  <td>
                    <span className={`badge ${w.status === 'active' ? 'badge-green' : ''}`}>
                      {w.status === 'active' ? '生效中' : '已撤销'}
                    </span>
                  </td>
                  <td className="tiny nowrap">
                    {formatDate(w.created_at)}
                    {w.revoked_at ? <div className="muted">撤销 {formatDate(w.revoked_at)}</div> : null}
                  </td>
                  <td className="right">
                    {w.status === 'active' ? (
                      <button className="btn btn-danger btn-sm" onClick={() => setRevokeTarget(w)}>
                        撤销
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {revokeTarget ? (
        <Modal title="撤销教师授权" onClose={() => setRevokeTarget(null)}>
          {actionError ? <ErrorBox error={actionError} /> : null}
          <div className="notice notice-danger">
            将撤销「{revokeTarget.course_code} · {revokeTarget.teacher_name}」的授权，
            并把该教师该课程下所有已发布的课件置为「已挂起」。
            <strong>同课程其他老师的课件不受影响。</strong>
          </div>
          <Field label="撤销原因" hint="建议记录老师的原话或时间">
            <textarea className="input mt-1" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} />
          </Field>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setRevokeTarget(null)} disabled={busy}>
              取消
            </button>
            <button className="btn btn-danger" onClick={revoke} disabled={busy}>
              {busy ? '处理中…' : '确认撤销'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/* ------------------------------- 用户与角色 ------------------------------- */

interface AdminUser {
  id: string;
  edu_email: string;
  display_name: string | null;
  role: 'student' | 'reviewer' | 'admin';
  status: string;
  is_owner: boolean;
  probation: boolean;
  created_at: number;
  last_login_at: number | null;
  quota: QuotaInfo | null;
}

export function UsersPage() {
  useDocumentTitle('用户与角色');
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [qInput, setQInput] = useState('');
  const { data, error, loading, reload } = useAsync<{ items: AdminUser[]; total: number }>(
    () => api.get<{ items: AdminUser[]; total: number }>(`/api/admin/users${qs({ q, limit: 100 })}`),
    [q],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [role, setRole] = useState<'student' | 'reviewer' | 'admin'>('reviewer');
  const [banReason, setBanReason] = useState('');
  const [quotaTarget, setQuotaTarget] = useState<AdminUser | null>(null);
  const [dailyInput, setDailyInput] = useState('');
  const [monthlyInput, setMonthlyInput] = useState('');

  async function changeRole() {
    if (!target) return;
    setBusy(target.id);
    setActionError(null);
    try {
      await api.post(`/api/admin/users/${target.id}/role`, { role });
      setTarget(null);
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  async function toggleBan(user: AdminUser) {
    setBusy(user.id);
    setActionError(null);
    try {
      await api.post(`/api/admin/users/${user.id}/status`, {
        status: user.status === 'active' ? 'suspended' : 'active',
        reason: banReason || undefined,
      });
      setBanReason('');
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  async function clearProbation(user: AdminUser) {
    setBusy(user.id);
    setActionError(null);
    try {
      await api.post(`/api/owner/users/${user.id}/probation`, { probation: false });
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  function openQuota(user: AdminUser) {
    setQuotaTarget(user);
    setDailyInput(user.quota?.override_daily != null ? String(user.quota.override_daily) : '');
    setMonthlyInput(user.quota?.override_monthly != null ? String(user.quota.override_monthly) : '');
    setActionError(null);
  }

  async function saveQuota() {
    if (!quotaTarget) return;
    setBusy(quotaTarget.id);
    setActionError(null);
    try {
      await api.post(`/api/admin/users/${quotaTarget.id}/quota`, {
        daily_limit: dailyInput.trim() === '' ? null : Number(dailyInput),
        monthly_limit: monthlyInput.trim() === '' ? null : Number(monthlyInput),
      });
      setQuotaTarget(null);
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>用户与角色</h1>
          <p className="sub">审核员由管理员手动授予，没有自助申请入口</p>
        </div>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          placeholder="邮箱 / 用户名"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') setQ(qInput.trim());
          }}
        />
        <button className="btn btn-ghost" onClick={() => setQ(qInput.trim())}>
          搜索
        </button>
      </div>

      {actionError ? <div style={{ marginBottom: 12 }}><ErrorBox error={actionError} /></div> : null}

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="没有用户" />
      ) : (
        <div className="table-wrap">
          <table className="data admin-users-table">
            <thead>
              <tr>
                <th>用户</th>
                <th>角色 / 身份</th>
                <th>下载额度</th>
                <th className="right">操作</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="user-name">
                      {u.display_name || <span className="muted">未取名</span>}
                    </div>
                    <div className="mono tiny user-email">{u.edu_email}</div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <span className={`badge ${u.status === 'active' ? 'badge-green' : 'badge-red'}`}>
                        {u.status === 'active' ? '正常' : '已封禁'}
                      </span>
                      <span className="tiny muted">最近登录 {formatDate(u.last_login_at, true)}</span>
                    </div>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <span className={`badge ${u.role === 'admin' ? 'badge-lamp' : u.role === 'reviewer' ? 'badge-blue' : ''}`}>
                        {u.role === 'admin' ? '管理员' : u.role === 'reviewer' ? '审核员' : '学生'}
                      </span>
                      {u.is_owner ? (
                        <span className="badge badge-lamp">所有者</span>
                      ) : u.probation ? (
                        <span className="badge badge-blue">临时（待答题）</span>
                      ) : (
                        <span className="badge badge-green">正式</span>
                      )}
                    </div>
                  </td>
                  <td className="tiny">
                    {u.quota ? (
                      <>
                        <div>
                          日 {u.quota.daily_used}/{u.quota.daily_limit}
                          {u.quota.daily_bonus > 0 ? `（+${u.quota.daily_bonus}）` : ''} · 月{' '}
                          {u.quota.monthly_used}/{u.quota.monthly_limit}
                          {u.quota.monthly_bonus > 0 ? `（+${u.quota.monthly_bonus}）` : ''}
                        </div>
                        <div className="row" style={{ gap: 6, marginTop: 2 }}>
                          {u.quota.override_daily != null || u.quota.override_monthly != null ? (
                            <span className="badge badge-blue">手动额度</span>
                          ) : null}
                          <button className="link-btn small" onClick={() => openQuota(u)}>
                            调整
                          </button>
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="right">
                    <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap', gap: 6 }}>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setTarget(u);
                          setRole(u.role === 'admin' ? 'admin' : 'reviewer');
                          setActionError(null);
                        }}
                      >
                        改角色
                      </button>
                      {me?.is_owner && u.probation ? (
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => clearProbation(u)}
                          disabled={busy === u.id}
                        >
                          免答放行
                        </button>
                      ) : null}
                      <button className="btn btn-danger btn-sm" onClick={() => toggleBan(u)} disabled={busy === u.id}>
                        {u.status === 'active' ? '封禁' : '解封'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {target ? (
        <Modal title={`改角色：${target.edu_email}`} onClose={() => setTarget(null)}>
          <Field label="角色">
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
              <option value="student">student 学生</option>
              <option value="reviewer">reviewer 审核员</option>
              <option value="admin">admin 管理员</option>
            </select>
          </Field>
          <p className="tiny muted mt-1">管理员权限很大，只授予长期负责的同学；不能撤销自己的管理员权限。</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setTarget(null)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={changeRole} disabled={busy === target.id}>
              保存
            </button>
          </div>
        </Modal>
      ) : null}

      {quotaTarget ? (
        <Modal title={`下载额度：${quotaTarget.edu_email}`} onClose={() => setQuotaTarget(null)}>
          {actionError ? <div style={{ marginBottom: 12 }}><ErrorBox error={actionError} /></div> : null}
          <div className="notice mt-1">
            留空 = 自动：每日 {16 + (quotaTarget.quota?.daily_bonus ?? 0)} 次、每月{' '}
            {150 + (quotaTarget.quota?.monthly_bonus ?? 0)} 次。
            <br />
            已发布资料会带来上传奖励：每日 +2（最多 +20），每月 +5（最多 +50）。
          </div>
          <div className="form-grid mt-2">
            <Field label="每日额度" hint="留空使用自动值">
              <input
                className="input"
                type="number"
                min={0}
                max={10000}
                value={dailyInput}
                onChange={(e) => setDailyInput(e.target.value)}
                placeholder="自动"
              />
            </Field>
            <Field label="每月额度" hint="留空使用自动值">
              <input
                className="input"
                type="number"
                min={0}
                max={10000}
                value={monthlyInput}
                onChange={(e) => setMonthlyInput(e.target.value)}
                placeholder="自动"
              />
            </Field>
          </div>
          <p className="tiny muted mt-2">手动额度会覆盖自动值；清空两个输入框保存即可恢复自动。</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setQuotaTarget(null)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={saveQuota} disabled={busy === quotaTarget.id}>
              保存
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/* ------------------------------- 意见建议 ------------------------------- */

interface AdminSuggestion {
  id: string;
  user_id: string;
  content: string;
  contact: string | null;
  status: 'new' | 'read';
  created_at: number;
  handled_at: number | null;
  edu_email: string;
  github_login: string | null;
}

export function SuggestionsPage() {
  useDocumentTitle('意见建议');
  const [filter, setFilter] = useState<'all' | 'new' | 'read'>('all');
  const { data, error, loading, reload } = useAsync<{ items: AdminSuggestion[] }>(
    () =>
      api.get<{ items: AdminSuggestion[] }>(
        `/api/admin/suggestions${filter === 'all' ? '' : `?status=${filter}`}`,
      ),
    [filter],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  async function toggle(item: AdminSuggestion) {
    setBusy(item.id);
    setActionError(null);
    try {
      await api.post(`/api/admin/suggestions/${item.id}/status`, {
        status: item.status === 'new' ? 'read' : 'new',
      });
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>意见建议</h1>
          <p className="sub">用户从右下角「提建议」提交的反馈，最新在前。</p>
        </div>
      </div>
      <div className="filter-bar">
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">全部</option>
          <option value="new">未读</option>
          <option value="read">已读</option>
        </select>
      </div>
      {actionError ? <div style={{ marginBottom: 12 }}><ErrorBox error={actionError} /></div> : null}
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="还没有建议" hint="用户提的建议会出现在这里。" />
      ) : (
        <div className="stack">
          {data.items.map((item) => (
            <Card key={item.id}>
              <div className="row-between">
                <div className="tiny muted">
                  {item.edu_email}
                  {item.github_login ? ` · @${item.github_login}` : ''} · {formatDate(item.created_at, true)}
                </div>
                <div className="row">
                  <span className={`badge ${item.status === 'new' ? 'badge-lamp' : 'badge-green'}`}>
                    {item.status === 'new' ? '未读' : '已读'}
                  </span>
                  <button className="btn btn-ghost btn-sm" onClick={() => toggle(item)} disabled={busy === item.id}>
                    {item.status === 'new' ? '标为已读' : '标为未读'}
                  </button>
                </div>
              </div>
              <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0' }}>{item.content}</p>
              <p className="tiny muted">
                联系方式：{item.contact || '未留'}
                {item.handled_at ? ` · 处理于 ${formatDate(item.handled_at, true)}` : ''}
              </p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------- 审计日志 ------------------------------- */

interface AuditRow {
  id: number;
  actor_id: string | null;
  actor_label: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  payload: Record<string, unknown> | null;
  created_at: number;
}

const AUDIT_TARGET_LABELS: Record<string, string> = {
  submission: '条目',
  user: '用户',
  setting: '站点设置',
  quiz_question: '题目',
  teacher_whitelist: '教师授权',
  rights_claim: '投诉工单',
  suggestion: '建议',
  message: '站内信息',
};

const AUDIT_TARGET_TYPES = Object.entries(AUDIT_TARGET_LABELS);

const AUDIT_SETTING_LABELS: Record<string, string> = {
  home_announcement: '首页公告',
  daily_link_limit: '每日链接额度',
  uploader_download_url: '上传助手下载链接',
  download_quota_enabled: '下载额度开关',
};

const EMPTY_AUDIT_FILTERS = { q: '', action: '', target_type: '' };

export function AuditPage() {
  useDocumentTitle('审计日志');
  const [filters, setFilters] = useState(EMPTY_AUDIT_FILTERS);
  const [applied, setApplied] = useState(EMPTY_AUDIT_FILTERS);
  const [page, setPage] = useState(1);
  const active = Boolean(applied.q || applied.action || applied.target_type);
  const { data, error, loading, reload } = useAsync<{ items: AuditRow[]; total: number }>(
    () => api.get<{ items: AuditRow[]; total: number }>(`/api/admin/audit${qs({ ...applied, page, limit: 50 })}`),
    [applied, page],
  );

  function applyFilters() {
    setApplied({ q: filters.q.trim(), action: filters.action, target_type: filters.target_type });
    setPage(1);
  }

  function resetFilters() {
    setFilters(EMPTY_AUDIT_FILTERS);
    setApplied(EMPTY_AUDIT_FILTERS);
    setPage(1);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>审计日志</h1>
          <p className="sub">出事时这是唯一的自证材料。所有审核、状态变更、下架都在这里。</p>
        </div>
      </div>

      <div className="filter-bar audit-filter">
        <input
          className="input"
          placeholder="搜索标题 / 邮箱 / 理由 / ID"
          value={filters.q}
          aria-label="审计关键词"
          onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') applyFilters();
          }}
        />
        <select
          className="input"
          value={filters.action}
          aria-label="动作"
          onChange={(e) => setFilters({ ...filters, action: e.target.value })}
        >
          <option value="">全部动作</option>
          {Object.entries(ACTION_LABELS)
            .sort((a, b) => a[1].localeCompare(b[1], 'zh'))
            .map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
        </select>
        <select
          className="input"
          value={filters.target_type}
          aria-label="目标类型"
          onChange={(e) => setFilters({ ...filters, target_type: e.target.value })}
        >
          <option value="">全部目标</option>
          {AUDIT_TARGET_TYPES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button className="btn btn-primary" onClick={applyFilters}>
          筛选
        </button>
        <button className="btn btn-ghost" onClick={resetFilters} disabled={!active && !filters.q && !filters.action && !filters.target_type}>
          重置
        </button>
      </div>

      <div className="row-between" style={{ margin: '12px 0 6px' }}>
        <p className="tiny muted">共 {data?.total ?? 0} 条{active ? ' · 已筛选' : ''}</p>
        {active ? (
          <button type="button" className="link-btn small" onClick={resetFilters}>
            清空筛选
          </button>
        ) : null}
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="没有记录" hint={active ? '换个关键词或清空筛选试试。' : undefined} />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>动作</th>
                  <th>操作人</th>
                  <th>目标</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id}>
                    <td className="tiny nowrap">{formatDate(a.created_at, true)}</td>
                    <td>
                      <span className="badge badge-lamp">{ACTION_LABELS[a.action] ?? a.action}</span>
                    </td>
                    <td className="tiny">
                      <div>{a.actor_label ?? (a.actor_id ? '已删除用户' : '系统')}</div>
                      {a.actor_id ? (
                        <div className="mono muted" style={{ fontSize: 11 }} title={a.actor_id}>
                          {a.actor_id.slice(0, 8)}
                        </div>
                      ) : null}
                    </td>
                    <td className="tiny">
                      <div>
                        {a.target_label ??
                          (a.target_type === 'setting'
                            ? (AUDIT_SETTING_LABELS[a.target_id ?? ''] ?? a.target_id)
                            : a.target_id
                              ? a.target_id.slice(0, 8)
                              : '—')}
                      </div>
                      <div className="mono muted" style={{ fontSize: 11 }}>
                        {a.target_type ? (AUDIT_TARGET_LABELS[a.target_type] ?? a.target_type) : '—'}
                      </div>
                    </td>
                    <td className="tiny" style={{ maxWidth: 360 }}>
                      <details>
                        <summary className="muted" style={{ cursor: 'pointer' }}>
                          {a.payload ? summarize(a.payload) : '—'}
                        </summary>
                        <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{JSON.stringify(a.payload, null, 2)}</pre>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} size={50} total={data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}

function summarize(payload: Record<string, unknown>): string {
  const reasonCodes = payload.reason_codes;
  if (Array.isArray(reasonCodes) && reasonCodes.length) return `理由：${reasonCodes.join('、')}`;
  if (typeof payload.reason === 'string') return payload.reason;
  if (typeof payload.notes === 'string') return payload.notes;
  if (typeof payload.title === 'string') return payload.title;
  if (typeof payload.resolution === 'string') return payload.resolution;
  if (typeof payload.status === 'string') return `状态 → ${payload.status}`;
  return JSON.stringify(payload).slice(0, 80);
}
