import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field, formatDate } from '../ui';
import { RIGHTS_CLAIM_TYPES } from '../../../shared/types';

interface ClaimStatus {
  ticket: string;
  claim_type: string;
  status: string;
  created_at: number;
  resolved_at: number | null;
  resolution: string | null;
  submission: { id: string; title: string; course_code: string; status: string } | null;
}

export default function Rights() {
  useDocumentTitle('权利人通道');
  const { config } = useAuth();
  const [params] = useSearchParams();
  const prefill = params.get('submission') ?? params.get('id') ?? '';
  const [submissionId, setSubmissionId] = useState(prefill);
  const [claimType, setClaimType] = useState('copyright');
  const [email, setEmail] = useState('');
  const [statement, setStatement] = useState('');
  const [evidence, setEvidence] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [ticket, setTicket] = useState<string | null>(null);

  // 工单查询
  const [ticketQuery, setTicketQuery] = useState(prefill ? '' : '');
  const [trackEmail, setTrackEmail] = useState('');
  const [trackCode, setTrackCode] = useState('');
  const [trackSent, setTrackSent] = useState(false);
  const [trackBusy, setTrackBusy] = useState(false);
  const [trackError, setTrackError] = useState<unknown>(null);
  const [trackDevCode, setTrackDevCode] = useState<string | null>(null);
  const [claim, setClaim] = useState<ClaimStatus | null>(null);

  const id = extractId(submissionId);
  const target = useAsync<{ id: string; title: string; course_code: string; status: string } | null>(
    () =>
      id
        ? api
            .get<{ id: string; title: string; course_code: string; status: string }>(
              `/api/rights/target/${encodeURIComponent(id)}`,
            )
            .catch(() => null)
        : Promise.resolve(null),
    [id],
  );

  useEffect(() => {
    if (ticket) setTicketQuery(ticket);
  }, [ticket]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!id) {
      setError(new Error('请填写条目链接或条目 ID'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ ticket: string }>('/api/rights', {
        submission_id: id,
        claim_type: claimType,
        contact_email: email,
        statement,
        evidence_url: evidence || undefined,
        turnstileToken: token,
      });
      setTicket(res.ticket);
      setTrackEmail(email);
    } catch (err) {
      setError(err);
      // token 已被消耗，换一个新的 widget 再试
      setToken(null);
      setTsKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function requestTrackCode(e: FormEvent) {
    e.preventDefault();
    setTrackBusy(true);
    setTrackError(null);
    try {
      const res = await api.post<{ dev_code?: string }>('/api/rights/track/request', {
        ticket: ticketQuery,
        email: trackEmail,
      });
      setTrackSent(true);
      setTrackDevCode(res.dev_code ?? null);
    } catch (err) {
      setTrackError(err);
    } finally {
      setTrackBusy(false);
    }
  }

  async function verifyTrackCode(e: FormEvent) {
    e.preventDefault();
    setTrackBusy(true);
    setTrackError(null);
    try {
      const res = await api.post<ClaimStatus>('/api/rights/track/verify', {
        ticket: ticketQuery,
        email: trackEmail,
        code: trackCode,
      });
      setClaim(res);
    } catch (err) {
      setTrackError(err);
    } finally {
      setTrackBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>权利人通道</h1>
          <p className="sub">无需注册。收到通知后我们<strong>先下架，再沟通</strong>。</p>
        </div>
      </div>

      <div className="grid grid-2">
        <div>
          {ticket ? (
            <Card>
              <h2 style={{ fontSize: 20 }}>已受理，条目已暂时下架</h2>
              <p className="muted small mt-1">
                工单号
                <span className="badge badge-lamp" style={{ marginLeft: 8, fontSize: 14 }}>
                  {ticket}
                </span>
              </p>
              <div className="notice notice-success mt-2">
                我们会在 24 小时内响应，48 小时内处置完毕。请保留工单号，可用下方「查询进度」查看。
              </div>
              {target.data ? (
                <p className="small mt-2">
                  被投诉条目：{target.data.title}（{target.data.course_code}）
                </p>
              ) : null}
            </Card>
          ) : (
            <Card>
              <h2 style={{ fontSize: 19, marginBottom: 4 }}>提交权利投诉</h2>
              <p className="muted small" style={{ marginBottom: 16 }}>
                如果你是某份资料的权利人，或条目包含你的个人信息，直接在这里提交。
              </p>
              {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}
              <form className="stack" onSubmit={submit}>
                <Field
                  label="被投诉条目"
                  required
                  hint="粘贴资料页链接，或直接填条目 ID。从资料详情页进来会自动填好。"
                >
                  <input
                    className="input"
                    value={submissionId}
                    onChange={(e) => setSubmissionId(e.target.value)}
                    placeholder="https://chuandeng.xyz/m/xxxx 或 xxxx"
                  />
                </Field>
                {id && target.data ? (
                  <div className="notice notice-info">
                    目标条目：<strong>{target.data.title}</strong>（{target.data.course_code}）
                  </div>
                ) : id && !target.loading ? (
                  <p className="field-msg">没找到这个条目，请检查链接。</p>
                ) : null}

                <Field label="权利类型" required>
                  <select className="input" value={claimType} onChange={(e) => setClaimType(e.target.value)}>
                    {RIGHTS_CLAIM_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="联系邮箱" required hint="用于回执与进度查询，不会公开">
                  <input
                    className="input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </Field>

                <Field label="权利凭证链接" hint="可选：作品页面、授权文件、发布记录等">
                  <input className="input" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" />
                </Field>

                <Field label="声明" required hint="说明你是哪份资料的权利人、要求删除哪部分内容">
                  <textarea
                    className="input"
                    value={statement}
                    onChange={(e) => setStatement(e.target.value)}
                    placeholder="本人是《……》的作者/权利人，站内条目……未经授权……"
                  />
                </Field>

                <Turnstile
                  key={tsKey}
                  siteKey={config?.turnstile_site_key ?? null}
                  devMode={config?.dev_mode ?? false}
                  onToken={setToken}
                />

                <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                  {busy ? '提交中…' : '提交投诉（条目将立即下架）'}
                </button>
              </form>
            </Card>
          )}
        </div>

        <div>
          <Card>
            <h2 style={{ fontSize: 17, marginBottom: 10 }}>我们会怎么做</h2>
            <dl className="kv">
              <dt>T+0</dt>
              <dd>条目立即下架，邮件回执，同时通知提交者</dd>
              <dt>T+24h</dt>
              <dd>人工核验凭证并回复工单</dd>
              <dt>T+48h</dt>
              <dd>成立 → 下架；不成立 → 恢复并说明理由</dd>
              <dt>T+72h</dt>
              <dd>提交者可提交反证申诉</dd>
            </dl>
            <div className="notice mt-2">
              下架的成本是不对称的：错下一份索引，我们损失一条记录；迟下一步，可能是律师函。
              所以本站{''}
              <strong>只做「先下架、后核实」</strong>。
            </div>
          </Card>

          <Card className="mt-2">
            <h2 style={{ fontSize: 17, marginBottom: 10 }}>查询进度</h2>
            {trackError ? <div style={{ marginBottom: 12 }}><ErrorBox error={trackError} /></div> : null}
            {!trackSent ? (
              <form className="stack" onSubmit={requestTrackCode}>
                <Field label="工单号" required>
                  <input className="input" value={ticketQuery} onChange={(e) => setTicketQuery(e.target.value.toUpperCase())} placeholder="R-2026-0001" />
                </Field>
                <Field label="联系邮箱" required>
                  <input className="input" value={trackEmail} onChange={(e) => setTrackEmail(e.target.value)} />
                </Field>
                <button className="btn btn-ghost btn-block" type="submit" disabled={trackBusy}>
                  {trackBusy ? '发送中…' : '发送验证码'}
                </button>
              </form>
            ) : claim ? (
              <div>
                <p className="small">
                  <strong>{claim.ticket}</strong> · {claimTypeLabel(claim.claim_type)} · 提交于 {formatDate(claim.created_at)}
                </p>
                <dl className="kv mt-1">
                  <dt>状态</dt>
                  <dd>{claimStatusLabel(claim.status)}</dd>
                  <dt>条目</dt>
                  <dd>{claim.submission?.title ?? '—'}</dd>
                  <dt>处置结果</dt>
                  <dd>{claim.resolution ?? '处理中'}</dd>
                  <dt>更新时间</dt>
                  <dd>{claim.resolved_at ? formatDate(claim.resolved_at) : '—'}</dd>
                </dl>
              </div>
            ) : (
              <form className="stack" onSubmit={verifyTrackCode}>
                <p className="small muted">
                  验证码已发往 {trackEmail}（如果工单号与邮箱匹配）。{trackDevCode ? `本地开发验证码：${trackDevCode}` : ''}
                </p>
                <Field label="6 位验证码" required>
                  <input
                    className="input"
                    value={trackCode}
                    onChange={(e) => setTrackCode(e.target.value.replace(/\D/g, ''))}
                    maxLength={6}
                  />
                </Field>
                <button className="btn btn-primary btn-block" type="submit" disabled={trackBusy}>
                  {trackBusy ? '验证中…' : '查询'}
                </button>
              </form>
            )}
          </Card>

          <p className="tiny muted mt-2">
            投诉处理与免责声明见 <Link to="/disclaimer">免责声明</Link>。提交后请保留工单号；如需补充材料，
            可再次提交并在声明里注明原工单号。
          </p>
        </div>
      </div>
    </>
  );
}

function extractId(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const m = /\/m\/([0-9a-fA-F-]{36})/.exec(s);
  if (m) return m[1] ?? '';
  if (/^[0-9a-fA-F-]{36}$/.test(s)) return s;
  return s;
}

function claimTypeLabel(v: string): string {
  return RIGHTS_CLAIM_TYPES.find((x) => x.value === v)?.label ?? v;
}

function claimStatusLabel(v: string): string {
  return (
    { open: '处理中', upheld: '已成立（条目已下架）', rejected: '不成立（条目已恢复）', withdrawn: '已撤回' } as Record<
      string,
      string
    >
  )[v] ?? v;
}
