import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { ErrorBox, Field } from '../ui';

export const ACTION_LABELS: Record<string, string> = {
  submit: '提交',
  resubmit: '修改重提',
  review_approve: '审核通过',
  review_reject: '审核驳回',
  publish: '自动发布',
  mark_arbitration: '进入仲裁',
  arbitrate_publish: '仲裁通过',
  arbitrate_reject: '仲裁驳回',
  force_status: '强制改状态',
  rights_claim_auto_suspend: '投诉自动下架',
  rights_claim_upheld: '投诉成立',
  rights_claim_rejected: '投诉不成立',
  grant_role: '变更角色',
  grant_role_bootstrap: '脚本授予角色',
  grant_owner_bootstrap: '脚本设置站点所有者',
  ban_user: '封禁账号',
  unban_user: '解除封禁',
  set_quota: '调整下载额度',
  edit_metadata: '修改条目信息',
  uploader_link_updated: '修改上传助手链接',
  uploader_link_reset: '恢复上传助手默认链接',
  link_limit_updated: '修改每日链接额度',
  link_limit_reset: '恢复每日链接额度',
  download_quota_enabled: '启用下载额度',
  download_quota_disabled: '停用下载额度',
  grant_teacher_auth: '新增教师授权',
  revoke_teacher_auth: '撤销教师授权',
  user_created: '新用户登录',
  login_password: '密码登录',
  password_set: '设置登录密码',
  password_changed: '修改登录密码',
  suggestion_created: '提交建议',
  suggestion_handled: '处理建议',
  update_github_login: '更新 GitHub 用户名',
  blocklist_hit: '命中来源黑名单',
  quiz_passed: '答题转正',
  quiz_question_created: '新增题目',
  quiz_question_updated: '修改题目',
  quiz_question_deleted: '删除题目',
  owner_veto_publish: '所有者一票通过',
  owner_veto_reject: '所有者一票否决',
  owner_set_probation: '所有者调整临时身份',
  dev_set_role: '本地开发改角色',
  seed_import: '种子导入',
};

export interface AdminNavItem {
  to: string;
  label: string;
  end?: boolean;
  countKey?: 'arbitrations' | 'openClaims' | 'pending';
  ownerOnly?: boolean;
}

export const adminNav: AdminNavItem[] = [
  { to: '/admin', label: '总览', end: true },
  { to: '/admin/arbitrations', label: '仲裁队列', countKey: 'arbitrations' },
  { to: '/admin/submissions', label: '条目管理', countKey: 'pending' },
  { to: '/admin/rights', label: '投诉工单', countKey: 'openClaims' },
  { to: '/admin/suggestions', label: '意见建议' },
  { to: '/admin/users', label: '用户与角色' },
  { to: '/admin/quiz', label: '题库与答题', ownerOnly: true },
  { to: '/admin/announcement', label: '首页公告', ownerOnly: true },
  { to: '/admin/uploader', label: '上传助手', ownerOnly: true },
  { to: '/admin/link-limit', label: '提交额度', ownerOnly: true },
  { to: '/admin/download-quota', label: '下载额度', ownerOnly: true },
  { to: '/admin/messages', label: '站内信息', ownerOnly: true },
  { to: '/admin/audit', label: '审计日志' },
];

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/**
 * 站点所有者的一票通过 / 一票否决。
 * 跳过双人盲审，立即发布或驳回；调用方需确保只有 owner 能看到按钮。
 */
export function OwnerVerdict({ submissionId, onDone }: { submissionId: string; onDone?: () => void }) {
  const [mode, setMode] = useState<null | 'publish' | 'reject'>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    if (!mode) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ status: string }>(`/api/owner/verdict/${encodeURIComponent(submissionId)}`, {
        decision: mode,
        notes,
      });
      setDone(res.status === 'published' ? '已一票通过并发布' : '已一票否决');
      setMode(null);
      setNotes('');
      onDone?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn btn-dark btn-sm" onClick={() => { setMode('publish'); setNotes(''); setError(null); }}>
          一票通过
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={() => { setMode('reject'); setNotes(''); setError(null); }}>
          一票否决
        </button>
        {done ? <span className="tiny muted">{done}</span> : null}
      </div>

      {mode ? (
        <Modal title={mode === 'publish' ? '一票通过并发布' : '一票否决'} onClose={() => setMode(null)}>
          <div className="notice notice-warn">
            这是站点所有者的一票权：跳过双人盲审，立即{mode === 'publish' ? '发布' : '驳回'}。
            操作会写进审计日志（含你的账号与理由）。
          </div>
          {error ? <div className="mt-1"><ErrorBox error={error} /></div> : null}
          <div className="mt-2">
            <Field label="理由" required hint="建议写清依据，方便以后回看">
              <textarea
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={mode === 'publish' ? '内容我确认过，可以直接发布。' : '不符合收录范围，直接驳回。'}
              />
            </Field>
          </div>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setMode(null)} disabled={busy}>
              取消
            </button>
            <button
              className={`btn ${mode === 'publish' ? 'btn-dark' : 'btn-danger'}`}
              onClick={submit}
              disabled={busy || !notes.trim()}
            >
              {busy ? '处理中…' : `确认${mode === 'publish' ? '通过' : '否决'}`}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
