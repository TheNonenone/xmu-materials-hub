import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field, Spinner } from '../ui';
import {
  MATERIAL_TYPES,
  SOURCE_TYPES,
  materialTypeMeta,
  sourceTypeMeta,
  type MaterialType,
  type SourceType,
} from '../../../shared/types';

const COLLEGES = [
  '数学科学学院',
  '物理科学与技术学院',
  '化学化工学院',
  '信息学院',
  '经济学院',
  '管理学院',
  '法学院',
  '外文学院',
  '新闻传播学院',
  '生命科学学院',
  '海洋与地球学院',
  '环境与生态学院',
  '建筑与土木工程学院',
  '电子科学与技术学院',
  '航空航天学院',
  '材料学院',
  '人文学院',
  '公共事务学院',
  '艺术学院',
  '医学院',
  '体育教学部',
];

const COMMITMENTS = [
  '我拥有这份资料的著作权，或已取得权利人明确授权。',
  '不含正在售卖的内容、他人隐私或违法信息。',
  '没有从他人网站、店铺或小程序爬取、转存。',
  '因我提交引发的纠纷由我承担全部责任。',
];

interface Created {
  ok: boolean;
  batch_id: string;
  created: { id: string; title: string; url: string }[];
  skipped: { url: string; reason: string }[];
}

