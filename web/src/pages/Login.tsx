import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../lib/hooks';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field } from '../ui';

export default function Login() {
  useDocumentTitle('登录');
  const { user, config, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = new URLSearchParams(location.search).get('next') || '/';

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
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
        turnstileToken: token,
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

  return (
    <div className="auth-card">
      <Card>
        <h1>{sent ? '输入验证码' : '用校园邮箱登录'}</h1>
        <p className="auth-lead">
          {sent
            ? `验证码已发往 ${email}，10 分钟内有效。`
            : '只有 @stu.xmu.edu.cn 邮箱可以登录。不需要注册，也不需要授权任何东西。'}
        </p>

        {error ? <ErrorBox error={error} /> : null}

        {!sent ? (
          <form className="stack mt-2" onSubmit={sendCode}>
            <Field label="校园邮箱" required hint="例如 2024xxxxxx@stu.xmu.edu.cn">
              <input
                className="input"
                type="email"
                autoComplete="email"
                placeholder="你的学号邮箱"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Turnstile siteKey={config?.turnstile_site_key ?? null} devMode={config?.dev_mode ?? false} onToken={setToken} />
            <button className="btn btn-primary btn-block" type="submit" disabled={busy || !email}>
              {busy ? '正在发送…' : '发送验证码'}
            </button>
          </form>
        ) : (
          <form className="stack mt-2" onSubmit={verify}>
            <Field label="6 位验证码" required hint="没收到？检查垃圾邮件，或退回重发。">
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

        <div className="divider-text">关于登录</div>
        <p className="tiny muted">
          我们只保存学校邮箱、学号（仅服务端）、GitHub 用户名与提交审核记录。邮箱只用于验证身份与关键通知，不做任何推送。
        </p>
        <p className="tiny muted mt-1">
          毕业后邮箱停用会怎样？账号与身份解耦，历史条目保留，登录可联系管理员迁移。
        </p>
      </Card>
      <p className="center tiny muted mt-2">
        有异议？<Link to="/rights">权利人通道</Link> 无需登录。
      </p>
    </div>
  );
}
