import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { useCopy, useDebounced, useDocumentTitle } from '../lib/hooks';
import { hashFile } from '../lib/hash';
import {
  ALLOWED_EXTENSIONS,
  MAX_ASSET_BYTES,
  normalizeExtension,
  type PrefillLinks,
} from '../../../shared/naming';
import {
  MATERIAL_TYPES,
  SOURCE_TYPES,
  sourceTypeMeta,
  type MaterialType,
  type SourceType,
} from '../../../shared/types';
import { Card, ErrorBox, Field, Spinner, formatBytes } from '../ui';
import { Turnstile } from '../Turnstile';

interface NamingResponse {
  naming: { repoName: string; tag: string; assetName: string; courseCode: string; term: string; extension: string; notes: string[] };
  links: PrefillLinks;
  github_login: string | null;
  need_github_login: boolean;
  teacher_authorized: boolean;
  suggested_asset_name: string;
}

interface VerifyPayload {
  result: {
    ok: boolean;
    code?: string;
    message?: string;
    warnings: { code: string; message: string }[];
    mocked?: boolean;
    asset?: { id: number | null; name: string; size: number; digest: string | null };
    release?: { tag: string; html_url: string; asset_count: number };
    repo?: { full_name: string; default_branch: string | null; fork: boolean; private: boolean };
  };
  duplicate: { id: string; title: string; status: string; created_at: number } | null;
}

interface Created {
  id: string;
  status: string;
  warnings: { code: string; message: string }[];
}

const COMMITMENTS = [
  '本人对该资料拥有著作权，或已取得权利人的明确授权；',
  '该资料不含任何正在售卖的内容、他人隐私或违法信息；',
  '该资料未从他人网站、店铺或小程序爬取、转存；',
  '因本人提交引发的任何权利纠纷，由本人承担全部责任，并赔偿本站因此遭受的损失。',
];

interface MetaState {
  course_code: string;
  course_name: string;
  year: string;
  season: 'f' | 's' | 'u';
  material_type: MaterialType;
  title: string;
  description: string;
  tags: string;
  source_type: SourceType;
  evidence_url: string;
  teacher: string;
  book: string;
  edition: string;
  chapter: string;
  exam_session: string;
  official_public: boolean;
}

const currentYear = new Date().getFullYear();

