import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, Loading, formatBytes, formatDate } from '../ui';
import { PublicSummaryPanel } from '../PublicSummary';
import { MATERIAL_TYPES, type MaterialListItem, type Paginated } from '../../../shared/types';
import { termLabel } from '../../../shared/naming';

export default function Home() {
  useDocumentTitle('');
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const stats = useAsync(() => api.get<{ published: number; courses: number }>('/api/stats'), []);
  const latest = useAsync<Paginated<MaterialListItem>>(
    () =>
      user
        ? api.get<Paginated<MaterialListItem>>('/api/materials?size=6&sort=new')
        : Promise.resolve({ items: [], total: 0, page: 1, size: 6 }),
    [user?.id],
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    navigate(`/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  }

  return (
    <>
      <section className="hero">
        <span className="hero-kicker">厦大 · 学习资料索引</span>
        <h1>
          <em>传灯</em>
        </h1>
        <p className="hero-lead">一灯燃百千灯，冥者皆明，明终不尽。</p>
        <form className="hero-search" onSubmit={submit}>
          <input
            className="input"
            placeholder="搜课程代码、课程名、教师"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索资料"
          />
          <button className="btn btn-primary btn-lg" type="submit">
            找资料
          </button>
        </form>
        <div className="stats-strip">
          <div className="stat">
            <b>{stats.data?.published ?? '—'}</b>
            <span>已收录</span>
          </div>
        </div>
      </section>

      <div className="section-title">
        <h2>公告</h2>
      </div>
      <p className="small muted" style={{ marginBottom: 16 }}>
        站内只收笔记与老师授权的课件。发现不适内容，直接走权利通道，我们收到即下架。
      </p>

      {!user ? (
        <PublicSummaryPanel />
      ) : latest.loading ? (
        <Loading />
      ) : latest.data && latest.data.items.length > 0 ? (
        <>
          <div className="section-title" style={{ marginTop: 6 }}>
            <h2>最新</h2>
          </div>
          <div className="mat-grid">
            {latest.data.items.map((item) => (
              <Link className="mat-card" to={`/m/${item.id}`} key={item.id}>
                {item.preview_url ? <img className="mat-thumb" src={item.preview_url} alt="" /> : null}
                <span className="mat-title">{item.title}</span>
                <span className="mat-meta">
                  <span>{item.course_code}</span>
                  {item.term ? <span>{termLabel(item.term)}</span> : null}
                  {item.content_kind === 'github' && item.asset_size > 0 ? (
                    <span>{formatBytes(item.asset_size)}</span>
                  ) : null}
                </span>
                <span className="mat-foot">
                  <span className="badge badge-lamp">
                    {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}
                  </span>
                  <span className="counts">
                    <span>♥ {item.like_count}</span>
                    <span>↓ {item.download_count}</span>
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </>
      ) : (
        <Empty
          title="还没有资料"
          hint="把你整理的笔记分享出来。"
          action={
            <Link className="btn btn-primary" to="/submit">
              上传
            </Link>
          }
        />
      )}
    </>
  );
}
