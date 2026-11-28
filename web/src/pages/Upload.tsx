import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle, useAsync } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import CollegePicker from '../CollegePicker';
import { detectLinkForm } from '../../../shared/link-form';
import { MAX_LINKS_PER_BATCH, parseLinkInput } from '../lib/link-input';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field, Modal, Spinner } from '../ui';
import { MATERIAL_TYPES, type MaterialType } from '../../../shared/types';

const COMMITMENTS = [
  '不含正在售卖的内容、他人隐私或违法信息。也没有从他人网站、店铺或小程序爬取、转存。',
];

interface Created {
  ok: boolean;
  batch_id: string;
  created: { id: string; title: string; url: string }[];
  skipped: { url: string; reason: string }[];
}

interface LinkRow {
  id: string;
  url: string;
  title: string;
}

interface UploadForm {
  course_name: string;
  material_type: MaterialType;
  college: string;
  department: string;
  description: string;
  tags: string;
}

interface UploadDraft {
  rows: { url: string; title: string }[];
  form: UploadForm;
  preview: string | null;
  saved_at: number;
}

const DRAFT_PREFIX = 'cd.upload.draft.v1:';
const DRAFT_TTL_MS = 7 * 24 * 3600 * 1000;

const EMPTY_FORM: UploadForm = {
  course_name: '',
  material_type: 'lecture_notes',
  college: '',
  department: '',
  description: '',
  tags: '',
};

function rowId(): string {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function newLinkRow(): LinkRow {
  return {
    id: rowId(),
    url: '',
    title: '',
  };
}

function draftKey(userId: string): string {
  return `${DRAFT_PREFIX}${userId}`;
}

function draftStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** 读取本机草稿；过期或损坏一律当作没有。 */
function readDraft(userId: string | undefined): UploadDraft | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<UploadDraft> | null;
    if (!d || !Array.isArray(d.rows) || typeof d.saved_at !== 'number') return null;
    if (Date.now() - d.saved_at > DRAFT_TTL_MS) {
      localStorage.removeItem(draftKey(userId));
      return null;
    }
    const rows = d.rows
      .slice(0, MAX_LINKS_PER_BATCH)
      .map((r) => ({ url: draftStr(r?.url, 2000), title: draftStr(r?.title, 120) }))
      .filter((r) => r.url || r.title);
    const f = (d.form ?? {}) as Partial<UploadForm>;
    const material_type = MATERIAL_TYPES.some((t) => t.value === f.material_type)
      ? (f.material_type as MaterialType)
      : 'lecture_notes';
    return {
      rows,
      form: {
        course_name: draftStr(f.course_name, 120),
        material_type,
        college: draftStr(f.college, 60),
        department: draftStr(f.department, 60),
        description: draftStr(f.description, 2000),
        tags: draftStr(f.tags, 200),
      },
      preview: typeof d.preview === 'string' && d.preview ? d.preview.slice(0, 500) : null,
      saved_at: d.saved_at,
    };
  } catch {
    return null;
  }
}

function writeDraft(userId: string, draft: UploadDraft): void {
  try {
    localStorage.setItem(draftKey(userId), JSON.stringify(draft));
  } catch {
    // 隐私模式或空间不足时静默放弃，不影响正常上传
  }
}

