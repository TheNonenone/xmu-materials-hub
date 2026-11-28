import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { useAuth } from './auth';
import { ErrorBox } from './ui';

/**
 * 新用户第一次登录后强制取一个用户名。
 * 这个值就是 users.display_name，之后可以在「我的」里修改。
 */
export default function UsernamePrompt() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const needed = Boolean(user && !user.display_name);
  const valid = name.trim().length >= 2 && name.trim().length <= 20;

  useEffect(() => {
    if (!needed) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [needed]);

  if (!needed) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.patch('/api/me/profile', { display_name: name.trim() });
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="username-gate" role="dialog" aria-modal="true" aria-labelledby="username-gate-title">
      <div className="card username-gate-card">
        <h2 id="username-gate-title">给自己取个用户名</h2>
        <p className="small muted">
          注册成功！这个用户名会显示在你上传的资料旁边。<strong>之后可以在「我的」里随时修改。</strong>
        </p>
        <form className="stack mt-2" onSubmit={submit}>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            placeholder="例如：小林"
            aria-label="用户名"
            autoFocus
          />
          <p className="tiny muted">2–20 个字，支持中英文。</p>
          {error ? <ErrorBox error={error} /> : null}
          <button className="btn btn-primary" type="submit" disabled={!valid || busy}>
            {busy ? '保存中…' : '确定'}
          </button>
        </form>
      </div>
    </div>
  );
}
