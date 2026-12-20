import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useCopy, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, ZoomableImage } from '../ui';
import { MATERIAL_TYPES, type MaterialListItem, type MaterialType } from '../../../shared/types';
import { collegeDisplay } from '../../../shared/colleges';

interface CourseResp {
  course: { code: string; name: string; college: string | null };
  items: MaterialListItem[];
  stats: { count: number; likes: number; downloads: number };
}

export default function Course() {
  const { code } = useParams();
  const { data, error, loading } = useAsync<CourseResp>(() => api.get<CourseResp>(`/api/courses/${encodeURIComponent(code ?? '')}`), [code]);
  const [filter, setFilter] = useState<'all' | MaterialType>('all');
  const { copied, copy } = useCopy();
  useDocumentTitle(data?.course.name ?? '课程');

  const items = useMemo(
    () => (data?.items ?? []).filter((x) => filter === 'all' || x.material_type === filter),
    [data, filter],
  );

  if (loading) return <Loading />;
  if (error) {
    return <Empty title="找不到这门课" hint="可能还没有资料。" action={<Link className="btn btn-ghost" to="/search">去搜索</Link>} />;
  }
  if (!data) return null;

  const links = data.items.map((x) => `${window.location.origin}/api/materials/${x.id}/download`);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{data.course.name}</h1>
          <p className="sub">
            {data.course.code}
            {data.course.college ? ` · ${data.course.college}` : ''} · {data.stats.count} 份 · ♥ {data.stats.likes} · ↓{' '}
            {data.stats.downloads}
          </p>
        </div>
        <div className="row">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => copy(links.join('\n'), 'all')}
            disabled={links.length === 0}
          >
            {copied === 'all' ? '已复制' : '复制全部下载链接'}
          </button>
          <Link className="btn btn-primary btn-sm" to="/submit">
            补一份
          </Link>
        </div>
      </div>

      <div className="seg" style={{ marginBottom: 14 }}>
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
          全部
        </button>
        {MATERIAL_TYPES.map((t) => (
          <button key={t.value} className={filter === t.value ? 'active' : ''} onClick={() => setFilter(t.value)}>
            {t.label}
          </button>
        ))}
      </div>

      {filter !== 'all' ? null : (
        <p className="tiny muted" style={{ marginBottom: 12 }}>
          「期末包」：把下面所有资料的下载链接一次复制走；单个资料仍需登录后下载。
        </p>
      )}

      {items.length === 0 ? (
        <Empty title="这个分类下还没有资料" />
      ) : (
        <div className="mat-grid">
          {items.map((item) => (
            <div className="mat-card" key={item.id}>
              {item.preview_url ? (
                <ZoomableImage
                  src={item.preview_url}
                  alt=""
                  title={item.title}
                  className="mat-thumb-btn"
                  imgClassName="mat-thumb"
                />
              ) : null}
              <Link className="mat-title mat-card-hit" to={`/m/${item.id}`}>{item.title}</Link>
              <span className="mat-meta">
                {collegeDisplay(item) ? <span>{collegeDisplay(item)}</span> : null}
                {item.submitter_name ? <span>{item.submitter_name}</span> : null}
              </span>
              <span className="mat-foot">
                <span className="badge badge-lamp">
                  {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label}
                </span>
                <span className="counts">
                  <span>♥ {item.like_count}</span>
                  <span>↓ {item.download_count}</span>
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      <Card className="mt-3">
        <p className="small muted">找不到想要的？可以自己上传，或者把课程名告诉管理员。</p>
      </Card>
    </>
  );
}
