import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading, ZoomableImage, formatBytes, formatDate } from '../ui';
import { OwnerVerdict } from './AdminParts';
import { MetadataEditor } from '../MetadataEditor';
import { useAuth } from '../auth';
import {
  MATERIAL_TYPES,
  REASON_CODES,
  REVIEW_CHECKLIST,
  type MaterialType,
} from '../../../shared/types';
import { courseLabel } from '../../../shared/naming';
import { collegeDisplay } from '../../../shared/colleges';

interface ReviewItem {
  id: string;
  title: string;
  description: string | null;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  material_type: MaterialType;
  tags: string[];
  quoted_sources: Record<string, unknown> | null;
  source_type: string;
  evidence_url: string | null;
  download_url: string;
  asset_name: string;
  asset_size: number;
  sha256: string;
  repo_owner: string;
  repo_name: string;
  tag: string;
  submitter_github: string | null;
  created_at: number;
  declared_at: number;
  verify_warnings: string[];
  verify_mocked: number;
  verified_at: number | null;
  teacher_authorized: boolean;
  review_count: number;
  content_kind: 'github' | 'link';
  source_url: string | null;
  college: string | null;
  colleges?: string[];
  department: string | null;
  preview_url: string | null;
  is_mine: boolean;
}

interface MyReview {
  decision: 'approve' | 'reject';
  reason_codes: string[];
  notes: string | null;
  suggested_category: string | null;
  created_at: number;
}

