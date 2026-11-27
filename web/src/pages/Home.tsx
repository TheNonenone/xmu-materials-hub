import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card } from '../ui';

interface HomeAnnouncement {
  title: string;
  body: string;
  updated_at: number;
}

export default function Home() {
  useDocumentTitle('');
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const notices = useAsync<{ announcement: HomeAnnouncement | null }>(
    () => api.get<{ announcement: HomeAnnouncement | null }>('/api/announcement'),
    [],
  );
  const notice = notices.data?.announcement ?? null;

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
        {notice ? (
          <>
            <div className="row-between">
              <strong>{notice.title}</strong>
            </div>
            <p className="small mt-1" style={{ whiteSpace: 'pre-wrap' }}>
              {notice.body}
            </p>
          </>
        ) : (
          <span className="muted">暂无</span>
        )}
      </Card>
    </>
  );
}
