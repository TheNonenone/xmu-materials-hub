import { useEffect, useState, type ChangeEvent } from 'react';
import { api } from './api';
import { readImageAsDataUrl } from './lib/files';
import { ErrorBox, Field, Modal, ZoomableImage } from './ui';
import { MATERIAL_TYPES, type MaterialType } from '../../shared/types';
import { normalizeCollegeList } from '../../shared/colleges';
import CollegeMultiPicker from './CollegeMultiPicker';

export interface EditableMeta {
  id: string;
  title: string;
  material_type: MaterialType;
  course_name: string | null;
  college: string | null;
  colleges?: string[];
  department: string | null;
  tags: string[];
  description: string | null;
  preview_url: string | null;
  status?: string;
}

export function MetadataEditor({
  item,
  endpoint,
  pending,
  onClose,
  onSaved,
}: {
  item: EditableMeta;
  endpoint: string;
  pending: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    title: item.title,
    material_type: item.material_type,
    course_name: item.course_name ?? '',
    colleges: normalizeCollegeList(item.colleges, item.college),
    department: item.department ?? '',
    tags: item.tags.join(' '),
    description: item.description ?? '',
    preview_url: item.preview_url ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setForm({
      title: item.title,
      material_type: item.material_type,
      course_name: item.course_name ?? '',
      colleges: normalizeCollegeList(item.colleges, item.college),
      department: item.department ?? '',
      tags: item.tags.join(' '),
      description: item.description ?? '',
      preview_url: item.preview_url ?? '',
    });
    setError(null);
  }, [item.id]);

  async function pickPreview(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewBusy(true);
    setError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file, 600 * 1024);
      const res = await api.post<{ url: string }>('/api/previews', { dataUrl });
      setForm((f) => ({ ...f, preview_url: res.url }));
    } catch (err) {
      setError(err);
    } finally {
      setPreviewBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.patch(endpoint, {
        title: form.title,
        material_type: form.material_type,
        course_name: form.course_name,
        colleges: form.colleges,
        college: form.colleges[0] ?? '',
        department: form.department,
        tags: form.tags.split(/[,，\s]+/).filter(Boolean),
        description: form.description,
        preview_url: form.preview_url || null,
      });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="修改条目信息" onClose={onClose}>
      {error ? <div style={{ marginBottom: 12 }}><ErrorBox error={error} /></div> : null}
      {pending ? (
        <div className="notice notice-warn" style={{ marginBottom: 12 }}>
          这是一条待审条目。保存修改后，已有审核票会作废，条目重新进入审核队列，并通知上传者。
        </div>
      ) : (
        <div className="notice" style={{ marginBottom: 12 }}>
          修改会立即生效，并发送站内信息通知上传者。
        </div>
      )}
      <div className="form-grid">
        <div className="span-2">
          <Field label="标题" required>
            <input
              className="input"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              maxLength={120}
            />
          </Field>
        </div>
        <Field label="类型" required>
          <select
            className="input"
            value={form.material_type}
            onChange={(e) => setForm({ ...form, material_type: e.target.value as MaterialType })}
          >
            {MATERIAL_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </Field>
        <Field label="课程名称">
          <input
            className="input"
            value={form.course_name}
            onChange={(e) => setForm({ ...form, course_name: e.target.value })}
            placeholder="留空则不在资料页显示课程"
          />
        </Field>
        <Field label="学院" group>
          <CollegeMultiPicker
            values={form.colleges}
            onChange={(values) => setForm({ ...form, colleges: values })}
            placeholder="可多选；留空则清除学院"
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
        <Field label="标签" hint="空格或逗号分隔，最多 8 个">
          <input
            className="input"
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
          />
        </Field>
        <div className="span-2">
          <Field label="简介">
            <textarea
              className="input"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              maxLength={2000}
            />
          </Field>
        </div>
        <div className="span-2">
          <Field label="预览图" hint="PNG/JPG/WebP ≤600KB">
            {form.preview_url ? (
              <ZoomableImage
                src={form.preview_url}
                alt="预览"
                title="资料预览图"
                className="preview-surface meta-preview-btn"
              />
            ) : null}
            <div className="row">
              <label className="btn btn-ghost btn-sm">
                {previewBusy ? '上传中…' : '上传/更换预览图'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickPreview} />
              </label>
              {form.preview_url ? (
                <button
                  type="button"
                  className="link-btn small"
                  onClick={() => setForm({ ...form, preview_url: '' })}
                >
                  移除预览图
                </button>
              ) : null}
            </div>
          </Field>
        </div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
          取消
        </button>
        <button className="btn btn-primary" onClick={save} disabled={busy || !form.title.trim()}>
          {busy ? '保存中…' : '保存修改'}
        </button>
      </div>
    </Modal>
  );
}
