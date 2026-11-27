import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Modal } from '../ui';

const MAIL_URL = 'https://mail.stu.xmu.edu.cn/';

export default function Login() {
  useDocumentTitle('登录');
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = new URLSearchParams(location.search).get('next') || '/';

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [mode, setMode] = useState<'code' | 'password'>(
    () => (new URLSearchParams(location.search).get('mode') === 'password' ? 'password' : 'code'),
  );
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, next, navigate]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ dev_code?: string }>('/api/auth/request-code', {
        email,
      });
      setSent(true);
      setDevCode(res.dev_code ?? null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/verify', { email, code });
      await refresh();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function passwordLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/password', { email: account, password });
      await refresh();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function switchMode(nextMode: 'code' | 'password') {
    setMode(nextMode);
    setError(null);
    setSent(false);
    setCode('');
    setDevCode(null);
    setPassword('');
  }

  const noCodeButton = (
    <button type="button" className="link-btn small center" onClick={() => setHelpOpen(true)}>
      没收到验证码？
    </button>
  );

  return (
    <div className="auth-card">
      <Card>
        <div className="auth-tabs" role="tablist" aria-label="登录方式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'code'}
            className={`auth-tab${mode === 'code' ? ' active' : ''}`}
            onClick={() => switchMode('code')}
          >
            验证码登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'password'}
            className={`auth-tab${mode === 'password' ? ' active' : ''}`}
            onClick={() => switchMode('password')}
          >
            密码登录
          </button>
        </div>

        <h1>{mode === 'password' ? '密码登录' : sent ? '输入验证码' : '校园邮箱登录'}</h1>
        <p className="auth-lead">
          {mode === 'password'
            ? '用校园邮箱和密码登录。首次登录请先用邮箱验证码，登录后可在「我的」里设置密码。'
            : sent
              ? `验证码已发往 ${email}，10 分钟内有效。`
              : '只有厦大学生邮箱 @stu.xmu.edu.cn 可以登录'}
        </p>

        <p className="auth-mail-note">
          学生邮箱进入地址：
          <a href={MAIL_URL} target="_blank" rel="noreferrer noopener">
            {MAIL_URL}
          </a>
        </p>

        {error ? <ErrorBox error={error} /> : null}

        {mode === 'password' ? (
          <form className="stack mt-2" onSubmit={passwordLogin}>
            <Field label="校园邮箱" required hint="例如 2024xxxxxx@stu.xmu.edu.cn">
              <input
                className="input"
                type="email"
                autoComplete="username"
                placeholder=""
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                required
              />
            </Field>
            <Field label="密码" required>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <p className="tiny muted">
              还没设置密码？先用「验证码登录」登录，再到「我的」里设置。忘记密码同理，重设后旧密码立即失效。
            </p>
            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={busy || !account.trim() || !password}
            >
              {busy ? '正在登录…' : '登录'}
            </button>
          </form>
        ) : !sent ? (
          <form className="stack mt-2" onSubmit={sendCode}>
            <Field label="学校邮箱" required hint="例如 2024xxxxxx@stu.xmu.edu.cn">
              <input
                className="input"
                type="email"
                autoComplete="email"
                placeholder=""
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <button className="btn btn-primary btn-block" type="submit" disabled={busy || !email}>
              {busy ? '正在发送…' : '发送验证码'}
            </button>
            {noCodeButton}
          </form>
        ) : (
          <form className="stack mt-2" onSubmit={verify}>
            <Field label="6 位验证码" required hint="没收到？先看垃圾邮件；把 no-reply@chuandeng.xyz 加入白名单，或退回重发。">
              <input
                className="input"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                autoFocus
                required
              />
            </Field>
            <p className="tiny muted">
              邮件可能被 Coremail 放进垃圾箱。点「不是垃圾邮件」并加入白名单后，以后会正常送达。
            </p>
            {devCode ? <div className="dev-code">本地开发验证码：{devCode}</div> : null}
            <button className="btn btn-primary btn-block" type="submit" disabled={busy || code.length !== 6}>
              {busy ? '正在验证…' : '登录'}
            </button>
            <button
              type="button"
              className="link-btn small center"
              onClick={() => {
                setSent(false);
                setCode('');
                setDevCode(null);
              }}
            >
              换一个邮箱 / 重新发送
            </button>
            {noCodeButton}
          </form>
        )}

      </Card>
      <p className="center tiny muted mt-2">
        有异议？<Link to="/rights">权利人通道</Link> 无需登录。
      </p>

      {helpOpen ? (
        <Modal title="没收到验证码？" onClose={() => setHelpOpen(false)} wide>
          <p className="small">
            验证码发送有延迟，一般一分钟内会收到。如果你没收到邮件，请看看<strong>垃圾邮件</strong>里有没有——新站点发邮件容易被放进垃圾邮箱。
          </p>
          <p className="small mt-2">
            并把以下地址加入白名单：<code className="mono">no-reply@chuandeng.xyz</code>
          </p>
          <div className="mail-help">
            <figure>
              <img
                src="/help/mail-spam-folder.png"
                alt="厦大邮箱左侧「其他文件夹」展开后可以看到「垃圾邮件」"
                loading="lazy"
              />
              <figcaption>① 左侧「其他文件夹」→「垃圾邮件」</figcaption>
            </figure>
            <figure>
              <img
                src="/help/mail-whitelist.png"
                alt="邮箱设置里的「安全设置 → 白名单」，把发件地址加进去"
                loading="lazy"
              />
              <figcaption>② 设置 → 安全设置 → 白名单 → 添加</figcaption>
            </figure>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setHelpOpen(false)}>
              知道了
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
