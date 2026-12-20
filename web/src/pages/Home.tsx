import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { renderRichText } from '../../../shared/rich-text';
import { Card, LampMark, formatDate } from '../ui';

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
    <div className="home-page">
      <section className="home-hero">
        <span className="home-hero-watermark" aria-hidden>灯</span>
        <p className="home-kicker">
          <span className="home-kicker-dot" aria-hidden />
          厦门大学 · 学习资料索引 · chuandeng.xyz
        </p>
        <h1 className="home-title">
          <span>传</span><span className="home-title-lamp">灯</span>
        </h1>
        <p className="home-quote">
          一灯燃百千灯，冥者皆明，明终不尽。
          <cite>《维摩诘经》</cite>
        </p>

        <form className="home-search" onSubmit={submit}>
          <span className="home-search-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.2 4.2" strokeLinecap="round" />
            </svg>
          </span>
          <input
            className="home-search-input"
            placeholder="资料名/学院名"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索资料"
          />
          <button className="btn btn-primary home-search-btn" type="submit">
            找资料 <span aria-hidden>→</span>
          </button>
        </form>

        
      </section>

      <section className="home-notice-section" aria-labelledby="home-notice-title">
        <div className="home-section-head">
          <span className="home-section-eyebrow">NOTICE</span>
          <h2 id="home-notice-title">公告</h2>
          <span className="home-section-line" aria-hidden />
        </div>
        <Card className="home-notice-card">
          {notice ? (
            <div className="home-notice-content">
              <div className="home-notice-meta">
                <span className="home-notice-seal" aria-hidden>告</span>
                <strong>{notice.title}</strong>
                {notice.updated_at ? (
                  <time className="home-notice-time" dateTime={new Date(notice.updated_at * 1000).toISOString()}>
                    {formatDate(notice.updated_at)}
                  </time>
                ) : null}
              </div>
              <div className="home-notice-body" dangerouslySetInnerHTML={{ __html: renderRichText(notice.body) }} />
            </div>
          ) : (
            <div className="home-notice-empty">
              <span className="home-notice-empty-icon" aria-hidden>
                <LampMark size={20} />
              </span>
              <div>
                <b>暂无公告</b>
                <p>新的通知会出现在这里。</p>
              </div>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
