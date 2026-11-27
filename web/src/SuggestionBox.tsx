import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { ErrorBox, Field } from './ui';

const QQ = '2697911980';
const QQ_URL = `https://wpa.qq.com/msgrd?v=3&uin=${QQ}&site=qq&menu=yes`;

export default function SuggestionBox() {
  const { user } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);

  async function copyQq() {
    try {
      await navigator.clipboard.writeText(QQ);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/suggestions', {
        content,
        contact: contact.trim() || undefined,
      });
      setSent(true);
      setContent('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setOpen(false);
    setSent(false);
    setError(null);
  }

  return (
    <>
      <button
        type="button"
        className="suggestion-fab"
        onClick={() => setOpen(true)}
        aria-label="提建议"
        title="提建议"
      >
        <span aria-hidden>✎</span>
        <span>提建议</span>
      </button>

      {open ? (
        <div className="overlay" onMouseDown={close}>
          <div
            className="modal suggestion-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="suggestion-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <h3 id="suggestion-title">提建议 / 反馈问题</h3>
            <p className="muted">
              用着哪里不顺手、发现资料有问题，或者想要什么功能，都可以告诉我。
            </p>

            <div className="qq-box">
              <div>
                <b>站长 QQ：{QQ}</b>
                <div className="tiny muted">也可以直接加 QQ 联系我，备注「传灯」。</div>
              </div>
              <div className="row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={copyQq}>
                  {copied ? '已复制' : '复制 QQ'}
                </button>
                <a className="btn btn-ghost btn-sm" href={QQ_URL} target="_blank" rel="noreferrer noopener">
                  加 QQ
                </a>
              </div>
            </div>

            {sent ? (
              <div className="notice notice-ok mt-2">
                已收到，谢谢你！站长会尽快看。如果比较急，可以直接加 QQ。
              </div>
            ) : user ? (
              <form
                className="stack mt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) submit();
                }}
              >
                {error ? <ErrorBox error={error} /> : null}
                <Field label="建议内容" required hint="请尽量说清楚页面和操作，方便我复现。">
                  <textarea
                    className="input"
                    rows={4}
                    maxLength={2000}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="例如：搜索页筛选后翻页会回到第一页……"
                    required
                  />
                </Field>
                <Field label="联系方式（可选）" hint="邮箱 / QQ 都可以；留空也能提交。">
                  <input
                    className="input"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    maxLength={100}
                    placeholder={user.edu_email}
                  />
                </Field>
                <div className="modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
                    关闭
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={busy || content.trim().length < 4}>
                    {busy ? '提交中…' : '提交建议'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="stack mt-2">
                <p>登录后可以直接在这里提交；不登录也可以加 QQ 告诉我。</p>
                <div className="modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={close}>
                    关闭
                  </button>
                  <Link
                    className="btn btn-primary"
                    to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
                    onClick={close}
                  >
                    去登录
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
