import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDocumentTitle, useAsync } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import CollegeMultiPicker from '../CollegeMultiPicker';
import { detectLinkForm } from '../../../shared/link-form';
import { MAX_COLLEGES, normalizeCollegeList } from '../../../shared/colleges';
import { MAX_LINKS_PER_BATCH, parseLinkInput } from '../lib/link-input';
import { decodePrefillPayload, takePendingPrefill } from '../lib/uploader-prefill';
import { Turnstile } from '../Turnstile';
import { Card, ErrorBox, Field, Modal, Spinner } from '../ui';
import { MATERIAL_TYPES, type MaterialType } from '../../../shared/types';
import {
  materialTypeLabel,
  sanitizeAssistDraft,
  type AssistDraft,
  type AssistFieldKey,
} from '../../../shared/ai-metadata';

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
  material_type: MaterialType;
  course_name: string;
  /** 可能学院：可只选一个，也可选多个或把 AI 候选全选。 */
  colleges: string[];
  department: string;
  description: string;
  tags: string;
  preview_url: string | null;
  /** 仅在用户尚未逐项改动时保留：哪些字段来自上传助手的 AI 草稿/待确认。 */
  assist?: AssistDraft;
}

/** 旧版草稿的共享资料信息，用于把上一版草稿迁移到逐链接字段。 */
interface LegacyUploadForm {
  course_name: string;
  material_type: MaterialType;
  college: string;
  department: string;
  description: string;
  tags: string;
}

interface UploadDraft {
  rows: Array<{
    url: string;
    title: string;
    material_type?: MaterialType;
    course_name?: string;
    /** 新草稿：可能学院数组。 */
    colleges?: string[];
    /** 旧草稿的单个学院，读取时迁移。 */
    college?: string;
    department?: string;
    description?: string;
    tags?: string;
    preview_url?: string | null;
    assist?: AssistDraft;
  }>;
  form?: LegacyUploadForm;
  preview?: string | null;
  saved_at: number;
}

const DRAFT_PREFIX = 'cd.upload.draft.v1:';
const DRAFT_TTL_MS = 7 * 24 * 3600 * 1000;

const EMPTY_META = {
  material_type: 'lecture_notes' as MaterialType,
  course_name: '',
  colleges: [] as string[],
  department: '',
  description: '',
  tags: '',
  preview_url: null as string | null,
};

