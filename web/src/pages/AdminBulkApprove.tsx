import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Field, Loading, Modal, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES } from '../../../shared/types';

interface PendingItem {
  id: string;
  title: string;
  course_code: string;
  material_type: string;
  submitter_github: string | null;
  created_at: number;
  content_kind: 'github' | 'link';
  asset_size: number;
  needs_arbitration: number;
}

const DEFAULT_NOTE = '批量通过：内容已确认符合收录范围。';

export default function AdminBulkApprove() {
  useDocumentTitle('批量通过');
  const { user } = useAuth();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notes, setNotes] = useState(DEFAULT_NOTE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<string | null>(null);

  const { data, error: loadError, loading, reload } = useAsync<{ items: PendingItem[]; total: number }>(
    () => api.get<{ items: PendingItem[]; total: number }>('/api/admin/submissions?status=pending&limit=100'),
    [],
  );

  if (!user?.is_owner) {
    return <Empty title="没有权限" hint="批量一票通过只有站点所有者可以使用。" />;
  }

  const items = data?.items ?? [];
  const allSelected = items.length > 0 && items.every((x) => selected.has(x.id));
  const selectedCount = selected.size;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setResult(null);
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(items.map((x) => x.id)));
    setResult(null);
  }

  function openConfirm() {
    if (selectedCount === 0) return;
    setNotes(DEFAULT_NOTE);
    setError(null);
    setConfirmOpen(true);
  }

  async function approve() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ approved: string[]; skipped: { id: string; reason: string }[] }>(
        '/api/owner/bulk-verdict',
        { ids, notes },
      );
      const skippedNote = res.skipped.length ? `，跳过 ${res.skipped.length} 条` : '';
      setResult(`已一票通过 ${res.approved.length} 条${skippedNote}。`);
      setSelected(new Set());
      setConfirmOpen(false);
      reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>批量通过</h1>
          <p className="sub">勾选待审资料，一次性使用站点所有者的一票通过权。每次操作逐条写入审计日志。</p>
        </div>
      </div>

      {result ? <div className="notice notice-success" style={{ marginBottom: 14 }}>{result}</div> : null}
      {error ? <div style={{ marginBottom: 14 }}><ErrorBox error={error} /></div> : null}

      <Card>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <label className="check" style={{ margin: 0 }}>
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              disabled={items.length === 0}
              aria-label="全选待审条目"
            />
            <span className="small">全选本页待审</span>
          </label>
          <button type="button" className="btn btn-primary" onClick={openConfirm} disabled={selectedCount === 0}>
            一票通过选中的 {selectedCount} 条
          </button>
        </div>

        {data && data.total > items.length ? (
          <p className="tiny muted mt-1">
            共 {data.total} 条待审，本页只显示最近 {items.length} 条；处理完可刷新继续。
          </p>
        ) : null}

        <div className="mt-2">
          {loading ? (
            <Loading />
          ) : loadError ? (
            <ErrorBox error={loadError} onRetry={reload} />
          ) : items.length === 0 ? (
            <Empty title="没有待审资料" hint="等新资料提交后再来。" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th style={{ width: 36 }} />
                    <th>资料</th>
                    <th>类型</th>
                    <th>课程</th>
                    <th>整理者</th>
                    <th>提交时间</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(item.id)}
                          onChange={() => toggle(item.id)}
                          aria-label={`选择 ${item.title}`}
                        />
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        <div className="tiny muted">
                          {item.content_kind === 'link' ? '链接' : formatBytes(item.asset_size)}
                          {item.needs_arbitration ? ' · 待仲裁' : ''}
                        </div>
                      </td>
                      <td className="nowrap">
                        {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}
                      </td>
                      <td className="nowrap">{item.course_code === 'general' ? '—' : item.course_code}</td>
                      <td className="nowrap tiny">{item.submitter_github ?? '—'}</td>
                      <td className="nowrap tiny">{formatDate(item.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {confirmOpen ? (
        <Modal title="批量一票通过" onClose={() => setConfirmOpen(false)}>
          <div className="notice notice-warn">
            将直接发布选中的 <b>{selectedCount}</b> 条待审资料，跳过双人盲审。操作会逐条写入审计日志。
          </div>
          {error ? <div className="mt-1"><ErrorBox error={error} /></div> : null}
          <div className="mt-2">
            <Field label="理由" required hint="会写进每条资料的审计记录">
              <textarea
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                maxLength={1000}
              />
            </Field>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={approve}
              disabled={busy || !notes.trim() || selectedCount === 0}
            >
              {busy ? '提交中…' : `确认通过 ${selectedCount} 条`}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