function removeDraft(userId: string): void {
  try {
    localStorage.removeItem(draftKey(userId));
  } catch {
    // ignore
  }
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
  const draft = useMemo(() => readDraft(user?.id), [user?.id]);
  const [rows, setRows] = useState<LinkRow[]>(() =>
    draft && draft.rows.length > 0
      ? draft.rows.map((r) => ({ id: rowId(), url: r.url, title: r.title }))
      : [newLinkRow()],
  );
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [form, setForm] = useState<UploadForm>(() => draft?.form ?? EMPTY_FORM);
  const [preview, setPreview] = useState<string | null>(() => draft?.preview ?? null);
  const [restored, setRestored] = useState(() => Boolean(draft));
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [commitments, setCommitments] = useState(() => COMMITMENTS.map(() => false));
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Created | null>(null);

  // 本地草稿：刷新/误关页面后还能接着填；提交成功后清空
  useEffect(() => {
    if (!user?.id) return;
    const hasContent =
      rows.some((r) => r.url.trim() || r.title.trim()) ||
      Boolean(form.course_name || form.college || form.department || form.description || form.tags || preview) ||
      form.material_type !== 'lecture_notes';
    const timer = window.setTimeout(() => {
      if (!hasContent) {
        removeDraft(user.id);
        return;
      }
      writeDraft(user.id, {
        rows: rows.map(({ url, title }) => ({ url, title })),
        form,
        preview,
        saved_at: Date.now(),
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [rows, form, preview, user?.id]);

  const rowResults = useMemo(
    () =>
      rows.map((row) => {
        const value = row.url.trim();
        if (!value) return { url: null as string | null, error: null as string | null, filled: false };
        const parsed = parseLinkInput(value);
        if (parsed.links.length > 1) {
          return { url: null, error: '一个方框只能填一个链接，多个链接请用「批量上传」', filled: true };
        }
        if (parsed.errors.length > 0) {
          return { url: null, error: parsed.errors[0]!.message, filled: true };
        }
        if (parsed.links.length === 0) {
          return { url: null, error: '链接格式有误', filled: true };
        }
        return { url: parsed.links[0]!, error: null as string | null, filled: true };
      }),
    [rows],
  );
  const batchParsed = useMemo(() => parseLinkInput(batchText), [batchText]);
  const validRows = rows
    .map((row, index) => ({ row, url: rowResults[index]!.url }))
    .filter((x): x is { row: LinkRow; url: string } => Boolean(x.url));
  const filledCount = rowResults.filter((r) => r.filled).length;
  const repoCount = rowResults.filter((r) => r.url && detectLinkForm(r.url) === 'repo').length;
  const linkInputError = rowResults.some((r) => r.error);
  const missingTitles = validRows.filter((x) => x.row.title.trim().length < 2).length;
  const existingForBatch = rows.filter((row) => row.url.trim() || row.title.trim()).length;
  const batchAvailable = Math.max(0, MAX_LINKS_PER_BATCH - existingForBatch);
  const batchTooMany = batchParsed.links.length > batchAvailable;
  const quota = linkQuota.data;
  const quotaBlocked = !!quota && (quota.remaining <= 0 || validRows.length > quota.remaining);
  const turnstileRequired = !config?.dev_mode && Boolean(config?.turnstile_site_key);
  const typeMeta = MATERIAL_TYPES.find((t) => t.value === form.material_type);

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function updateRow(id: string, patch: Partial<Pick<LinkRow, 'url' | 'title'>>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setRows((prev) => (prev.length >= MAX_LINKS_PER_BATCH ? prev : [...prev, newLinkRow()]));
  }

  function removeRow(id: string) {
    setRows((prev) => {
      if (prev.length <= 1) return [newLinkRow()];
      return prev.filter((row) => row.id !== id);
    });
  }

  function openBatch() {
    setBatchText('');
    setBatchOpen(true);
  }

  function confirmBatch() {
    if (
      batchParsed.links.length === 0 ||
      batchParsed.errors.length > 0 ||
      batchParsed.overflow ||
      batchTooMany
    ) {
      return;
    }
    const base = rows.filter((row) => row.url.trim() || row.title.trim());
    const generated = batchParsed.links.slice(0, batchAvailable).map((url) => ({ ...newLinkRow(), url }));
    setRows([...base, ...generated]);
    setBatchOpen(false);
    setBatchText('');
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
    if (validRows.length === 0 || linkInputError || missingTitles > 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const batchTitle = validRows[0]!.row.title.trim();
      const res = await api.post<Created>('/api/submissions/links', {
        title: batchTitle,
        course_name: form.course_name || undefined,
        material_type: form.material_type,
        college: form.college || undefined,
        department: form.department || undefined,
        description: form.description || undefined,
        tags: form.tags.split(/[,，\s]+/).filter(Boolean),
        preview_url: preview || undefined,
        links: validRows.map((x) => ({ url: x.url, title: x.row.title.trim() })),
        commitments,
        turnstileToken: token,
      });
      setResult(res);
      setRows([newLinkRow()]);
      setPreview(null);
      setRestored(false);
      if (user?.id) removeDraft(user.id);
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

  function discardDraft() {
    if (user?.id) removeDraft(user.id);
    setRows([newLinkRow()]);
    setForm({ ...EMPTY_FORM });
    setPreview(null);
    setRestored(false);
    setCommitments(COMMITMENTS.map(() => false));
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
          <p className="sub">一个链接一个方框，每个链接单独填标题；需要批量时点「批量上传」。</p>
        </div>
        {/*先注释，之后有需要再加回来
        <Link className="btn btn-ghost btn-sm" to="/help">
          怎么拿链接
        </Link> 
        */}
        
        
      </div>

      {restored ? (
        <div className="notice notice-success" style={{ marginBottom: 14 }}>
          已恢复上次未提交的草稿。
          <button type="button" className="link-btn small" style={{ marginLeft: 8 }} onClick={discardDraft}>
            清空草稿
          </button>
        </div>
      ) : null}

      {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}

      <form onSubmit={submit}>
        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">1</span>
            <div>
              <h2>粘贴链接</h2>
              <p>一方框一链接；每个链接单独填标题。可以「批量上传」。</p>
            </div>
          </div>

          <div className="upload-tools">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={addRow}
              disabled={rows.length >= MAX_LINKS_PER_BATCH}
            >
              + 一个链接
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openBatch}>
              批量上传…
            </button>
            <span className="tiny muted">
              {rows.length} 个链接框 · 每批最多 {MAX_LINKS_PER_BATCH} 个
            </span>
          </div>

          <div className="link-rows">
            {rows.map((row, index) => {
              const rowResult = rowResults[index]!;
              return (
                <div className="link-row" key={row.id}>
                  <div className="link-row-top">
                    <span className="link-row-no">#{index + 1}</span>
                    {rowResult.url && detectLinkForm(rowResult.url) === 'repo' ? (
                      <span className="badge badge-blue">仓库首页</span>
                    ) : null}
                    <button type="button" className="link-btn small" onClick={() => removeRow(row.id)}>
                      删除
                    </button>
                  </div>
                  <Field label="链接" required hint="一方框一链接">
                    <input
                      className="input"
                      value={row.url}
                      onChange={(e) => updateRow(row.id, { url: e.target.value })}
                      placeholder="任意链接，下载链接->点击后下载，网站链接->点击后跳转"
                      aria-label="链接"
                      spellCheck={false}
                    />
                  </Field>
                  {rowResult.error ? <p className="field-msg">{rowResult.error}</p> : null}
                  <Field label="标题" required hint="链接对应的资料标题">
                    <input
                      className="input"
                      value={row.title}
                      maxLength={120}
                      onChange={(e) => updateRow(row.id, { title: e.target.value })}
                      placeholder="例如：高数期末复习提纲"
                      aria-label="标题"
                    />
                  </Field>
                </div>
              );
            })}
          </div>

          {repoCount > 0 ? (
            <div className="notice notice-warn mt-2">
              <strong>检测到 {repoCount} 个 GitHub 仓库首页</strong>
              <p className="tiny">
                会标记为「仓库」链接；用户点开需要能访问 GitHub。建议优先贴具体的 Release 直链，或在简介里补充备用镜像。
              </p>
            </div>
          ) : null}

          {linkInputError ? (
            <div className="notice notice-danger mt-2">
              <strong>链接格式有误</strong>
              <p className="tiny">一个方框只能填一个链接；需要一次粘贴多个，请点「批量上传」。</p>
            </div>
          ) : null}

          {missingTitles > 0 ? (
            <div className="notice notice-warn mt-2">
              <strong>还有 {missingTitles} 个链接标题没填好</strong>
              <p className="tiny">每个文件都要有自己的标题（至少 2 个字），审核通过后才能被正确检索。</p>
            </div>
          ) : null}

          <p className={`tiny mt-1 ${linkInputError || missingTitles > 0 ? 'text-danger' : 'muted'}`}>
            已填 {filledCount} 个链接；每个链接都要填标题。
          </p>

          {quota ? (
            <p className={`tiny mt-1 ${quotaBlocked ? 'text-danger' : 'muted'}`}>
              今日已提交 {quota.used} / {quota.limit} 个链接。
              {quota.remaining <= 0
                ? ' 今天的额度已用完。'
                : filledCount > quota.remaining
                  ? ` 本次填了 ${filledCount} 个，超过剩余额度。`
                  : ''}
            </p>
          ) : null}
          <p className="tiny muted mt-1">
            如果你手上有资料却不知道如何获取链接，可以使用传灯 · GitHub 上传助手。
            {' '}
            <a href={uploaderUrl} download>
              点击下载上传助手（Windows）
            </a>
          </p>
        </Card>

        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">2</span>
            <div>
              <h2>资料信息</h2>
              <p>对这一批链接都生效；标题请在上一步分别填写。</p>
            </div>
          </div>

          <div className="form-grid">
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
            <Field label="课程">
              <input
                className="input"
                value={form.course_name}
                onChange={(e) => update('course_name', e.target.value)}
                placeholder=""
              />
            </Field>
            <Field label="学院">
              <CollegePicker
                value={form.college}
                onChange={(value) => update('college', value)}
                placeholder="不填默认为「其他」"
                ariaLabel="学院"
              />
            </Field>
            <Field label="系别">
              <input
                className="input"
                value={form.department}
                onChange={(e) => update('department', e.target.value)}
                placeholder=""
              />
            </Field>
            <Field label="标签" hint="需空格分隔">
              <input
                className="input"
                value={form.tags}
                onChange={(e) => update('tags', e.target.value)}
                placeholder=""
              />
            </Field>
            <div className="span-2">
              <Field label="简介" hint="">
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
              <p>提交后需等待审核</p>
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
                validRows.length === 0 ||
                missingTitles > 0 ||
                !commitments.every(Boolean) ||
                (turnstileRequired && !token)
              }
            >
              {busy ? '提交中…' : `提交 ${validRows.length} 条`}
            </button>
          </div>
        </Card>
      </form>

      {batchOpen ? (
        <Modal title="批量上传" onClose={() => setBatchOpen(false)} wide>
          <p className="small muted">
            一行一个链接。确定后，每个链接会生成一个链接框；标题在生成后逐个填写。
          </p>
          <div className="mt-2">
            <Field label="链接列表" hint="一行一个，最多 100 个">
              <textarea
                className="input link-textarea"
                rows={8}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                spellCheck={false}
                autoFocus
                placeholder={'https://github.com/you/xmu-materials/releases/download/…/笔记.pdf\nhttps://github.com/you/xmu-materials/releases/download/…/试卷.pdf'}
              />
            </Field>
          </div>

          {batchParsed.errors.length > 0 ? (
            <div className="notice notice-danger mt-2">
              <strong>链接格式有误</strong>
              <ul className="link-error-list">
                {batchParsed.errors.slice(0, 6).map((e) => (
                  <li key={e.line}>
                    第 {e.line} 行：{e.message}
                  </li>
                ))}
                {batchParsed.errors.length > 6 ? <li>还有 {batchParsed.errors.length - 6} 行没显示…</li> : null}
              </ul>
            </div>
          ) : null}

          {batchParsed.overflow ? (
            <div className="notice notice-warn mt-2">
              <strong>一次最多 {MAX_LINKS_PER_BATCH} 个链接</strong>
            </div>
          ) : null}

          {batchTooMany ? (
            <div className="notice notice-warn mt-2">
              <strong>链接框会超过上限</strong>
              <p className="tiny">
                当前已有 {existingForBatch} 个链接框，这里最多还能生成 {batchAvailable} 个。
              </p>
            </div>
          ) : null}

          <p className="tiny muted mt-1">将生成 {batchParsed.links.length} 个链接框。</p>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setBatchOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={confirmBatch}
              disabled={
                batchParsed.links.length === 0 ||
                batchParsed.errors.length > 0 ||
                batchParsed.overflow ||
                batchTooMany
              }
            >
              确定，生成 {batchParsed.links.length} 个链接框
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