export default function ReviewDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync<{ item: ReviewItem; my_review: MyReview | null }>(
    () => api.get<{ item: ReviewItem; my_review: MyReview | null }>(`/api/review/${id}`),
    [id],
  );
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [reasons, setReasons] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [suggested, setSuggested] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [done, setDone] = useState<{ status: string; needs_arbitration: number } | null>(null);
  useDocumentTitle(data?.item.title ?? '审核');

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return null;
  const { item, my_review } = data;
  const typeMeta = MATERIAL_TYPES.find((t) => t.value === item.material_type);
  const sourceHref =
    item.content_kind === 'github'
      ? `https://github.com/${item.repo_owner}/${item.repo_name}/releases/tag/${item.tag}`
      : item.source_url ?? item.download_url;

  async function submit() {
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await api.post<{ status: string; needs_arbitration: number }>(`/api/review/${id}/decision`, {
        decision,
        reason_codes: decision === 'reject' ? reasons : [],
        notes,
        suggested_category: suggested || undefined,
      });
      setDone(res);
    } catch (err) {
      setSubmitError(err);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Card>
        <h1 style={{ fontSize: 22 }}>已记录你的结论</h1>
        <p className="muted mt-1">
          为了保持盲审，其他人的结论不会显示。这条当前状态：
          <span className="badge badge-lamp" style={{ marginLeft: 6 }}>
            {done.status === 'published' ? '已发布' : done.needs_arbitration ? '待管理员仲裁' : '仍在待审（等待第二位审核员）'}
          </span>
        </p>
        <div className="row mt-3">
          <button className="btn btn-primary" onClick={() => navigate('/review')}>
            回到审核队列
          </button>
        </div>
      </Card>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{item.title}</h1>
          <p className="sub">
            {courseLabel(item.course_code, item.course_name)
              ? `${courseLabel(item.course_code, item.course_name)} · `
              : ''}
            提交于 {formatDate(item.created_at, true)}
          </p>
        </div>
        <Link className="btn btn-ghost" to="/review">
          返回队列
        </Link>
      </div>

      {item.review_count > 0 && !my_review ? (
        <div className="notice notice-info" style={{ marginBottom: 16 }}>
          已有 {item.review_count} 位审核员提交了结论（内容不可见）。你独立判断即可。
        </div>
      ) : null}

      {item.verify_mocked ? (
        <div className="notice notice-warn" style={{ marginBottom: 16 }}>
          本地开发模式：这条的 GitHub 校验是模拟的，未真的访问 api.github.com。
        </div>
      ) : null}

      <div className="detail-grid">
        <div>
          <Card>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 17, margin: 0 }}>条目详情</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                修改条目信息
              </button>
            </div>
            <dl className="kv">
              <dt>类型</dt>
              <dd>
                {typeMeta?.label} — {typeMeta?.definition}
                <span className="badge" style={{ marginLeft: 8 }}>
                  {item.content_kind === 'link' ? '链接上传' : 'GitHub Release'}
                </span>
              </dd>
              {collegeDisplay(item) ? (
                <>
                  <dt>学院 / 系别</dt>
                  <dd>
                    {collegeDisplay(item)}
                    {item.department ? ` · ${item.department}` : ''}
                  </dd>
                </>
              ) : null}
              <dt>来源</dt>
              <dd>
                <a className="mono tiny" href={sourceHref} target="_blank" rel="noreferrer noopener" style={{ wordBreak: 'break-all' }}>
                  {sourceHref}
                </a>
                {item.evidence_url ? (
                  <>
                    {' · '}
                    <a href={item.evidence_url} target="_blank" rel="noreferrer noopener">
                      凭证
                    </a>
                  </>
                ) : null}
                {item.content_kind === 'link' ? (
                  <div className="tiny muted">链接上传：请先下载核对内容再决定</div>
                ) : null}
              </dd>
              {item.teacher ? (
                <>
                  <dt>授课教师</dt>
                  <dd>
                    {item.teacher}
                    {item.teacher_authorized ? <span className="badge badge-green"> 已录白名单</span> : null}
                  </dd>
                </>
              ) : null}
              {item.quoted_sources ? (
                <>
                  <dt>引用说明</dt>
                  <dd>{JSON.stringify(item.quoted_sources)}</dd>
                </>
              ) : null}
              <dt>整理者</dt>
              <dd>{item.submitter_github ? `@${item.submitter_github}` : '—'}</dd>
              {item.content_kind === 'github' ? (
                <>
                  <dt>文件</dt>
                  <dd className="mono tiny">{item.asset_name}</dd>
                  <dt>大小</dt>
                  <dd>{formatBytes(item.asset_size)}</dd>
                  <dt>SHA-256</dt>
                  <dd className="hash">{item.sha256}</dd>
                </>
              ) : null}
              <dt>承诺时间</dt>
              <dd>{formatDate(item.declared_at, true)}</dd>
            </dl>
            {item.preview_url ? (
              <ZoomableImage
                src={item.preview_url}
                alt="预览"
                title={item.title}
                className="preview-surface review-preview-btn"
              />
            ) : null}
            {item.description ? (
              <>
                <hr />
                <p style={{ whiteSpace: 'pre-wrap' }}>{item.description}</p>
              </>
            ) : null}
            <div className="row mt-2">
              <a
                className="btn btn-ghost btn-sm"
                href={item.content_kind === 'link' ? item.source_url ?? item.download_url : item.download_url}
                target="_blank"
                rel="noreferrer noopener"
              >
                打开文件自行检查
              </a>
              {item.tags.map((t) => (
                <span className="badge" key={t}>
                  #{t}
                </span>
              ))}
            </div>
          </Card>

          {item.verify_warnings.length > 0 ? (
            <div className="notice notice-warn mt-2">
              <strong>校验提示</strong>
              <ul className="check-list mt-1">
                {item.verify_warnings.map((w) => (
                  <li key={w}>
                    <span className="warn">!</span>
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <Card className="mt-2">
            <h2 style={{ fontSize: 16, marginBottom: 10 }}>四项检查</h2>
            <ul className="check-list">
              {REVIEW_CHECKLIST.map((text) => (
                <li key={text}>
                  <span className="ok">✓</span>
                  {text}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div>
          {user?.is_owner ? (
            <Card style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 16, marginBottom: 8 }}>站点所有者一票权</h2>
              <p className="small muted" style={{ marginBottom: 10 }}>
                跳过双人盲审，直接决定这条的去留。操作会写进审计日志。
              </p>
              <OwnerVerdict submissionId={item.id} onDone={() => navigate('/review')} />
            </Card>
          ) : null}
          {my_review ? (
            <Card>
              <h2 style={{ fontSize: 16 }}>你已经投过票</h2>
              <p className="small muted mt-1">
                结论：{my_review.decision === 'approve' ? '通过' : '驳回'}
                {my_review.reason_codes.length ? `（${my_review.reason_codes.join('、')}）` : ''}
                <br />
                {my_review.notes ?? ''}
                <br />
                {formatDate(my_review.created_at, true)}
              </p>
              <button className="btn btn-ghost mt-2 btn-block" onClick={() => navigate('/review')}>
                回队列
              </button>
            </Card>
          ) : item.is_mine ? (
            <Card>
              <h2 style={{ fontSize: 16 }}>这是你自己提交的条目</h2>
              <p className="small muted mt-1">
                为了保持双人盲审的独立性，普通审核员不能审自己的条目；
              </p>
              <button className="btn btn-ghost mt-2 btn-block" onClick={() => navigate('/review')}>
                回队列
              </button>
            </Card>
          ) : (
            <Card>
              <h2 style={{ fontSize: 16, marginBottom: 12 }}>给出你的结论</h2>
              {submitError ? <div style={{ marginBottom: 12 }}><ErrorBox error={submitError} /></div> : null}
              <div className="row" style={{ marginBottom: 14 }}>
                <button
                  type="button"
                  className={`btn ${decision === 'approve' ? 'btn-dark' : 'btn-ghost'}`}
                  onClick={() => setDecision('approve')}
                >
                  通过
                </button>
                <button
                  type="button"
                  className={`btn ${decision === 'reject' ? 'btn-danger' : 'btn-ghost'}`}
                  onClick={() => setDecision('reject')}
                >
                  驳回
                </button>
              </div>

              {decision === 'reject' ? (
                <div className="stack">
                  <p className="field-label">驳回理由（至少一项）</p>
                  <div style={{ maxHeight: 240, overflow: 'auto' }}>
                    {REASON_CODES.map((r) => (
                      <label className="check" key={r.value} style={{ marginBottom: 6 }}>
                        <input
                          type="checkbox"
                          checked={reasons.includes(r.value)}
                          onChange={(e) =>
                            setReasons((prev) =>
                              e.target.checked ? [...prev, r.value] : prev.filter((x) => x !== r.value),
                            )
                          }
                        />
                        <span>
                          <span className="mono tiny">{r.value}</span> {r.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="stack mt-2">
                <Field label={decision === 'reject' ? '给提交者的具体说明（必填）' : '备注（可选）'}>
                  <textarea
                    className="input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      decision === 'reject'
                        ? '哪一步不对、应该怎么改？越具体越省对方时间。'
                        : '例如：内容与课程匹配，引用比例正常。'
                    }
                  />
                </Field>
                <Field label="建议分类" hint="仅当分类明显不对时填">
                  <select className="input" value={suggested} onChange={(e) => setSuggested(e.target.value)}>
                    <option value="">（不修改）</option>
                    {MATERIAL_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <button
                className={`btn btn-block mt-2 ${decision === 'approve' ? 'btn-primary' : 'btn-danger'}`}
                onClick={submit}
                disabled={busy || (decision === 'reject' && (reasons.length === 0 || !notes.trim()))}
              >
                {busy ? '提交中…' : decision === 'approve' ? '确认通过' : '确认驳回'}
              </button>
              <p className="tiny muted mt-1">
                通过后如果另一位审核员也通过，条目会自动发布；任一驳回则进入管理员仲裁。
              </p>
            </Card>
          )}
        </div>
      </div>

      {editing ? (
        <MetadataEditor
          item={item}
          endpoint={`/api/review/${item.id}/meta`}
          pending
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : null}
    </>
  );
}