export default function Submit() {
  useDocumentTitle('分享笔记');
  const { user, config } = useAuth();
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<{
    file: File;
    ext: string;
    sha256: string | null;
    hashing: boolean;
    progress: number;
    error: string | null;
  } | null>(null);
  const [meta, setMeta] = useState<MetaState>({
    course_code: '',
    course_name: '',
    year: String(currentYear),
    season: 'f',
    material_type: 'lecture_notes',
    title: '',
    description: '',
    tags: '',
    source_type: 'self_authored',
    evidence_url: '',
    teacher: '',
    book: '',
    edition: '',
    chapter: '',
    exam_session: '',
    official_public: false,
  });
  const [commitments, setCommitments] = useState([false, false, false, false]);
  const [github, setGithub] = useState(user?.github_login ?? '');
  const [naming, setNaming] = useState<NamingResponse | null>(null);
  const [namingError, setNamingError] = useState<unknown>(null);
  const [releaseUrl, setReleaseUrl] = useState('');
  const [parsed, setParsed] = useState<{ owner: string; repo: string; tag: string } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verify, setVerify] = useState<VerifyPayload | null>(null);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const term = `${meta.year}${meta.season}`;
  const typeMeta = MATERIAL_TYPES.find((t) => t.value === meta.material_type);
  const sourceMeta = sourceTypeMeta(meta.source_type);

  const namingKey = useDebounced(
    JSON.stringify([meta.course_code, term, meta.material_type, meta.title, file?.ext, meta.teacher]),
    500,
  );

  useEffect(() => {
    if (step < 2) return;
    if (!meta.course_code.trim() || !meta.title.trim()) {
      setNaming(null);
      return;
    }
    let alive = true;
    setNamingError(null);
    api
      .post<NamingResponse>('/api/submissions/naming', {
        course_code: meta.course_code,
        term,
        material_type: meta.material_type,
        title: meta.title,
        extension: file?.ext ?? 'pdf',
        teacher: meta.teacher || undefined,
      })
      .then((res) => {
        if (alive) setNaming(res);
      })
      .catch((err) => {
        if (alive) setNamingError(err);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namingKey, step]);

  async function handleFile(f: File) {
    const ext = normalizeExtension(f.name);
    if (!ext || !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
      setFile({ file: f, ext: ext || '', sha256: null, hashing: false, progress: 0, error: `不支持的文件类型 .${ext || '?'}` });
      return;
    }
    if (f.size > MAX_ASSET_BYTES) {
      setFile({ file: f, ext, sha256: null, hashing: false, progress: 0, error: '文件超过 2GiB，GitHub Release 放不下' });
      return;
    }
    setFile({ file: f, ext, sha256: null, hashing: true, progress: 0, error: null });
    try {
      const hex = await hashFile(f, (ratio) => {
        setFile((prev) => (prev ? { ...prev, progress: ratio } : prev));
      });
      setFile({ file: f, ext, sha256: hex, hashing: false, progress: 1, error: null });
    } catch (err) {
      setFile({ file: f, ext, sha256: null, hashing: false, progress: 0, error: `计算哈希失败：${(err as Error).message}` });
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) void handleFile(f);
  }

  function update<K extends keyof MetaState>(key: K, value: MetaState[K]) {
    setMeta((m) => ({ ...m, [key]: value }));
  }

  const step2Blockers = useMemo(() => {
    const out: string[] = [];
    if (!meta.course_code.trim()) out.push('课程代码');
    if (!meta.title.trim()) out.push('标题');
    if (meta.material_type === 'textbook_notes' && !meta.book.trim()) out.push('教材书名');
    if (meta.material_type === 'exam_notes' && !meta.exam_session.trim()) out.push('考试场次');
    if (meta.material_type === 'exam_notes' && !meta.official_public) out.push('确认是学校已公开的真题');
    if (meta.material_type === 'teacher_slides' && !meta.teacher.trim()) out.push('授课教师');
    if (meta.material_type === 'teacher_slides' && naming && !naming.teacher_authorized) out.push('该课程尚未获教师授权');
    if (sourceMeta?.needsEvidence && !meta.evidence_url.trim()) out.push('授权凭证链接');
    if (!commitments.every(Boolean)) out.push('四条承诺全部勾选');
    return out;
  }, [meta, commitments, naming, sourceMeta]);

  async function saveGithub() {
    try {
      await api.patch('/api/me', { github_login: github });
    } catch (err) {
      setSubmitError(err);
    }
  }

  async function doParse(): Promise<{ owner: string; repo: string; tag: string } | null> {
    setParseError(null);
    try {
      const res = await api.post<{ owner: string; repo: string; tag: string }>('/api/submissions/parse-url', {
        url: releaseUrl,
      });
      setParsed(res);
      return res;
    } catch (err) {
      setParsed(null);
      setParseError(err instanceof Error ? err.message : '链接解析失败');
      return null;
    }
  }

  async function verifyAndSubmit() {
    if (!file || !file.sha256 || !naming) return;
    setSubmitError(null);
    setVerifyBusy(true);
    setVerify(null);
    const target = parsed ?? (await doParse());
    if (!target) {
      setVerifyBusy(false);
      return;
    }
    const assetName = naming.naming.assetName;
    try {
      const v = await api.post<VerifyPayload>('/api/submissions/verify', {
        repo_owner: target.owner,
        repo_name: target.repo,
        tag: target.tag,
        asset_name: assetName,
        asset_size: file.file.size,
        sha256: file.sha256,
        material_type: meta.material_type,
        course_code: meta.course_code,
        teacher: meta.teacher || undefined,
      });
      setVerify(v);
      if (!v.result.ok) {
        setVerifyBusy(false);
        return;
      }
      if (v.duplicate) {
        setVerifyBusy(false);
        return;
      }
      const res = await api.post<Created>('/api/submissions', {
        title: meta.title,
        description: meta.description || undefined,
        course_code: meta.course_code,
        course_name: meta.course_name || undefined,
        teacher: meta.teacher || undefined,
        term,
        material_type: meta.material_type,
        tags: meta.tags
          .split(/[,，\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        source_type: meta.source_type,
        evidence_url: meta.evidence_url || undefined,
        quoted_sources: quotedSources(),
        commitments,
        github_login: github || undefined,
        turnstileToken,
        file: {
          repo_owner: target.owner,
          repo_name: target.repo,
          tag: target.tag,
          asset_name: v.result.asset?.name ?? assetName,
          asset_size: file.file.size,
          sha256: file.sha256,
        },
      });
      setCreated(res);
      setStep(5);
    } catch (err) {
      setSubmitError(err);
    } finally {
      setVerifyBusy(false);
    }
  }

  function quotedSources(): Record<string, unknown> | undefined {
    if (meta.material_type === 'textbook_notes') {
      return { book: meta.book, edition: meta.edition, chapter: meta.chapter };
    }
    if (meta.material_type === 'exam_notes') {
      return { exam_session: meta.exam_session, official_public: meta.official_public };
    }
    return undefined;
  }

  if (!user) return null;

  if (user.probation && user.role === 'student' && !user.is_owner) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>分享笔记</h1>
            <p className="sub">提交资料前需要先完成入门答题。</p>
          </div>
        </div>
        <Card style={{ maxWidth: 620, margin: '14px auto' }}>
          <div className="center" style={{ padding: '8px 0' }}>
            <div style={{ fontSize: 36 }}>🔒</div>
            <h2 style={{ fontSize: 21, marginTop: 8 }}>你目前是临时身份</h2>
            <p className="muted small mt-1">
              新账号需要先答对一套关于「本站收什么、不收什么」的题目才能转正。
              现在你也可以正常浏览和搜索，只是还不能提交。
            </p>
          </div>
          <div className="row mt-3" style={{ justifyContent: 'center' }}>
            <Link className="btn btn-primary" to="/quiz">
              去答题转正
            </Link>
            <Link className="btn btn-ghost" to="/guide">
              先看提交须知
            </Link>
          </div>
        </Card>
      </>
    );
  }

  if (step === 5 && created) {
    return (
      <div style={{ maxWidth: 640, margin: '20px auto' }}>
        <Card>
          <div style={{ textAlign: 'center', padding: '14px 0' }}>
            <div style={{ fontSize: 40 }}>🕯️</div>
            <h1 style={{ fontSize: 24, marginTop: 10 }}>已提交审核</h1>
            <p className="muted mt-1">
              通常 48 小时内由两位审核员独立看完。通过后会出现在站内搜索里。
            </p>
          </div>
          {created.warnings.length > 0 ? (
            <div className="notice notice-warn mt-2">
              {created.warnings.map((w) => (
                <p key={w.code}>{w.message}</p>
              ))}
            </div>
          ) : null}
          <div className="row mt-3" style={{ justifyContent: 'center' }}>
            <Link className="btn btn-primary" to="/me">
              查看我的提交
            </Link>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setStep(1);
                setFile(null);
                setCreated(null);
                setVerify(null);
                setReleaseUrl('');
                setParsed(null);
                setCommitments([false, false, false, false]);
                setMeta((m) => ({ ...m, title: '', description: '', tags: '' }));
              }}
            >
              再提交一份
            </button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>分享笔记</h1>
          <p className="sub">四步走完。文件不会上传到传灯，只会托管在你自己的 GitHub 仓库里。</p>
        </div>
      </div>

      <div className="stepper">
        {['选文件', '填信息', '去 GitHub', '回来校验'].map((label, i) => (
          <div key={label} className={`step ${step === i + 1 ? 'active' : step > i + 1 ? 'done' : ''}`}>
            <b>{i + 1}</b>
            {label}
          </div>
        ))}
      </div>

      <div className="notice notice-info" style={{ marginBottom: 18 }}>
        <strong>开始之前：</strong>
        本站只收<strong>笔记</strong>，不收原始资料。请勿上传整本教材、完整试卷、在用考题，或任何正在售卖 / 从他人处爬取的内容。
      </div>

      {step === 1 ? (
        <Card>
          <h2 style={{ fontSize: 19, marginBottom: 6 }}>第 1 步 · 选择文件</h2>
          <p className="muted small" style={{ marginBottom: 16 }}>
            文件一个字节都不会离开你的浏览器。这里只读取大小和计算 SHA-256，用来和 GitHub 上的文件比对。
          </p>

          {!file ? (
            <div
              className={`dropzone ${dragOver ? 'over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => fileInput.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fileInput.current?.click();
              }}
            >
              <h3>把文件拖到这里</h3>
              <p>或点击选择。支持 {ALLOWED_EXTENSIONS.join(' / ')}，单文件不超过 2GiB。</p>
              <input ref={fileInput} type="file" hidden onChange={onPick} />
            </div>
          ) : (
            <div className="file-card">
              <div className="file-icon">{file.ext || '?'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontWeight: 600, wordBreak: 'break-all' }}>{file.file.name}</p>
                <p className="small muted">
                  {formatBytes(file.file.size)}
                  {file.sha256 ? ' · 哈希已算出' : file.hashing ? ' · 正在计算 SHA-256…' : ''}
                </p>
                {file.hashing ? (
                  <div className="progress mt-1">
                    <span style={{ width: `${Math.round(file.progress * 100)}%` }} />
                  </div>
                ) : null}
                {file.sha256 ? (
                  <p className="hash mt-1">sha256: {file.sha256}</p>
                ) : null}
                {file.error ? <p className="field-msg">{file.error}</p> : null}
                <div className="row mt-2">
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => fileInput.current?.click()}>
                    换一个文件
                  </button>
                  <input ref={fileInput} type="file" hidden onChange={onPick} />
                  {file.sha256 ? <span className="badge badge-green">可以继续</span> : null}
                </div>
              </div>
            </div>
          )}

          <div className="row mt-3" style={{ justifyContent: 'flex-end' }}>
            <button
              className="btn btn-primary"
              disabled={!file || !file.sha256 || !!file.error}
              onClick={() => setStep(2)}
            >
              下一步：填写信息
            </button>
          </div>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card>
          <h2 style={{ fontSize: 19, marginBottom: 6 }}>第 2 步 · 填写资料信息</h2>
          <p className="muted small" style={{ marginBottom: 18 }}>
            所有字段右侧的「生成结果」会实时更新。课程代码先按你平时用的写法填，系统会统一成小写 ASCII。
          </p>

          <div className="form-grid">
            <Field label="课程代码" required hint="例如 MATH101 / 高数A / stat201">
              <input
                className="input"
                value={meta.course_code}
                onChange={(e) => update('course_code', e.target.value)}
                placeholder="课程代码"
              />
            </Field>
            <Field label="课程名称" hint="用于显示与搜索，可选">
              <input
                className="input"
                value={meta.course_name}
                onChange={(e) => update('course_name', e.target.value)}
                placeholder="如 高等数学 A"
              />
            </Field>
            <Field label="学期" required hint="秋 f / 春 s / 夏 u">
              <div className="row">
                <select className="input" style={{ width: 120 }} value={meta.year} onChange={(e) => update('year', e.target.value)}>
                  {Array.from({ length: 9 }, (_, i) => currentYear + 1 - i).map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  className="input"
                  style={{ width: 120 }}
                  value={meta.season}
                  onChange={(e) => update('season', e.target.value as MetaState['season'])}
                >
                  <option value="f">秋季 f</option>
                  <option value="s">春季 s</option>
                  <option value="u">夏季 u</option>
                </select>
                <span className="badge">{term}</span>
              </div>
            </Field>
            <Field label="标题" required hint="写清楚是哪门课、什么内容">
              <input
                className="input"
                value={meta.title}
                onChange={(e) => update('title', e.target.value)}
                placeholder="如 高数 A 期末复习提纲"
                maxLength={120}
              />
            </Field>

            <div className="span-2">
              <span className="field-label" style={{ marginBottom: 8 }}>
                资料类型
              </span>
              <div className="type-cards">
                {MATERIAL_TYPES.map((t) => {
                  const disabled = t.value === 'teacher_slides' && meta.teacher.trim() !== '' && naming?.teacher_authorized === false;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      disabled={disabled}
                      className={`type-card ${meta.material_type === t.value ? 'selected' : ''}`}
                      onClick={() => update('material_type', t.value)}
                    >
                      <b>{t.label}</b>
                      <span>{t.definition}</span>
                      {t.forbid ? <em>✗ {t.forbid}</em> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {meta.material_type === 'teacher_slides' ? (
              <>
                <Field label="授课教师" required hint="必须是已录入授权白名单的（课程 + 教师）组合">
                  <input
                    className="input"
                    value={meta.teacher}
                    onChange={(e) => update('teacher', e.target.value)}
                    placeholder="如 张三"
                  />
                </Field>
                <div className="span-1" style={{ alignSelf: 'end' }}>
                  {meta.teacher ? (
                    naming?.teacher_authorized ? (
                      <span className="badge badge-green">该课程已获这位教师授权</span>
                    ) : (
                      <span className="badge badge-red">尚未查到授权记录，暂不可提交</span>
                    )
                  ) : (
                    <span className="badge">填写教师后自动核对授权</span>
                  )}
                </div>
              </>
            ) : null}

            {meta.material_type === 'textbook_notes' ? (
              <>
                <Field label="教材书名" required>
                  <input className="input" value={meta.book} onChange={(e) => update('book', e.target.value)} placeholder="如 高等数学（第七版）" />
                </Field>
                <Field label="版次 / 章节" hint="用于审核时核对引用范围">
                  <div className="row">
                    <input className="input" value={meta.edition} onChange={(e) => update('edition', e.target.value)} placeholder="版次" />
                    <input className="input" value={meta.chapter} onChange={(e) => update('chapter', e.target.value)} placeholder="章节" />
                  </div>
                </Field>
              </>
            ) : null}

            {meta.material_type === 'exam_notes' ? (
              <>
                <Field label="考试场次" required hint="如 2024 秋期末 / 2023 春期中">
                  <input className="input" value={meta.exam_session} onChange={(e) => update('exam_session', e.target.value)} />
                </Field>
                <div style={{ alignSelf: 'end' }}>
                  <label className="check strong">
                    <input
                      type="checkbox"
                      checked={meta.official_public}
                      onChange={(e) => update('official_public', e.target.checked)}
                    />
                    <span>我确认这是<strong>学校已公开</strong>的真题（未公开的在用考题一律不收）</span>
                  </label>
                </div>
              </>
            ) : null}

            <Field label="简介" hint="可选，写清覆盖范围与适合谁看">
              <textarea
                className="input"
                value={meta.description}
                onChange={(e) => update('description', e.target.value)}
                maxLength={2000}
                placeholder="这份笔记覆盖了哪些章节？适合什么基础的人看？"
              />
            </Field>
            <Field label="标签" hint="逗号或空格分隔，最多 8 个">
              <input
                className="input"
                value={meta.tags}
                onChange={(e) => update('tags', e.target.value)}
                placeholder="期末 复习 公式"
              />
            </Field>

            <Field label="来源类型" required hint="没有 unknown 选项：说不清来源的资料，本站无法收录">
              <select
                className="input"
                value={meta.source_type}
                onChange={(e) => update('source_type', e.target.value as SourceType)}
              >
                {SOURCE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label} — {s.hint}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="授权凭证链接"
              required={sourceMeta?.needsEvidence}
              hint="许可证链接 / 老师授权的群聊截图 / 邮件链接"
            >
              <input
                className="input"
                value={meta.evidence_url}
                onChange={(e) => update('evidence_url', e.target.value)}
                placeholder="https://…"
              />
            </Field>
          </div>

          <div className="mt-3">
            <p className="field-label" style={{ marginBottom: 8 }}>
              生成结果（规范化后）
            </p>
            {namingError ? <ErrorBox error={namingError} /> : null}
            {!naming && !namingError ? <p className="muted small">填完课程代码与标题后显示。</p> : null}
            {naming ? (
              <div className="naming-preview">
                <div>
                  <span className="k">仓库</span> {naming.naming.repoName}
                </div>
                <div>
                  <span className="k">tag </span> {naming.naming.tag}
                </div>
                <div>
                  <span className="k">文件名</span> {naming.naming.assetName}
                </div>
                {naming.naming.notes.length ? (
                  <div style={{ color: '#f0c48a' }}>{naming.naming.notes.join('；')}</div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="mt-3 stack">
            <p className="field-label">提交承诺（必须逐条勾选）</p>
            {COMMITMENTS.map((text, i) => (
              <label className="check" key={text}>
                <input
                  type="checkbox"
                  checked={commitments[i] ?? false}
                  onChange={(e) =>
                    setCommitments((c) => c.map((v, idx) => (idx === i ? e.target.checked : v)))
                  }
                />
                <span>{text}</span>
              </label>
            ))}
          </div>

          <div className="row mt-3" style={{ justifyContent: 'space-between' }}>
            <button className="btn btn-ghost" onClick={() => setStep(1)}>
              上一步
            </button>
            <div className="row">
              {step2Blockers.length > 0 ? (
                <span className="tiny muted">还差：{step2Blockers.join('、')}</span>
              ) : null}
              <button className="btn btn-primary" disabled={step2Blockers.length > 0 || !naming} onClick={() => setStep(3)}>
                下一步：去 GitHub 上传
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {step === 3 && naming ? (
        <Card>
          <h2 style={{ fontSize: 19, marginBottom: 6 }}>第 3 步 · 去 GitHub 上传</h2>
          <p className="muted small" style={{ marginBottom: 16 }}>
            文件由你的 GitHub 账号托管。传灯只给预填链接，不接触文件本身。
          </p>

          <div className="notice notice-warn">
            <strong>重要：先把本地文件改名成下面这个规范名，再拖进 GitHub。</strong>
            <br />
            GitHub 不支持预填资产名，会直接采用你本地文件名。用中文或空格会导致后续链接失效。
            <div className="code-row mt-1">
              <code>{naming.suggested_asset_name}</code>
              <button className="btn btn-ghost btn-sm" onClick={() => copy(naming.suggested_asset_name, 'name')}>
                {copied === 'name' ? '已复制' : '复制'}
              </button>
            </div>
          </div>

          <div className="stack mt-3">
            <Field label="你的 GitHub 用户名" required hint="release 预填链接需要它，只需填一次">
              <div className="row">
                <input
                  className="input"
                  style={{ maxWidth: 280 }}
                  value={github}
                  onChange={(e) => setGithub(e.target.value.replace(/^@/, ''))}
                  placeholder="如 octocat"
                />
                <button className="btn btn-ghost btn-sm" onClick={saveGithub} disabled={!github}>
                  保存
                </button>
              </div>
            </Field>
          </div>

          <div className="grid grid-2 mt-3">
            <div className="review-item">
              <h3 style={{ fontSize: 16, marginBottom: 6 }}>① 创建我的资料仓库</h3>
              <p className="small muted" style={{ marginBottom: 12 }}>
                每个账号一个仓库，名为 <code>{naming.naming.repoName}</code>。已经有的话跳过这步。
              </p>
              <a
                className="btn btn-ghost"
                href={naming.links.newRepoUrl ?? '#'}
                target="_blank"
                rel="noreferrer noopener"
              >
                创建仓库
              </a>
            </div>
            <div className="review-item">
              <h3 style={{ fontSize: 16, marginBottom: 6 }}>② 发布这份资料</h3>
              <p className="small muted" style={{ marginBottom: 12 }}>
                在仓库页点 Releases → Draft a new release，填 tag <code>{naming.naming.tag}</code> 并上传文件。
              </p>
              {naming.links.releaseUrl ? (
                <a className="btn btn-primary" href={naming.links.releaseUrl} target="_blank" rel="noreferrer noopener">
                  新建 Release
                </a>
              ) : (
                <p className="small muted">先填写并保存 GitHub 用户名，才会生成 Release 链接。</p>
              )}
            </div>
          </div>

          <div className="notice mt-3">
            <strong>在 GitHub 页面上：</strong>
            ① 填 tag 与标题 → ② 把改名后的文件拖进「Attach binaries」区域 → ③ 点 <strong>Publish release</strong>（不是保存草稿）。
          </div>

          <div className="row mt-3" style={{ justifyContent: 'space-between' }}>
            <button className="btn btn-ghost" onClick={() => setStep(2)}>
              上一步
            </button>
            <button className="btn btn-primary" disabled={!github} onClick={() => setStep(4)}>
              我传好了，去校验
            </button>
          </div>
        </Card>
      ) : null}

      {step === 4 && naming ? (
        <Card>
          <h2 style={{ fontSize: 19, marginBottom: 6 }}>第 4 步 · 回来校验</h2>
          <p className="muted small" style={{ marginBottom: 16 }}>
            粘贴 GitHub Release 链接，传灯会逐项比对：存在性、资产、大小、内容哈希、是否重复、命名是否合规。
          </p>

          <Field label="Release 链接" required hint="形如 https://github.com/你的用户名/xmu-materials/releases/tag/math101-2024f-notes-v1">
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                value={releaseUrl}
                onChange={(e) => {
                  setReleaseUrl(e.target.value);
                  setParsed(null);
                  setParseError(null);
                }}
                placeholder="https://github.com/…/releases/tag/…"
              />
              <button className="btn btn-ghost" onClick={() => void doParse()}>
                解析
              </button>
            </div>
          </Field>

          {parseError ? <p className="field-msg mt-1">{parseError}</p> : null}
          {parsed ? (
            <p className="small muted mt-1">
              解析结果：<code>{parsed.owner}/{parsed.repo}</code> · tag <code>{parsed.tag}</code>
            </p>
          ) : null}

          {verify ? (
            <div className="mt-2">
              <ul className="check-list">
                <li>
                  <span className={verify.result.ok ? 'ok' : 'bad'}>{verify.result.ok ? '✓' : '✗'}</span>
                  <span>
                    校验{verify.result.ok ? '通过' : '未通过'}
                    {verify.result.code ? `（${verify.result.code}）` : ''}
                    {verify.result.message ? `：${verify.result.message}` : ''}
                  </span>
                </li>
                {verify.result.warnings.map((w) => (
                  <li key={w.code}>
                    <span className="warn">!</span>
                    <span>{w.message}</span>
                  </li>
                ))}
              </ul>
              {verify.duplicate ? (
                <div className="notice notice-warn mt-1">
                  这份文件已经被收录过了：
                  <Link to={`/m/${verify.duplicate.id}`}> {verify.duplicate.title}</Link>
                </div>
              ) : null}
            </div>
          ) : null}

          {submitError ? (
            <div className="mt-2">
              <ErrorBox error={submitError} />
              {submitError instanceof ApiError && submitError.detail?.existing_id ? (
                <p className="small mt-1">
                  <Link to={`/m/${String(submitError.detail.existing_id)}`}>查看已有条目</Link>
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="row mt-3" style={{ justifyContent: 'space-between' }}>
            <button className="btn btn-ghost" onClick={() => setStep(3)} disabled={verifyBusy}>
              上一步
            </button>
            <div className="row">
              {verifyBusy ? <Spinner label="正在校验并提交" /> : null}
              <button
                className="btn btn-primary"
                onClick={() => void verifyAndSubmit()}
                disabled={
                  verifyBusy ||
                  !releaseUrl.trim() ||
                  (!config?.dev_mode && !turnstileToken)
                }
              >
                校验并提交
              </button>
            </div>
          </div>

          <div className="mt-2">
            <Turnstile
              siteKey={config?.turnstile_site_key ?? null}
              devMode={config?.dev_mode ?? false}
              onToken={setTurnstileToken}
            />
          </div>
        </Card>
      ) : null}
    </>
  );
}
