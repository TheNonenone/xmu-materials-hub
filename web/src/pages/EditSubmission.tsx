import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Field, Loading } from '../ui';
import { MATERIAL_TYPES, type MaterialType } from '../../../shared/types';
import { normalizeCollegeList } from '../../../shared/colleges';
import CollegeMultiPicker from '../CollegeMultiPicker';

interface MineItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  material_type: MaterialType;
  status: string;
  description: string | null;
  tags: string[];
  college: string | null;
  colleges?: string[];
  department: string | null;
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
    course_name: '',
    material_type: 'lecture_notes' as MaterialType,
    colleges: [] as string[],
    department: '',
    description: '',
    tags: '',
  });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    if (!item) return;
    setForm({
      title: item.title,
      course_name: item.course_name ?? '',
      material_type: item.material_type,
      colleges: normalizeCollegeList(item.colleges, item.college),
      department: item.department ?? '',
      description: item.description ?? '',
      tags: item.tags.join(' '),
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
        course_name: form.course_name || undefined,
        material_type: form.material_type,
        colleges: form.colleges,
        college: form.colleges[0] || undefined,
        department: form.department || undefined,
        description: form.description || undefined,
        tags: form.tags.split(/[,，\s]+/).filter(Boolean),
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
          <p className="sub">只改元数据；改动后会退回审核队列，之前的审核票作废。</p>
        </div>
      </div>

      <Card>
        {item.status === 'pending' && item.needs_arbitration === 1 ? (
          <div className="notice notice-warn" style={{ marginBottom: 16 }}>
            这条正在仲裁中，暂时不能修改。
          </div>
        ) : null}
        {saveError ? (
          <div style={{ marginBottom: 16 }}>
            <ErrorBox error={saveError} />
          </div>
        ) : null}
        <form className="stack" onSubmit={save}>
          <div className="form-grid">
            <Field label="标题" required>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="类型" required>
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
            <Field label="课程">
              <input
                className="input"
                value={form.course_name}
                onChange={(e) => setForm({ ...form, course_name: e.target.value })}
              />
            </Field>
            <Field label="学院" group>
              <CollegeMultiPicker
                values={form.colleges}
                onChange={(values) => setForm({ ...form, colleges: values })}
                placeholder="可多选；留空则不标注学院"
                ariaLabel="学院"
              />
            </Field>
            <Field label="系别">
              <input
                className="input"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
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
