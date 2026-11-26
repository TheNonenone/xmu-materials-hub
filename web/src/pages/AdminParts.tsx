import type { ReactNode } from 'react';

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
  ban_user: '封禁账号',
  unban_user: '解除封禁',
  grant_teacher_auth: '新增教师授权',
  revoke_teacher_auth: '撤销教师授权',
  user_created: '新用户登录',
  update_github_login: '更新 GitHub 用户名',
  blocklist_hit: '命中来源黑名单',
};

export interface AdminNavItem {
  to: string;
  label: string;
  end?: boolean;
  countKey?: 'arbitrations' | 'openClaims' | 'pending';
}

export const adminNav: AdminNavItem[] = [
  { to: '/admin', label: '总览', end: true },
  { to: '/admin/arbitrations', label: '仲裁队列', countKey: 'arbitrations' },
  { to: '/admin/submissions', label: '条目管理', countKey: 'pending' },
  { to: '/admin/rights', label: '投诉工单', countKey: 'openClaims' },
  { to: '/admin/whitelist', label: '教师授权' },
  { to: '/admin/users', label: '用户与角色' },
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
