import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { readImageAsDataUrl } from '../lib/files';
import { RICH_COLORS, renderRichText } from '../../../shared/rich-text';
import { Card, ErrorBox, Field, Loading, formatDate } from '../ui';

interface Announcement {
  title: string;
  body: string;
  updated_at: number;
}

const COLOR_LABELS: Record<keyof typeof RICH_COLORS, string> = {
  red: '红',
  orange: '橙',
  green: '绿',
  blue: '蓝',
  gray: '灰',
};

export default function AdminAnnouncement() {
  useDocumentTitle('首页公告');
  const { data, error, loading, reload } = useAsync<{ announcement: Announcement | null }>(
    () => api.get<{ announcement: Announcement | null }>('/api/announcement'),
    [],
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitle(data?.announcement?.title ?? '');
    setBody(data?.announcement?.body ?? '');
  }, [data?.announcement?.title, data?.announcement?.body]);

  function insertRaw(text: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${text}${body.slice(end)}`.slice(0, 4000);
    setBody(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = Math.min(next.length, start + text.length);
      el.setSelectionRange(pos, pos);
    });
  }

  function wrapSelection(before: string, after: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || '文字';
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`.slice(0, 4000);
    setBody(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = Math.min(next.length, start + before.length + selected.length);
      el.setSelectionRange(pos, pos);
    });
  }

  async function pickImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageBusy(true);
    setFormError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file, 600 * 1024);
      const res = await api.post<{ url: string }>('/api/previews', { dataUrl });
      insertRaw(`\n![图片](${res.url})\n`);
    } catch (err) {
      setFormError(err);
    } finally {
      setImageBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.post('/api/owner/announcement', { title, body });
      setNotice('已更新首页公告。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!window.confirm('清空首页公告？首页会显示「暂无」。')) return;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      await api.del('/api/owner/announcement');
      setTitle('');
      setBody('');
      setNotice('已清空首页公告。');
      reload();
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>首页公告</h1>
          <p className="sub">直接改首页「公告」区域的内容；访客无需登录也能看到。</p>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : (
        <div className="stack">
          {notice ? <div className="notice notice-ok">{notice}</div> : null}
          {formError ? <ErrorBox error={formError} /> : null}
          <Card>
            <form className="stack" onSubmit={save}>
              <Field label="公告标题" required>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  placeholder="例如：资料收录范围调整"
                />
              </Field>
              <div className="field">
                <span className="field-label">公告内容<em className="req">必填</em></span>
                <div className="editor-toolbar" role="toolbar" aria-label="公告格式">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => wrapSelection('**', '**')}>
                    加粗
                  </button>
                  {(Object.keys(RICH_COLORS) as (keyof typeof RICH_COLORS)[]).map((name) => (
                    <button
                      key={name}
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: RICH_COLORS[name] }}
                      onClick={() => wrapSelection(`{${name}}`, `{/${name}}`)}
                    >
                      {COLOR_LABELS[name]}字
                    </button>
                  ))}
                  <label className="btn btn-ghost btn-sm editor-upload">
                    {imageBusy ? '上传中…' : '插入图片'}
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={pickImage}
                      disabled={imageBusy}
                    />
                  </label>
                  <span className="tiny muted">{body.length}/4000</span>
                </div>
                <textarea
                  ref={textareaRef}
                  className="input"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={9}
                  maxLength={4000}
                />
                <span className="field-hint">
                  {
                    '支持 **加粗**、*斜体*、`代码`、[链接](https://…)、![图片](/api/images/…) 和 {red}红字{/red}；换行会保留，图片 ≤600KB。'
                  }
                </span>
              </div>

              {body.trim() ? (
                <div className="editor-preview-wrap">
                  <span className="field-label">效果预览</span>
                  <div
                    className="editor-preview home-notice-body"
                    dangerouslySetInnerHTML={{ __html: renderRichText(body) }}
                  />
                </div>
              ) : null}
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={clear}
                  disabled={busy || (!data?.announcement && !title && !body)}
                >
                  清空公告
                </button>
                <button className="btn btn-primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>
                  {busy ? '保存中…' : '保存公告'}
                </button>
              </div>
            </form>
          </Card>

          <div className="section-title">
            <h2>当前公告</h2>
          </div>
          <Card>
            {data?.announcement ? (
              <>
                <div className="row-between">
                  <strong>{data.announcement.title}</strong>
                  <span className="tiny muted">更新于 {formatDate(data.announcement.updated_at, true)}</span>
                </div>
                <div
                  className="home-notice-body"
                  dangerouslySetInnerHTML={{ __html: renderRichText(data.announcement.body) }}
                />
              </>
            ) : (
              <span className="muted">暂无公告</span>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
