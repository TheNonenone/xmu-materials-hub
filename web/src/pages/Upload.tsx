import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle, useAsync } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import { MAX_LINKS_PER_BATCH, parseLinkInput } from '../lib/link-input';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field, Spinner } from '../ui';
import { MATERIAL_TYPES, type MaterialType } from '../../../shared/types';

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
  const defaultUploaderUrl = '/downloads/chuandeng-uploader.zip';
  const uploader = useAsync<{ url: string }>(
    () => api.get<{ url: string }>('/api/uploader').catch(() => ({ url: defaultUploaderUrl })),
    [],
  );
  const uploaderUrl = uploader.data?.url || defaultUploaderUrl;
  const linkQuota = useAsync<{ limit: number; used: number; remaining: number } | null>(
    () =>
      api
        .get<{ limit: number; used: number; remaining: number }>('/api/me/link-quota')
        .catch(() => null),
    [],
  );
  const [linkText, setLinkText] = useState('');
  const parsed = useMemo(() => parseLinkInput(linkText), [linkText]);
  const [form, setForm] = useState({
    title: '',
    course_name: '',
    material_type: 'lecture_notes' as MaterialType,
    college: '',
    department: '',
    description: '',
    tags: '',
  });
  const [preview, setPreview] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [commitments, setCommitments] = useState([false, false, false]);
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Created | null>(null);

  const filled = parsed.links;
  const quota = linkQuota.data;
  const quotaBlocked =
    !!quota && (quota.remaining <= 0 || filled.length > quota.remaining);
  const linkInputError = parsed.errors.length > 0 || parsed.overflow;
  const turnstileRequired = !config?.dev_mode && Boolean(config?.turnstile_site_key);
  const typeMeta = MATERIAL_TYPES.find((t) => t.value === form.material_type);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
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
        title: form.title,
        course_name: form.course_name || undefined,
        material_type: form.material_type,
        college: form.college || undefined,
        department: form.department || undefined,
        description: form.description || undefined,
        tags: form.tags.split(/[,，\s]+/).filter(Boolean),
        preview_url: preview || undefined,
        links: filled.map((url) => ({ url })),
        commitments,
        turnstileToken: token,
      });
      setResult(res);
      setLinkText('');
      linkQuota.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      // Turnstile token 一次性；无论成功失败都换一个新的 widget，避免重试时复用失效 token
      setToken(null);
      setTsKey((k) => k + 1);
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
          <p className="sub">把链接粘进方框，一行一个。文件放你自己的仓库或网盘，本站不存文件。</p>
        </div>
        <Link className="btn btn-ghost btn-sm" to="/help">
          怎么拿链接
        </Link>
      </div>

      {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}

      <form onSubmit={submit}>
        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">1</span>
            <div>
              <h2>粘贴链接</h2>
              <p>一行一个链接，最多 100 个；文件仍放在你自己的 GitHub 仓库或网盘。</p>
            </div>
          </div>
          <Field
            label="链接"
            required
            hint="一行一个链接，最多 100 个；从上传助手复制后可以直接粘贴。"
          >
            <textarea
              className="input link-textarea"
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder={'https://github.com/you/xmu-materials/releases/download/…/笔记.pdf\nhttps://github.com/you/xmu-materials/releases/download/…/试卷.pdf'}
            />
          </Field>

          {parsed.errors.length > 0 ? (
            <div className="notice notice-danger mt-2">
              <strong>链接格式有误</strong>
              <p className="tiny">要求一行一个链接；如果一次粘了多个，请用换行分开。</p>
              <ul className="link-error-list">
                {parsed.errors.slice(0, 6).map((e) => (
                  <li key={e.line}>
                    第 {e.line} 行：{e.message}
                  </li>
                ))}
                {parsed.errors.length > 6 ? <li>还有 {parsed.errors.length - 6} 行没显示…</li> : null}
              </ul>
            </div>
          ) : null}

          {parsed.overflow ? (
            <div className="notice notice-warn mt-2">
              <strong>一次最多 {MAX_LINKS_PER_BATCH} 个链接</strong>
              <p className="tiny">这次填了 {filled.length} 个，请分批提交。</p>
            </div>
          ) : null}

          <p className={`tiny mt-1 ${linkInputError ? 'text-danger' : 'muted'}`}>
            已识别 {filled.length} 个有效链接
            {parsed.errors.length > 0 ? `，${parsed.errors.length} 行格式有误` : ''}；每批最多 {MAX_LINKS_PER_BATCH} 个。
          </p>

          {quota ? (
            <p className={`tiny mt-1 ${quotaBlocked ? 'text-danger' : 'muted'}`}>
              今日已提交 {quota.used} / {quota.limit} 个链接，还剩 {quota.remaining} 个。
              {quota.remaining <= 0
                ? ' 今天的额度已用完。'
                : filled.length > quota.remaining
                  ? ` 本次填了 ${filled.length} 个，超过剩余额度。`
                  : ''}
            </p>
          ) : null}
          <p className="tiny muted mt-1">
            建议使用 GitHub Release 链接；如果你不知道如何获取链接，可以使用传灯 · GitHub 上传助手。
            {' '}
            <a href={uploaderUrl} download>
              下载上传助手（Windows）
            </a>
          </p>
        </Card>

        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">2</span>
            <div>
              <h2>资料信息</h2>
              <p>标题和类型必填，课程、学院、简介等建议填写，方便同学检索。</p>
            </div>
          </div>

          <div className="form-grid">
            <Field label="标题" required>
              <input
                className="input"
                value={form.title}
                onChange={(e) => update('title', e.target.value)}
                placeholder="例如：高数期末复习提纲"
              />
            </Field>
            <Field label="类型" required hint={typeMeta?.definition}>
              <select
                className="input"
                value={form.material_type}
                onChange={(e) => update('material_type', e.target.value as MaterialType)}
              >
                {MATERIAL_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="课程" hint="建议填写">
              <input
                className="input"
                value={form.course_name}
                onChange={(e) => update('course_name', e.target.value)}
                placeholder="高等数学 A"
              />
            </Field>
            <Field label="学院" hint="建议填写">
              <input
                className="input"
                list="colleges"
                value={form.college}
                onChange={(e) => update('college', e.target.value)}
                placeholder="信息学院"
              />
              <datalist id="colleges">
                {COLLEGES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="系别" hint="建议填写">
              <input
                className="input"
                value={form.department}
                onChange={(e) => update('department', e.target.value)}
                placeholder="计算机系"
              />
            </Field>
            <Field label="标签" hint="建议填写，需空格分隔">
              <input
                className="input"
                value={form.tags}
                onChange={(e) => update('tags', e.target.value)}
                placeholder="期末 复习"
              />
            </Field>
            <div className="span-2">
              <Field label="简介" hint="建议填写">
                <textarea
                  className="input"
                  value={form.description}
                  onChange={(e) => update('description', e.target.value)}
                  rows={3}
                />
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
          </div>
        </Card>

        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">3</span>
            <div>
              <h2>确认并提交</h2>
              <p>勾选下面的承诺后提交；审核通过才会公开。</p>
            </div>
          </div>

          <div className="stack">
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
            <Turnstile
              key={tsKey}
              siteKey={config?.turnstile_site_key ?? null}
              devMode={config?.dev_mode ?? false}
              onToken={setToken}
            />
          </div>

          <div className="row mt-3" style={{ justifyContent: 'flex-end' }}>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={
                busy ||
                quotaBlocked ||
                linkInputError ||
                filled.length === 0 ||
                !form.title.trim() ||
                !commitments.every(Boolean) ||
                (turnstileRequired && !token)
              }
            >
              {busy ? '提交中…' : `提交 ${filled.length} 条`}
            </button>
          </div>
        </Card>
      </form>
    </>
  );
}
