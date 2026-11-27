import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field } from '../ui';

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

  function backToEmail() {
    setMode('code');
    setError(null);
    setSent(false);
    setCode('');
    setDevCode(null);
  }

  return (
    <div className="auth-card">
      <Card>
        <h1>{mode === 'password' ? '测试账号登录' : sent ? '输入验证码' : '校园邮箱登录'}</h1>
        <p className="auth-lead">
          {mode === 'password'
            ? '仅限站长预置的测试账号；普通同学请使用校园邮箱验证码。'
            : sent
              ? `验证码已发往 ${email}，10 分钟内有效。`
              : '只有厦大学生邮箱 @stu.xmu.edu.cn 可以登录'}
        </p>

        {error ? <ErrorBox error={error} /> : null}

        {mode === 'password' ? (
          <form className="stack mt-2" onSubmit={passwordLogin}>
            <Field label="测试账号" required>
              <input
                className="input"
                type="text"
                autoComplete="username"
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
            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={busy || !account.trim() || !password}
            >
              {busy ? '正在登录…' : '登录'}
            </button>
            <button type="button" className="link-btn small center" onClick={backToEmail}>
              返回校园邮箱登录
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
          </form>
        )}

      </Card>
      <p className="center tiny muted mt-2">
        有异议？<Link to="/rights">权利人通道</Link> 无需登录。
      </p>
    </div>
  );
}
