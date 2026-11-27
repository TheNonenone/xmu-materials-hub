import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES } from '../../../shared/types';
import { courseLabel, termLabel } from '../../../shared/naming';

interface QueueItem {
  id: string;
  title: string;
  course_code: string;
  course_name: string | null;
  teacher: string | null;
  term: string;
  material_type: string;
  asset_size: number;
  content_kind: 'github' | 'link';
  source_type: string;
  submitter_github: string | null;
  created_at: number;
  review_deadline: number | null;
  verified_at: number | null;
  verify_mocked: number;
  verify_warnings: string[];
}

export default function ReviewQueue() {
  useDocumentTitle('审核台');
  const { data, error, loading, reload } = useAsync<{ items: QueueItem[]; total: number }>(
    () => api.get<{ items: QueueItem[]; total: number }>('/api/review/queue?limit=50'),
    [],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>审核台</h1>
          <p className="sub">
            按提交时间排队，双人独立审核。你看不到其他审核员的结论，别人也看不到你的。
          </p>
        </div>
        <button className="btn btn-ghost" onClick={reload}>
          刷新
        </button>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="队列空了" hint="所有待审条目都有人看过了。过一会儿再来。" />
      ) : (
        <div className="stack">
          <p className="small muted">共 {data.total} 条待审</p>
          {data.items.map((item) => (
            <Card key={item.id}>
              <div className="row-between">
                <div>
                  <h3 style={{ fontSize: 17 }}>
                    <Link to={`/review/${item.id}`}>{item.title}</Link>
                  </h3>
                  <p className="meta muted small">
                    {courseLabel(item.course_code, item.course_name)}
                    {item.course_name ? ` · ${item.course_name}` : ''}
                    {item.teacher ? ` · ${item.teacher}` : ''} · {termLabel(item.term)} ·{' '}
                    {item.content_kind === 'link' ? '链接上传' : formatBytes(item.asset_size)} · 提交于{' '}
                    {formatDate(item.created_at, true)}
                  </p>
                  <div className="row mt-1">
                    <span className="badge badge-lamp">
                      {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}
                    </span>
                    {item.verify_mocked ? <span className="badge badge-blue">本地模拟校验</span> : null}
                    {item.verify_warnings.length ? (
                      <span className="badge badge-red">{item.verify_warnings.length} 条校验提示</span>
                    ) : null}
                  </div>
                </div>
                <Link className="btn btn-primary btn-sm" to={`/review/${item.id}`}>
                  去审核
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