function rowId(): string {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function newLinkRow(): LinkRow {
  return {
    id: rowId(),
    url: '',
    title: '',
    ...EMPTY_META,
  };
}

/** 带 AI 草稿的行只预选受控类型；不确定时仍保留待确认状态，提交前必须由用户处理。 */
function initialTypeFromAssist(assist: AssistDraft): MaterialType {
  const field = assist.fields.material_type;
  const candidate = field?.status === 'suggested'
    ? field.value
    : field?.candidates?.[0];
  return MATERIAL_TYPES.some((t) => t.value === candidate) ? (candidate as MaterialType) : 'lecture_notes';
}

function withoutAssistFields(assist: AssistDraft | undefined, keys: AssistFieldKey[]): AssistDraft | undefined {
  if (!assist) return undefined;
  const fields = { ...assist.fields };
  let changed = false;
  for (const key of keys) {
    if (key in fields) {
      delete fields[key];
      changed = true;
    }
  }
  if (!changed) return assist;
  if (Object.keys(fields).length === 0) return undefined;
  return { ...assist, fields, unresolved: assist.unresolved.filter((k) => k in fields) };
}

function draftKey(userId: string): string {
  return `${DRAFT_PREFIX}${userId}`;
}

function draftStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** 读取本机草稿；过期或损坏一律当作没有。兼容旧版「整批共用资料信息」草稿。 */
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
    const legacy = (d.form ?? {}) as Partial<LegacyUploadForm>;
    const legacyPreview = typeof d.preview === 'string' && d.preview ? d.preview.slice(0, 500) : null;
    const legacyType = MATERIAL_TYPES.some((t) => t.value === legacy.material_type)
      ? (legacy.material_type as MaterialType)
      : 'lecture_notes';
    const rows = d.rows
      .slice(0, MAX_LINKS_PER_BATCH)
      .map((rawRow) => {
        const r = (rawRow ?? {}) as Partial<UploadDraft['rows'][number]>;
        const type = MATERIAL_TYPES.some((t) => t.value === r.material_type)
          ? (r.material_type as MaterialType)
          : legacyType;
        const row: Omit<LinkRow, 'id'> = {
          url: draftStr(r.url, 2000),
          title: draftStr(r.title, 120),
          material_type: type,
          course_name: draftStr(r.course_name ?? legacy.course_name, 120),
          colleges: normalizeCollegeList(r.colleges ?? r.college ?? legacy.college),
          department: draftStr(r.department ?? legacy.department, 60),
          description: draftStr(r.description ?? legacy.description, 2000),
          tags: draftStr(r.tags ?? legacy.tags, 200),
          preview_url:
            typeof r.preview_url === 'string' && r.preview_url
              ? r.preview_url.slice(0, 500)
              : legacyPreview,
        };
        const assist = sanitizeAssistDraft(r.assist);
        if (assist) row.assist = assist;
        return row;
      })
      .filter((r) => Object.values(r).some((v) => Boolean(v && v !== 'lecture_notes')));
    return { rows, saved_at: d.saved_at };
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

function RowPreview({ value, onChange }: { value: string | null; onChange: (url: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file, 600 * 1024);
      const res = await api.post<{ url: string }>('/api/previews', { dataUrl });
      onChange(res.url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field label="预览图" hint="可选，PNG/JPG/WebP ≤600KB">
      <div className="preview-inline">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={pick}
          aria-label="预览图"
        />
        {busy ? <Spinner label="上传中" /> : null}
        {value ? (
          <>
            <img src={value} alt="预览" style={{ height: 56, borderRadius: 8 }} />
            <button type="button" className="link-btn small" onClick={() => onChange(null)}>
              移除
            </button>
          </>
        ) : null}
      </div>
      {error ? <p className="field-msg">{error}</p> : null}
    </Field>
  );
}

export default function Upload() {
  useDocumentTitle('上传');
  const { user, config } = useAuth();
  const defaultUploaderUrl = '/downloads/chuandeng-uploader.zip?v=20261220-eye-care-settings';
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
      ? draft.rows.map((r) => ({ id: rowId(), ...EMPTY_META, ...r, colleges: normalizeCollegeList(r.colleges, r.college) }))
      : [newLinkRow()],
  );
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [restored, setRestored] = useState(() => Boolean(draft));
  const [prefillNotice, setPrefillNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [commitments, setCommitments] = useState(() => COMMITMENTS.map(() => false));
  const [token, setToken] = useState<string | null>(null);
  const [tsKey, setTsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Created | null>(null);
  const [bulkCollege, setBulkCollege] = useState<string[]>([]);
  const [bulkType, setBulkType] = useState<MaterialType | ''>('');
  const [bulkDepartment, setBulkDepartment] = useState('');
  const [bulkDescription, setBulkDescription] = useState('');
  const [bulkMsg, setBulkMsg] = useState('');
  const [aiConfirmed, setAiConfirmed] = useState(false);

  // 本地草稿：刷新/误关页面后还能接着填；提交成功后清空
  useEffect(() => {
    if (!user?.id) return;
    const hasContent = rows.some((r) =>
      Boolean(
        r.url.trim() ||
          r.title.trim() ||
          r.course_name ||
          r.colleges.length > 0 ||
          r.department ||
          r.description ||
          r.tags ||
          r.preview_url ||
          r.material_type !== 'lecture_notes',
      ),
    );
    const timer = window.setTimeout(() => {
      if (!hasContent) {
        removeDraft(user.id);
        return;
      }
      writeDraft(user.id, {
        rows: rows.map(({ url, title, material_type, course_name, colleges, department, description, tags, preview_url, assist }) => ({
          url,
          title,
          material_type,
          course_name,
          colleges,
          department,
          description,
          tags,
          preview_url,
          ...(assist ? { assist } : {}),
        })),
        saved_at: Date.now(),
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [rows, user?.id]);

  // 上传助手预填：v1 填链接和标题；v2 可带 AI 字段草稿，但始终只是待确认的草稿。
  useEffect(() => {
    if (!user?.id) return;
    const raw = takePendingPrefill();
    if (!raw) return;
    void decodePrefillPayload(raw, MAX_LINKS_PER_BATCH)
      .then(({ rows: prefillRows, dropped }) => {
        if (prefillRows.length === 0) {
          setPrefillNotice({
            text: '上传助手的预填数据无法识别，请再点一次软件里的按钮。',
            ok: false,
          });
          return;
        }
        setRows(prefillRows.map((r) => ({
          ...newLinkRow(),
          url: r.url,
          title: r.assist?.fields.title?.status === 'suggested' && r.assist.fields.title.value
            ? r.assist.fields.title.value
            : r.title,
          ...(r.preview_url ? { preview_url: r.preview_url } : {}),
          ...(r.assist
            ? {
                material_type: initialTypeFromAssist(r.assist),
                course_name: r.assist.fields.course_name?.status === 'suggested'
                  ? r.assist.fields.course_name.value ?? ''
                  : '',
                colleges: r.assist.fields.college?.status === 'suggested' && r.assist.fields.college.value
                  ? [r.assist.fields.college.value]
                  : [],
                description: r.assist.fields.description?.status === 'draft'
                  ? r.assist.fields.description.value ?? ''
                  : '',
                tags: r.assist.tags?.join(' ') ?? '',
                assist: r.assist,
              }
            : {}),
        })));
        setRestored(false);
        setAiConfirmed(false);
        const aiCount = prefillRows.filter((r) => r.assist).length;
        const previewCount = prefillRows.filter((r) => r.preview_url).length;
        const extraParts: string[] = [];
        if (aiCount > 0) extraParts.push(`${aiCount} 条带 AI 草稿`);
        if (previewCount > 0) extraParts.push(`${previewCount} 条带第一页预览图`);
        const extra =
          dropped > 0
            ? `；另有 ${dropped} 条格式不对或超出每批 ${MAX_LINKS_PER_BATCH} 条上限，没有填入`
            : '';
        setPrefillNotice({
          text: extraParts.length > 0
            ? `已从上传助手填入 ${prefillRows.length} 条链接和标题${extra}；其中 ${extraParts.join('、')}。${aiCount > 0 ? '请核对下方 AI 标记，确认不确定项后再提交。' : '预览图可预览确认，也可替换或移除。'}`
            : `已从上传助手填入 ${prefillRows.length} 条链接和标题${extra}。类型、课程等资料信息仍需自己填写。`,
          ok: true,
        });
      })
      .catch(() => {
        setPrefillNotice({
          text: '上传助手的预填数据解析失败，请再点一次软件里的按钮。',
          ok: false,
        });
      });
  }, [user?.id]);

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
  const aiRows = validRows.filter((x) => x.row.assist && Object.keys(x.row.assist.fields).length > 0);
  const aiNeedsConfirmation = aiRows.length > 0 && !aiConfirmed;
  const aiRequiredUnresolved = validRows.some((x) => {
    const typeDraft = x.row.assist?.fields.material_type;
    return Boolean(typeDraft && typeDraft.status !== 'suggested');
  });
  const aiBlocksSubmit = aiNeedsConfirmation || aiRequiredUnresolved;

  function updateRow(id: string, patch: Partial<Omit<LinkRow, 'id'>>) {
    setRows((prev) => prev.map((row) => {
      if (row.id !== id) return row;
      const next = { ...row, ...patch };
      if (!row.assist) return next;
      // 用户手动改了某个 AI 字段后，该字段即归用户填写，不再保留“AI 建议”标记。
      const fields = { ...row.assist.fields };
      let assistTags = row.assist.tags;
      let touched = false;
      let tagsTouched = false;
      for (const key of Object.keys(patch) as Array<AssistFieldKey | 'tags'>) {
        if (key === 'tags') {
          if (assistTags) {
            assistTags = undefined;
            tagsTouched = true;
          }
          continue;
        }
        if (key in fields) {
          delete fields[key];
          touched = true;
        }
      }
      if (!touched && !tagsTouched) return next;
      if (Object.keys(fields).length === 0 && !assistTags) {
        const { assist: _removed, ...plain } = next;
        return plain;
      }
      const nextAssist: AssistDraft = { ...row.assist, fields, unresolved: row.assist.unresolved.filter((k) => k in fields) };
      if (assistTags) nextAssist.tags = assistTags;
      else delete nextAssist.tags;
      return { ...next, assist: nextAssist };
    }));
  }

  /** 用户点击 AI 候选或明确“不用该项”：该字段变成人工填写/明确留空。 */
  function decideAiField(id: string, key: AssistFieldKey, value: string) {
    updateRow(id, { [key]: value } as Partial<Omit<LinkRow, 'id'>>);
  }

  /** 采纳/取消一个 AI 学院候选：可连续点选多个或全选；仍是 AI 草稿，提交前需总确认。 */
  function toggleAiCollegeCandidate(id: string, college: string) {
    setRows((prev) => prev.map((row) => {
      if (row.id !== id) return row;
      const next = row.colleges.includes(college)
        ? row.colleges.filter((v) => v !== college)
        : normalizeCollegeList([...row.colleges, college]);
      return { ...row, colleges: next };
    }));
  }

  function selectAllAiCollegeCandidates(id: string) {
    setRows((prev) => prev.map((row) => {
      if (row.id !== id) return row;
      return { ...row, colleges: normalizeCollegeList([...row.colleges, ...(row.assist?.fields.college?.candidates ?? [])]) };
    }));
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

  function applyBulkCollege() {
    const value = normalizeCollegeList(bulkCollege);
    if (value.length === 0) return;
    setRows((prev) => prev.map((row) => ({ ...row, colleges: [...value], assist: withoutAssistFields(row.assist, ['college']) })));
    setBulkMsg(`已为 ${rows.length} 条链接填写可能学院：${value.join('、')}`);
  }

  function applyBulkType() {
    const value = bulkType;
    if (!value) return;
    const label = MATERIAL_TYPES.find((t) => t.value === value)?.label ?? value;
    setRows((prev) => prev.map((row) => ({ ...row, material_type: value, assist: withoutAssistFields(row.assist, ['material_type']) })));
    setBulkMsg(`已为 ${rows.length} 条链接填写类型：${label}`);
  }

  function applyBulkDepartment() {
    const value = bulkDepartment.trim();
    if (!value) return;
    setRows((prev) => prev.map((row) => ({ ...row, department: value })));
    setBulkMsg(`已为 ${rows.length} 条链接填写系别：${value}`);
  }

  function applyBulkDescription() {
    const value = bulkDescription.trim();
    if (!value) return;
    setRows((prev) => prev.map((row) => ({ ...row, description: value, assist: withoutAssistFields(row.assist, ['description']) })));
    setBulkMsg(`已为 ${rows.length} 条链接填写简介`);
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (validRows.length === 0 || linkInputError || missingTitles > 0 || aiBlocksSubmit) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const first = validRows[0]!.row;
      const res = await api.post<Created>('/api/submissions/links', {
        // 顶层字段保留为首条的兜底，兼容旧版接口；每条链接自己的字段优先
        title: first.title.trim(),
        course_name: first.course_name || undefined,
        material_type: first.material_type,
        // 新字段 colleges 是完整可能学院；旧字段 college 仅作首个学院的后向兼容。
        colleges: first.colleges,
        college: first.colleges[0] || undefined,
        department: first.department || undefined,
        description: first.description || undefined,
        tags: first.tags.split(/[,，\s]+/).filter(Boolean),
        preview_url: first.preview_url || undefined,
        links: validRows.map((x) => {
          const r = x.row;
          return {
            url: x.url,
            title: r.title.trim(),
            material_type: r.material_type,
            course_name: r.course_name || undefined,
            colleges: r.colleges,
            college: r.colleges[0] || undefined,
            department: r.department || undefined,
            description: r.description || undefined,
            tags: r.tags.split(/[,，\s]+/).filter(Boolean),
            preview_url: r.preview_url || undefined,
          };
        }),
        commitments,
        turnstileToken: token,
      });
      setResult(res);
      setRows([newLinkRow()]);
      setRestored(false);
      setAiConfirmed(false);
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
    setRestored(false);
    setAiConfirmed(false);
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
          <p className="sub">一链接一方框，每个链接单独填标题、类型等；批量上传时请逐条填写。</p>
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

      {prefillNotice ? (
        <div
          className={`notice ${prefillNotice.ok ? 'notice-success' : 'notice-warn'}`}
          style={{ marginBottom: 14 }}
        >
          {prefillNotice.text}
        </div>
      ) : null}

      {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}

      <form onSubmit={submit}>
        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">1</span>
            <div>
              <h2>粘贴链接与资料信息</h2>
              <p>每个链接单独填标题、类型、课程、学院、系别、标签、简介和预览图。</p>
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
              const rowType = MATERIAL_TYPES.find((t) => t.value === row.material_type);
              const assist = row.assist;
              const aiTitle = assist?.fields.title;
              const aiType = assist?.fields.material_type;
              const aiCourse = assist?.fields.course_name;
              const aiCollege = assist?.fields.college;
              const aiDescription = assist?.fields.description;
              const aiTypeUncertain = aiType && aiType.status !== 'suggested' ? aiType : null;
              const aiCourseUncertain = aiCourse && aiCourse.status !== 'suggested' ? aiCourse : null;
              const aiCollegeUncertain = aiCollege && aiCollege.status !== 'suggested' ? aiCollege : null;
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
                  {assist ? (
                    <div className="notice notice-warn mt-1" role="status" aria-label={`第 ${index + 1} 行 AI 草稿`}>
                      <p className="tiny">
                        <strong>AI 草稿，尚未由你确认：</strong>带出的是建议，不会自动提交。请核对下面标注的 AI 字段；不确定的字段尚未作为确定答案填入，可以点候选、自己修改或明确留空。
                      </p>
                      {aiTypeUncertain ? (
                        <div className="tiny" style={{ marginTop: 4 }}>
                          <span>AI 不确定资料类型，请选择：</span>{' '}
                          {(aiTypeUncertain.candidates ?? []).map((v) => (
                            <button key={v} type="button" className="btn btn-ghost btn-sm" onClick={() => decideAiField(row.id, 'material_type', v)}>
                              {materialTypeLabel(v)}
                            </button>
                          ))}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => decideAiField(row.id, 'material_type', row.material_type)}>
                            确认当前所选：{rowType?.label ?? row.material_type}
                          </button>
                        </div>
                      ) : null}
                      {aiCourseUncertain ? (
                        <div className="tiny" style={{ marginTop: 4 }}>
                          <span>AI 不确定课程：</span>{' '}
                          {(aiCourseUncertain.candidates ?? []).map((v) => (
                            <button key={v} type="button" className="btn btn-ghost btn-sm" onClick={() => decideAiField(row.id, 'course_name', v)}>
                              采用：{v}
                            </button>
                          ))}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => decideAiField(row.id, 'course_name', '')}>
                            不采用候选（自己填或留空）
                          </button>
                        </div>
                      ) : null}
                      {aiCollegeUncertain ? (
                        <div className="tiny ai-college-candidates">
                          <span>AI 不确定学院，可多选可能学院（已选 {row.colleges.length}/{MAX_COLLEGES}）：</span>{' '}
                          {(aiCollegeUncertain.candidates ?? []).map((v) => {
                            const picked = row.colleges.includes(v);
                            return (
                              <button
                                key={v}
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-pressed={picked}
                                onClick={() => toggleAiCollegeCandidate(row.id, v)}
                              >
                                {picked ? '✓ ' : ''}采用：{v}
                              </button>
                            );
                          })}
                          {(aiCollegeUncertain.candidates?.length ?? 0) > 1 ? (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectAllAiCollegeCandidates(row.id)}>
                              全选候选
                            </button>
                          ) : null}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateRow(row.id, { colleges: [] })}>
                            都不采用（自己填或留空）
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="upload-fields-row upload-fields-primary">
                    <Field label="链接" required>
                      <input
                        className="input"
                        value={row.url}
                        onChange={(e) => updateRow(row.id, { url: e.target.value })}
                        placeholder="任意链接，下载链接->点击后下载，网站链接->点击后跳转"
                        aria-label="链接"
                        spellCheck={false}
                      />
                    </Field>
                    <Field label="标题" required hint={aiTitle ? 'AI 建议标题，需你确认；可直接修改' : undefined}>
                      <input
                        className="input"
                        value={row.title}
                        maxLength={120}
                        onChange={(e) => updateRow(row.id, { title: e.target.value })}
                        placeholder="例如：高数期末复习提纲"
                        aria-label="标题"
                      />
                    </Field>
                    <Field
                      label="类型"
                      required
                      hint={aiType ? (aiType.status === 'suggested' ? 'AI 建议，需你确认' : 'AI 不确定，请先选择') : undefined}
                    >
                      <select
                        className="input"
                        value={row.material_type}
                        onChange={(e) => updateRow(row.id, { material_type: e.target.value as MaterialType })}
                        aria-label={`类型 ${index + 1}`}
                        title={rowType?.definition}
                      >
                        {MATERIAL_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {rowResult.error ? <p className="field-msg">{rowResult.error}</p> : null}

                  <div className="upload-fields-row upload-fields-meta">
                    
                    <Field
                      label="学院"
                      hint={aiCollege ? (aiCollege.status === 'suggested' ? 'AI 建议，需你确认；可继续添加其他可能学院' : 'AI 不确定，尚未计入；可点选一个或多个候选') : '可多选；不确定时可把多个候选都作为可能学院'}
                    >
                      <CollegeMultiPicker
                        values={row.colleges}
                        onChange={(values) => updateRow(row.id, { colleges: values })}
                        placeholder="可多选；不填默认为「其他」"
                        ariaLabel={index === 0 ? '学院' : `学院 ${index + 1}`}
                      />
                    </Field>
                    <Field label="系别">
                      <input
                        className="input"
                        value={row.department}
                        onChange={(e) => updateRow(row.id, { department: e.target.value })}
                        placeholder=""
                        aria-label={`系别 ${index + 1}`}
                      />
                    </Field>
                    <Field
                      label="课程"
                      hint={aiCourse ? (aiCourse.status === 'suggested' ? 'AI 建议，需你确认' : 'AI 不确定，尚未填入') : undefined}
                    >
                      <input
                        className="input"
                        value={row.course_name}
                        onChange={(e) => updateRow(row.id, { course_name: e.target.value })}
                        placeholder=""
                        aria-label={`课程 ${index + 1}`}
                      />
                    </Field>
                    <Field
                      label="标签"
                      hint={assist?.tags?.length ? 'AI 建议标签，需你确认；可直接修改' : undefined}
                    >
                      <input
                        className="input"
                        value={row.tags}
                        onChange={(e) => updateRow(row.id, { tags: e.target.value })}
                        placeholder="空格分隔"
                        aria-label={`标签 ${index + 1}`}
                      />
                    </Field>
                  </div>

                  <div className="upload-description">
                    <Field
                      label="简介"
                      hint={aiDescription ? 'AI 草稿，仅依据片段生成，请核对' : undefined}
                    >
                      <textarea
                        className="input"
                        value={row.description}
                        onChange={(e) => updateRow(row.id, { description: e.target.value })}
                        rows={1}
                        aria-label={`简介 ${index + 1}`}
                      />
                    </Field>
                  </div>

                  <RowPreview
                    value={row.preview_url}
                    onChange={(url) => updateRow(row.id, { preview_url: url })}
                  />
                </div>
              );
            })}
          </div>

          {repoCount > 0 ? (
            <div className="notice notice-warn mt-2">
              <strong>检测到 {repoCount} 个 GitHub 仓库首页</strong>
              <p className="tiny">
                会标记为「仓库」链接；用户点开需要能访问 GitHub。建议优先贴具体的 Release 资产链接，或在简介里补充备用镜像。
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

          <div className="bulk-college">
            <div className="bulk-college-head">
              <strong>批量填写</strong>
              <span className="tiny muted">把上面所有链接的某一项一次改成同一个</span>
            </div>
            <div className="bulk-rows">
              <div className="bulk-row">
                <span className="bulk-label">类型</span>
                <select
                  className="input"
                  value={bulkType}
                  onChange={(e) => {
                    setBulkType(e.target.value as MaterialType | '');
                    setBulkMsg('');
                  }}
                  aria-label="批量类型"
                >
                  <option value="">选择类型</option>
                  {MATERIAL_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={applyBulkType}
                  disabled={!bulkType}
                  title={`应用到以上 ${rows.length} 条链接`}
                >
                  批量改类型
                </button>
              </div>
              <div className="bulk-row">
                <span className="bulk-label">学院</span>
                <CollegeMultiPicker
                  values={bulkCollege}
                  onChange={(values) => {
                    setBulkCollege(values);
                    setBulkMsg('');
                  }}
                  placeholder="选择或输入学院，可多选"
                  ariaLabel="批量学院"
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={applyBulkCollege}
                  disabled={bulkCollege.length === 0}
                >
                  应用到以上 {rows.length} 条
                </button>
              </div>
              <div className="bulk-row">
                <span className="bulk-label">系别</span>
                <input
                  className="input"
                  value={bulkDepartment}
                  onChange={(e) => {
                    setBulkDepartment(e.target.value);
                    setBulkMsg('');
                  }}
                  placeholder="输入系别"
                  maxLength={60}
                  aria-label="批量系别"
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={applyBulkDepartment}
                  disabled={!bulkDepartment.trim()}
                  title={`应用到以上 ${rows.length} 条链接`}
                >
                  批量写系别
                </button>
              </div>
              <div className="bulk-row">
                <span className="bulk-label">简介</span>
                <textarea
                  className="input bulk-description-input"
                  value={bulkDescription}
                  onChange={(e) => {
                    setBulkDescription(e.target.value);
                    setBulkMsg('');
                  }}
                  placeholder="输入简介"
                  maxLength={2000}
                  rows={2}
                  aria-label="批量简介"
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={applyBulkDescription}
                  disabled={!bulkDescription.trim()}
                  title={`应用到以上 ${rows.length} 条链接`}
                >
                  批量写简介
                </button>
              </div>
            </div>
            {bulkMsg ? <p className="tiny muted mt-1">{bulkMsg}</p> : null}
          </div>
        </Card>

        <Card className="form-section">
          <div className="form-section-head">
            <span className="step-badge">2</span>
            <div>
              <h2 className="item-between">
                确认并提交 
                <Link className="btn btn-ghost btn-sm" to="/guide">
                提交须知
                </Link></h2>
              <p>请确保你已经知晓了 提交须知 里的内容；提交后请耐心等待审核</p>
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

          {aiRows.length > 0 ? (
            <div className="notice notice-warn mt-2" role="status">
              <strong>AI 草稿待你确认（{aiRows.length} 行）</strong>
              <p className="tiny">
                AI 可能判断错误或编造简介中没有依据的内容。保留的 AI 建议只有在你核对并确认后才会随本表提交；你仍可随时改成手工值。
              </p>
              {aiRequiredUnresolved ? (
                <p className="tiny text-danger">还有资料类型处于「AI 不确定」状态，请先在对应行选择类型，不能直接沿用默认值提交。</p>
              ) : null}
              <label className="check" style={{ marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={aiConfirmed}
                  onChange={(e) => setAiConfirmed(e.target.checked)}
                />
                <span className="small">
                  我已核对以上 AI 草稿：接受我保留未改的 AI 建议（含标题、标签）和我在候选中勾选的学院；未选用的不确定选填项（课程、学院）按手工留空处理，简介为 AI 草稿。
                </span>
              </label>
            </div>
          ) : null}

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
                aiBlocksSubmit ||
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
            一行一个链接。确定后，每个链接会生成一个链接框；标题与资料信息在生成后逐条填写。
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
