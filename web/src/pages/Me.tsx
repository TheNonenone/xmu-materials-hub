import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import { Card, Empty, ErrorBox, Field, Loading, StatusPill, formatDate } from '../ui';
import { MATERIAL_TYPES, STATUS_HINTS, type MaterialType, type SubmissionStatus } from '../../../shared/types';
import { courseLabel } from '../../../shared/naming';

interface MineItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  material_type: MaterialType;
  status: SubmissionStatus;
  created_at: number;
  needs_arbitration: number;
  content_kind: 'github' | 'link';
  source_url: string | null;
  preview_url: string | null;
  college: string | null;
  download_count: number;
  like_count: number;
  reject_reasons: { reason_codes: string[]; notes: string | null; created_at: number }[];
}

export default function Me() {
  useDocumentTitle('我的');
  const { user, refresh } = useAuth();
  const { data, error, loading, reload } = useAsync<{ items: MineItem[] }>(
    () => api.get<{ items: MineItem[] }>('/api/submissions/mine'),
    [],
  );
  const stats = useAsync<{ uploads: number; likes: number; downloads: number; badge: { key: string; name: string } }>(
    () => api.get('/api/me/stats'),
    [user?.id],
  );
  const [name, setName] = useState(user?.display_name ?? '');
  const [github, setGithub] = useState(user?.github_login ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<unknown>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const hasPassword = user?.has_password === true;

  async function saveName() {
    setBusy('name');
    setProfileError(null);
    try {
      await api.patch('/api/me/profile', { display_name: name });
      await refresh();
      setNotice('昵称已保存');
    } catch (err) {
      setProfileError(err);
    } finally {
      setBusy(null);
    }
  }

  async function saveGithub() {
    setBusy('github');
    setProfileError(null);
    try {
      await api.patch('/api/me', { github_login: github });
      await refresh();
      setNotice('GitHub 用户名已保存');
    } catch (err) {
      setProfileError(err);
    } finally {
      setBusy(null);
    }
  }

  async function pickAvatar(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy('avatar');
    setProfileError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file, 800 * 1024);
      await api.post('/api/me/avatar', { dataUrl });
      await refresh();
      setNotice('头像已更新');
    } catch (err) {
      setProfileError(err);
    } finally {
      setBusy(null);
    }
  }

  async function savePassword() {
    setProfileError(null);
    setNotice(null);
    if (newPassword.length < 8) {
      setProfileError(new Error('新密码至少 8 位'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setProfileError(new Error('两次输入的新密码不一致'));
      return;
    }
    setBusy('password');
    try {
      await api.post('/api/me/password', {
        ...(currentPassword ? { current_password: currentPassword } : {}),
        new_password: newPassword,
      });
      await refresh();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(hasPassword ? '密码已修改，旧密码立即失效' : '密码已设置，下次可以直接用密码登录');
    } catch (err) {
      setProfileError(err);
    } finally {
      setBusy(null);
    }
  }

  const items = data?.items ?? [];
  const initial = (user?.display_name || user?.github_login || '同学').slice(0, 1);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>我的</h1>
          <p className="sub">{user?.edu_email}</p>
        </div>
        <Link className="btn btn-primary" to="/submit">
          上传
        </Link>
      </div>

      {notice ? <div className="notice notice-success" style={{ marginBottom: 12 }}>{notice}</div> : null}
      {profileError ? <div style={{ marginBottom: 12 }}><ErrorBox error={profileError} /></div> : null}

      <Card>
        <div className="row" style={{ gap: 16, alignItems: 'center' }}>
          {user?.avatar ? (
            <img className="avatar-img lg" src={user.avatar} alt="" />
          ) : (
            <span className="avatar" style={{ width: 64, height: 64, fontSize: 26 }}>{initial.toUpperCase()}</span>
          )}
          <div>
            <div className="row">
              <label className="btn btn-ghost btn-sm">
                {busy === 'avatar' ? '上传中…' : '换头像'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickAvatar} />
              </label>
              {user?.is_owner ? <span className="badge badge-lamp">站点所有者</span> : null}
              {user?.probation ? <span className="badge badge-blue">临时身份</span> : null}
              {user && !user.probation && !user.is_owner && user.role === 'student' ? <span className="badge badge-green">正式</span> : null}
              {user?.role === 'reviewer' ? <span className="badge">审核员</span> : null}
              {stats.data ? <span className="badge badge-lamp">{stats.data.badge.name}</span> : null}
            </div>
            {stats.data ? (
              <p className="small muted mt-1">
                已发布 {stats.data.uploads} 份 · 获赞 {stats.data.likes} · 被下载 {stats.data.downloads} 次
              </p>
            ) : null}
            <p className="tiny muted mt-1">头像 PNG/JPG/WebP，≤800KB；昵称公开显示。</p>
          </div>
        </div>

        <div className="form-grid mt-3">
          <label className="field">
            <span className="field-label">昵称</span>
            <div className="row">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="不填就用 GitHub 名" />
              <button className="btn btn-ghost btn-sm" onClick={saveName} disabled={busy === 'name'}>
                保存
              </button>
            </div>
          </label>
          <label className="field">
            <span className="field-label">GitHub 用户名</span>
            <div className="row">
              <input className="input" value={github} onChange={(e) => setGithub(e.target.value.replace(/^@/, ''))} placeholder="octocat" />
              <button className="btn btn-ghost btn-sm" onClick={saveGithub} disabled={busy === 'github'}>
                保存
              </button>
            </div>
          </label>
        </div>
      </Card>

      <div className="section-title">
        <h2>登录密码</h2>
        <p>{hasPassword ? '已设置' : '未设置'}</p>
      </div>

      <Card>
        <p className="small muted">
          {hasPassword
            ? '可以直接用邮箱 + 密码登录；修改密码需要先输入当前密码。'
            : '首次登录必须使用邮箱验证码。设置密码后，下次就能直接输入密码登录。'}
        </p>
        <div className="stack mt-2">
          {hasPassword ? (
            <Field label="当前密码" hint="忘记密码？留空即可——用验证码登录的会话可以直接重设。">
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
          ) : null}
          <Field label="新密码" required hint="8–72 位，建议用一句只有你记得的话">
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <Field label="确认新密码" required>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
        </div>
        <button
          className="btn btn-primary mt-2"
          onClick={savePassword}
          disabled={busy === 'password' || newPassword.length < 8 || !confirmPassword}
        >
          {busy === 'password' ? '正在保存…' : hasPassword ? '修改密码' : '设置密码'}
        </button>
      </Card>

      <div className="section-title">
        <h2>我的上传</h2>
        <p>{items.length} 条</p>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <Empty title="还没有上传" hint="把你整理的笔记放上来。" action={<Link className="btn btn-primary" to="/submit">上传</Link>} />
      ) : (
        <div className="stack">
          {items.map((item) => (
            <Card key={item.id}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <StatusPill status={item.status} />
                    {item.needs_arbitration === 1 ? <span className="badge badge-blue">仲裁中</span> : null}
                    <span className="badge badge-lamp">{MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label}</span>
                    <span className="badge">{item.content_kind === 'link' ? '链接' : 'GitHub'}</span>
                  </div>
                  <h3 style={{ fontSize: 16, marginTop: 6 }}>
                    {item.status === 'published' ? <Link to={`/m/${item.id}`}>{item.title}</Link> : item.title}
                  </h3>
                  <p className="mat-meta">
                    {courseLabel(item.course_code, item.course_name) ? (
                      <span>{courseLabel(item.course_code, item.course_name)}</span>
                    ) : null}
                    {item.college ? <span>{item.college}</span> : null}
                    <span>{formatDate(item.created_at)}</span>
                    <span>♥ {item.like_count}</span>
                    <span>↓ {item.download_count}</span>
                  </p>
                  <p className="tiny muted">{STATUS_HINTS[item.status]}</p>
                </div>
                <div className="item-links">
                  {item.status === 'rejected' || (item.status === 'pending' && item.needs_arbitration === 0) ? (
                    <Link className="btn btn-ghost btn-sm" to={`/me/${item.id}/edit`}>
                      修改重提
                    </Link>
                  ) : null}
                  {item.preview_url ? <img src={item.preview_url} alt="" style={{ width: 80, height: 52, objectFit: 'cover', borderRadius: 6 }} /> : null}
                </div>
              </div>
              {item.reject_reasons.length > 0 ? (
                <div className="notice notice-danger mt-2">
                  {item.reject_reasons.map((r, i) => (
                    <p key={i} className="small">
                      {r.reason_codes.join('、')}{r.notes ? `：${r.notes}` : ''}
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
