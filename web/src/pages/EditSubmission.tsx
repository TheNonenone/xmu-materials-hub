import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading } from '../ui';
import { MATERIAL_TYPES, SOURCE_TYPES, type MaterialType, type SourceType } from '../../../shared/types';

interface MineItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  term: string;
  material_type: MaterialType;
  status: string;
  description: string | null;
  tags: string[];
  source_type: SourceType;
  evidence_url: string | null;
  needs_arbitration: number;
}

export default function EditSubmission() {
  useDocumentTitle('修改并重提');
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading } = useAsync<{ items: MineItem[] }>(
    () => api.get<{ items: MineItem[] }>('/api/submissions/mine'),
    [],
  );
  const item = data?.items.find((x) => x.id === id) ?? null;
  const [form, setForm] = useState({
    title: '',
    course_code: '',
    course_name: '',
    teacher: '',
    year: '2026',
    season: 'f',
    material_type: 'lecture_notes' as MaterialType,
    description: '',
    tags: '',
    source_type: 'self_authored' as SourceType,
    evidence_url: '',
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    if (!item) return;
    const m = /^(\d{4})([fsu])$/.exec(item.term);
    setForm({
      title: item.title,
      course_code: item.course_code,
      course_name: item.course_name ?? '',
      teacher: item.teacher ?? '',
      year: m?.[1] ?? '2026',
      season: m?.[2] ?? 'f',
      material_type: item.material_type,
      description: item.description ?? '',
      tags: item.tags.join(' '),
      source_type: item.source_type,
      evidence_url: item.evidence_url ?? '',
    });
  }, [item]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setBusy(true);
    setSaveError(null);
    try {
      await api.patch(`/api/submissions/${id}`, {
        title: form.title,
        course_code: form.course_code,
        course_name: form.course_name || undefined,
        teacher: form.teacher || undefined,
        term: `${form.year}${form.season}`,
        material_type: form.material_type,
        description: form.description || undefined,
        tags: form.tags.split(/[,，\s]+/).filter(Boolean),
        source_type: form.source_type,
        evidence_url: form.evidence_url || undefined,
      });
      navigate('/me');
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!item) {
    return (
      <Card>
        <p>找不到这条提交，或者它不是你的。</p>
        <Link className="btn btn-ghost mt-2" to="/me">
          回到我的提交
        </Link>
      </Card>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>修改并重提</h1>
          <p className="sub">
            文件字节不会变，所以只改元数据；改动后会退回审核队列，之前的审核票作废。
          </p>
        </div>
      </div>

      <Card>
        {item.status === 'pending' && item.needs_arbitration === 1 ? (
          <div className="notice notice-warn" style={{ marginBottom: 16 }}>
            这条正在仲裁中，暂时不能修改。
          </div>
        ) : null}
        {saveError ? <div style={{ marginBottom: 16 }}><ErrorBox error={saveError} /></div> : null}
        <form className="stack" onSubmit={save}>
          <div className="form-grid">
            <Field label="标题" required>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="课程代码" required>
              <input
                className="input"
                value={form.course_code}
                onChange={(e) => setForm({ ...form, course_code: e.target.value })}
              />
            </Field>
            <Field label="课程名称">
              <input
                className="input"
                value={form.course_name}
                onChange={(e) => setForm({ ...form, course_name: e.target.value })}
              />
            </Field>
            <Field label="授课教师">
              <input className="input" value={form.teacher} onChange={(e) => setForm({ ...form, teacher: e.target.value })} />
            </Field>
            <Field label="学期" required>
              <div className="row">
                <input
                  className="input"
                  style={{ width: 110 }}
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  maxLength={4}
                />
                <select
                  className="input"
                  style={{ width: 120 }}
                  value={form.season}
                  onChange={(e) => setForm({ ...form, season: e.target.value })}
                >
                  <option value="f">秋季 f</option>
                  <option value="s">春季 s</option>
                  <option value="u">夏季 u</option>
                </select>
              </div>
            </Field>
            <Field label="资料类型" required>
              <select
                className="input"
                value={form.material_type}
                onChange={(e) => setForm({ ...form, material_type: e.target.value as MaterialType })}
              >
                {MATERIAL_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="来源类型" required>
              <select
                className="input"
                value={form.source_type}
                onChange={(e) => setForm({ ...form, source_type: e.target.value as SourceType })}
              >
                {SOURCE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="凭证链接">
              <input
                className="input"
                value={form.evidence_url}
                onChange={(e) => setForm({ ...form, evidence_url: e.target.value })}
              />
            </Field>
            <Field label="标签">
              <input className="input" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            </Field>
            <div className="span-2">
              <Field label="简介">
                <textarea
                  className="input"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <p className="tiny muted">
            注意：教材笔记与试卷笔记的引用说明不在这里修改；如需补充，请在简介里写清楚书名/场次，或重新提交。
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Link className="btn btn-ghost" to="/me">
              取消
            </Link>
            <button className="btn btn-primary" type="submit" disabled={busy || !user}>
              {busy ? '保存中…' : '保存并重新提交审核'}
            </button>
          </div>
        </form>
      </Card>
    </>
  );
}