export default function Upload() {
  useDocumentTitle('上传');
  const { user, config } = useAuth();
  const [links, setLinks] = useState('');
  const [meta, setMeta] = useState({
    title: '',
    course_code: '',
    course_name: '',
    year: String(new Date().getFullYear()),
    season: 'f',
    material_type: 'lecture_notes' as MaterialType,
    teacher: '',
    source_type: 'self_authored' as SourceType,
    evidence_url: '',
    college: '',
    department: '',
    description: '',
    tags: '',
  });
  const [preview, setPreview] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [commitments, setCommitments] = useState([false, false, false, false]);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Created | null>(null);

  const typeMeta = materialTypeMeta(meta.material_type);
  const sourceMeta = sourceTypeMeta(meta.source_type);
  const term = `${meta.year}${meta.season}`;
  // 只有配置了 Turnstile 才要求 token；未配置时服务端会跳过
  const turnstileRequired = !config?.dev_mode && Boolean(config?.turnstile_site_key);

  const parsedLinks = useMemo(
    () =>
      links
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const i = line.indexOf('|');
          if (i < 0) return { url: line };
          return { url: line.slice(0, i).trim(), title: line.slice(i + 1).trim() || undefined };
        })
        .filter((x) => x.url),
    [links],
  );

  function update<K extends keyof typeof meta>(key: K, value: (typeof meta)[K]) {
    setMeta((m) => ({ ...m, [key]: value }));
  }

  async function pickPreview(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file, 600 * 1024);
      const res = await api.post<{ url: string }>('/api/previews', { dataUrl });
      setPreview(res.url);
    } catch (err) {
      setPreviewError((err as Error).message);
    } finally {
      setPreviewBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.post<Created>('/api/submissions/links', {
        meta: {
          ...meta,
          teacher: meta.teacher || undefined,
          evidence_url: meta.evidence_url || undefined,
          college: meta.college || undefined,
          department: meta.department || undefined,
          description: meta.description || undefined,
          tags: meta.tags.split(/[,，\s]+/).filter(Boolean),
          term,
        },
        links: parsedLinks,
        preview_url: preview || undefined,
        commitments,
        turnstileToken: token,
      });
      setResult(res);
      setLinks('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;

  if (user.probation && user.role === 'student' && !user.is_owner) {
    return (
      <Card style={{ maxWidth: 560, margin: '20px auto', textAlign: 'center' }}>
        <h2 style={{ fontSize: 20 }}>临时身份</h2>
        <p className="muted small mt-1">先答对入门题，才能上传。</p>
        <Link className="btn btn-primary mt-2" to="/quiz">
          去答题
        </Link>
      </Card>
    );
  }

  if (result) {
    return (
      <Card style={{ maxWidth: 640, margin: '10px auto' }}>
        <h2 style={{ fontSize: 20 }}>已提交 {result.created.length} 条</h2>
        <p className="muted small mt-1">审核通过后会出现在站内。</p>
        {result.created.length > 0 ? (
          <ul className="check-list mt-2">
            {result.created.map((x) => (
              <li key={x.id}>
                <span className="ok">✓</span>
                <span>{x.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {result.skipped.length > 0 ? (
          <div className="notice notice-warn mt-2">
            <strong>跳过 {result.skipped.length} 条</strong>
            {result.skipped.map((s) => (
              <p key={s.url} className="tiny" style={{ marginTop: 4 }}>
                {s.url} — {s.reason}
              </p>
            ))}
          </div>
        ) : null}
        <div className="row mt-3">
          <Link className="btn btn-primary" to="/me">
            我的上传
          </Link>
          <button className="btn btn-ghost" onClick={() => setResult(null)}>
            再传一批
          </button>
        </div>
      </Card>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>上传</h1>
          <p className="sub">只填链接，一次可传多条。文件放你自己的仓库或网盘，本站不存文件。</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/help">
          怎么拿链接
        </Link>
      </div>

      {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}

      <form onSubmit={submit}>
        <Card>
          <Field label="链接" required hint="每行一条；可写成「链接 | 标题」。支持 GitHub Release、网盘、任何可下载的 https 链接。">
            <textarea
              className="input link-input"
              value={links}
              onChange={(e) => setLinks(e.target.value)}
              placeholder={'https://github.com/you/xmu-materials/releases/download/math101-2026f-notes-v1/math101-2026f-notes-final.pdf | 高数期末提纲\nhttps://…/第二份资料.pdf'}
              required
            />
          </Field>
          <p className="tiny muted">已识别 {parsedLinks.length} 条链接</p>

          <div className="form-grid mt-2">
            <Field label="课程代码" required>
              <input className="input" value={meta.course_code} onChange={(e) => update('course_code', e.target.value)} placeholder="math101" />
            </Field>
            <Field label="课程名称">
              <input className="input" value={meta.course_name} onChange={(e) => update('course_name', e.target.value)} placeholder="高等数学 A" />
            </Field>
            <Field label="标题" required hint="多条链接时作为公共标题；单条可用「链接 | 标题」覆盖">
              <input
                className="input"
                value={meta.title}
                onChange={(e) => update('title', e.target.value)}
                placeholder="例如：高数 A 期末复习提纲"
              />
            </Field>
            <Field label="学期" required>
              <div className="row">
                <select className="input" style={{ width: 110 }} value={meta.year} onChange={(e) => update('year', e.target.value)}>
                  {Array.from({ length: 8 }, (_, i) => new Date().getFullYear() + 1 - i).map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>
                <select className="input" style={{ width: 110 }} value={meta.season} onChange={(e) => update('season', e.target.value)}>
                  <option value="f">秋</option>
                  <option value="s">春</option>
                  <option value="u">夏</option>
                </select>
              </div>
            </Field>
            <Field label="类型" required hint={typeMeta?.forbid ?? typeMeta?.definition}>
              <select className="input" value={meta.material_type} onChange={(e) => update('material_type', e.target.value as MaterialType)}>
                {MATERIAL_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            {meta.material_type === 'teacher_slides' ? (
              <Field label="授课教师" required hint="必须已在授权白名单里">
                <input className="input" value={meta.teacher} onChange={(e) => update('teacher', e.target.value)} placeholder="张三" />
              </Field>
            ) : null}
            <Field label="学院" hint="用于院榜，可不填">
              <input className="input" list="colleges" value={meta.college} onChange={(e) => update('college', e.target.value)} placeholder="信息学院" />
              <datalist id="colleges">
                {COLLEGES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="系别" hint="可不填">
              <input className="input" value={meta.department} onChange={(e) => update('department', e.target.value)} placeholder="计算机系" />
            </Field>
            <Field label="来源" required hint={sourceMeta?.hint}>
              <select className="input" value={meta.source_type} onChange={(e) => update('source_type', e.target.value as SourceType)}>
                {SOURCE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            {sourceMeta?.needsEvidence ? (
              <Field label="授权凭证链接" required>
                <input className="input" value={meta.evidence_url} onChange={(e) => update('evidence_url', e.target.value)} placeholder="https://…" />
              </Field>
            ) : null}
            <div className="span-2">
              <Field label="简介" hint="可不填">
                <textarea className="input" value={meta.description} onChange={(e) => update('description', e.target.value)} rows={3} />
              </Field>
            </div>
            <div className="span-2">
              <Field label="预览图" hint="可选，PNG/JPG/WebP ≤600KB">
                <div className="row">
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickPreview} />
                  {previewBusy ? <Spinner label="上传中" /> : null}
                  {preview ? (
                    <>
                      <img src={preview} alt="预览" style={{ height: 56, borderRadius: 8 }} />
                      <button type="button" className="link-btn small" onClick={() => setPreview(null)}>
                        移除
                      </button>
                    </>
                  ) : null}
                </div>
                {previewError ? <p className="field-msg">{previewError}</p> : null}
              </Field>
            </div>
            <Field label="标签" hint="空格分隔">
              <input className="input" value={meta.tags} onChange={(e) => update('tags', e.target.value)} placeholder="期末 复习" />
            </Field>
          </div>

          <div className="stack mt-3">
            {COMMITMENTS.map((text, i) => (
              <label className="check" key={text}>
                <input
                  type="checkbox"
                  checked={commitments[i] ?? false}
                  onChange={(e) => setCommitments((c) => c.map((v, idx) => (idx === i ? e.target.checked : v)))}
                />
                <span className="small">{text}</span>
              </label>
            ))}
          </div>

          <div className="mt-2">
            <Turnstile siteKey={config?.turnstile_site_key ?? null} devMode={config?.dev_mode ?? false} onToken={setToken} />
          </div>

          <div className="row mt-3" style={{ justifyContent: 'flex-end' }}>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={
                busy ||
                parsedLinks.length === 0 ||
                !meta.title.trim() ||
                !meta.course_code.trim() ||
                !commitments.every(Boolean) ||
                (turnstileRequired && !token)
              }
            >
              {busy ? '提交中…' : `提交 ${parsedLinks.length} 条`}
            </button>
          </div>
        </Card>
      </form>
    </>
  );
}
