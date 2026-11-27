import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card } from '../ui';
import type { MessageItem } from '../../../shared/types';

export default function Home() {
  useDocumentTitle('');
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const notices = useAsync<{ items: MessageItem[] } | null>(
    () => (user ? api.get<{ items: MessageItem[] }>('/api/messages') : Promise.resolve(null)),
    [user?.id],
  );
  const latestNotice = notices.data?.items?.[0] ?? null;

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
        <p className="hero-lead">一灯燃百千灯，冥者皆明，明终不尽。 ——《维摩诘经》</p>
        <form className="hero-search" onSubmit={submit}>
          <input
            className="input"
            placeholder="搜课程名、标题、教师"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索资料"
          />
          <button className="btn btn-primary btn-lg" type="submit">
            找资料
          </button>
        </form>
      </section>
      <div className="section-title">
        <h2>公告</h2>
      </div>
      <Card>
        {latestNotice ? (
          <>
            <div className="row-between">
              <strong>{latestNotice.title}</strong>
              <Link className="tiny" to="/messages">
                {notices.data && notices.data.items.filter((x) => !x.read).length > 0 ? '有未读 · 查看' : '查看全部'}
              </Link>
            </div>
            <p className="small mt-1" style={{ whiteSpace: 'pre-wrap' }}>
              {latestNotice.body.length > 120 ? `${latestNotice.body.slice(0, 120)}…` : latestNotice.body}
            </p>
          </>
        ) : (
          <span className="muted">暂无</span>
        )}
      </Card>
    </>
  );
}
