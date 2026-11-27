import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, LoginGate, StatusPill, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES, STATUS_LABELS, type MaterialDetail } from '../../../shared/types';
import { courseLabel, termLabel } from '../../../shared/naming';

export default function Detail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync<{ item: MaterialDetail } | null>(
    () => (user && id ? api.get<{ item: MaterialDetail }>(`/api/materials/${encodeURIComponent(id)}`) : Promise.resolve(null)),
    [user?.id, id],
  );
  const [liking, setLiking] = useState(false);
  const [likeError, setLikeError] = useState<unknown>(null);
  const [likeState, setLikeState] = useState<{ liked: boolean; count: number } | null>(null);
  const [downloadState, setDownloadState] = useState<{ downloaded: boolean; count: number } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const item = data?.item ?? null;
  useDocumentTitle(item?.title ?? '资料');

  useEffect(() => {
    setLikeState(null);
    setDownloadState(null);
  }, [id]);

  if (!user) return <LoginGate next={`/m/${id ?? ''}`} />;
  if (loading) return <Loading />;
  if (error) {
    if (error instanceof ApiError && error.status === 404) {
      return <Empty title="找不到这份资料" hint="可能已下架或链接不对。" action={<Link className="btn btn-ghost" to="/search">回去找</Link>} />;
    }
    return <ErrorBox error={error} onRetry={reload} />;
  }
  if (!item) return null;

  const typeMeta = MATERIAL_TYPES.find((t) => t.value === item.material_type);
  const unavailable = item.status !== 'published';
  const sourceHref =
    item.content_kind === 'github' && item.repo_owner && item.repo_name && item.tag
      ? `https://github.com/${item.repo_owner}/${item.repo_name}/releases/tag/${item.tag}`
      : item.source_url ?? item.download_url;
  const host = (() => {
    try {
      return new URL(item.source_url ?? item.download_url).hostname;
    } catch {
      return null;
    }
  })();

  async function toggleLike() {
    if (!item) return;
    const baseLiked = likeState?.liked ?? item.liked_by_me;
    const baseCount = likeState?.count ?? item.like_count;
    // 先乐观更新，网络请求在后台确认；失败再回滚
    setLikeState({ liked: !baseLiked, count: Math.max(0, baseCount + (baseLiked ? -1 : 1)) });
    setLiking(true);
    setLikeError(null);
    try {
      const res = await api.post<{ liked: boolean; like_count: number }>(`/api/materials/${item.id}/like`);
      setLikeState({ liked: res.liked, count: res.like_count });
    } catch (err) {
      setLikeState({ liked: baseLiked, count: baseCount });
      setLikeError(err);
    } finally {
      setLiking(false);
    }
  }

  const liked = likeState?.liked ?? item.liked_by_me;
  const likeCount = likeState?.count ?? item.like_count;
  const downloaded = downloadState?.downloaded ?? item.downloaded_by_me;
  const downloadCount = downloadState?.count ?? item.download_count;

  function handleDownload() {
    if (!downloaded) {
      setDownloadState({ downloaded: true, count: downloadCount + 1 });
    }
    // 302 跳转在另一个标签页里完成，稍后回读服务端计数
    window.setTimeout(reload, 1600);
  }

  async function reportBroken() {
    if (!item) return;
    setReporting(true);
    setReportMsg(null);
    try {
      const res = await api.post<{ reports: number; suspended: boolean; threshold: number }>(
        `/api/materials/${item.id}/broken`,
      );
      setReportMsg(
        res.suspended
          ? '已收到反馈，这份资料已被暂时下架。'
          : `已记录（${res.reports}/${res.threshold}）。达到 ${res.threshold} 人反馈会自动下架。`,
      );
      if (res.suspended) reload();
    } catch (err) {
      setReportMsg((err as Error).message);
    } finally {
      setReporting(false);
    }
  }

  return (
    <div className="detail-grid">
      <div>
        {item.preview_url ? <img className="help-img" src={item.preview_url} alt="预览图" /> : null}
        <div className="detail-badges">
          <span className="badge badge-lamp">{typeMeta?.label ?? item.material_type}</span>
          <span className="badge">{termLabel(item.term)}</span>
          <Link className="badge" to={`/c/${item.course_code}`}>
            {courseLabel(item.course_code, item.course_name)}
          </Link>
          {item.college ? <span className="badge">{item.college}{item.department ? ` · ${item.department}` : ''}</span> : null}
          {item.teacher_authorized ? <span className="badge badge-green">已获教师授权</span> : null}
          {unavailable ? <StatusPill status={item.status} /> : null}
        </div>
        <h1 style={{ fontSize: 26 }}>{item.title}</h1>

        <div className="row mt-2" style={{ gap: 14 }}>
          <button
            className={`like-btn ${liked ? 'liked' : ''}`}
            onClick={toggleLike}
            disabled={liking}
            aria-pressed={liked}
          >
            ♥ {likeCount}
          </button>
          <span className="counts">↓ {downloadCount} 次下载</span>
          {item.content_kind === 'link' && host ? <span className="badge">来自 {host}</span> : null}
        </div>
        {likeError ? <p className="field-msg">{String((likeError as Error).message)}</p> : null}

        {unavailable ? (
          <div className="notice notice-warn mt-2">
            当前状态「{STATUS_LABELS[item.status]}」，暂不公开。
          </div>
        ) : null}

        {typeMeta ? (
          <p className="small muted mt-2">
            {typeMeta.definition}
            {typeMeta.forbid ? ` · ${typeMeta.forbid}` : ''}
          </p>
        ) : null}

        <Card className="mt-2">
          <dl className="kv">
            <dt>整理者</dt>
            <dd>
              {item.submitter_avatar ? (
                <img className="avatar-img" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 6 }} src={item.submitter_avatar} alt="" />
              ) : null}
              {item.submitter_name || item.submitter_github || '匿名'}
              {item.submitter_badge && item.submitter_badge.key !== 'none' ? (
                <span className="badge badge-lamp" style={{ marginLeft: 6 }}>{item.submitter_badge.name}</span>
              ) : null}
            </dd>
            <dt>来源</dt>
            <dd>
              <a className="mono tiny" href={sourceHref} target="_blank" rel="noreferrer noopener" style={{ wordBreak: 'break-all' }}>
                {sourceHref}
              </a>
              {item.evidence_url ? (
                <>
                  {' · '}
                  <a href={item.evidence_url} target="_blank" rel="noreferrer noopener">凭证</a>
                </>
              ) : null}
            </dd>
            {item.content_kind === 'github' ? (
              <>
                <dt>文件</dt>
                <dd className="mono tiny">{item.asset_name}{item.asset_size > 0 ? ` · ${formatBytes(item.asset_size)}` : ''}</dd>
                <dt>校验</dt>
                <dd className="tiny muted">GitHub Release 已校验</dd>
              </>
            ) : null}
            <dt>收录</dt>
            <dd>{formatDate(item.published_at ?? item.created_at)}</dd>
            {item.tags.length ? (
              <>
                <dt>标签</dt>
                <dd className="row">
                  {item.tags.map((t) => (
                    <span className="badge" key={t}>#{t}</span>
                  ))}
                </dd>
              </>
            ) : null}
          </dl>
          {item.description ? (
            <>
              <hr />
              <p style={{ whiteSpace: 'pre-wrap' }}>{item.description}</p>
            </>
          ) : null}
        </Card>
      </div>

      <div>
        <div className="download-box">
          <h3>{item.content_kind === 'link' ? '打开源文件' : '去 GitHub 下载'}</h3>
          <p>文件由分享者托管，本站只做跳转。</p>
          {item.status === 'published' ? (
            <a
              className="btn btn-primary btn-block"
              href={`/api/materials/${item.id}/download`}
              target="_blank"
              rel="noreferrer noopener"
              onClick={handleDownload}
            >
              下载
            </a>
          ) : (
            <button className="btn btn-block" disabled>当前不可下载</button>
          )}
          {downloaded ? (
            <p style={{ marginTop: 8 }}>你已下载过；这个账号重复下载不再计数，文件仍可再次打开。</p>
          ) : (
            <p style={{ marginTop: 8 }}>同一账号每份资料只计一次下载。</p>
          )}
          <p style={{ marginTop: 10 }}>{host ? `来源：${host}` : ''}</p>
        </div>

        <Card className="mt-2">
          <p className="small muted">内容与标题不符，或你有异议？</p>
          <Link className="btn btn-ghost btn-sm mt-1" to={`/rights?submission=${item.id}`}>
            权利通道
          </Link>
          {item.status === 'published' ? (
            <>
              <p className="small muted mt-2">文件打不开、链接失效？</p>
              <button className="btn btn-ghost btn-sm mt-1" onClick={reportBroken} disabled={reporting}>
                {reporting ? '提交中…' : '报告失效'}
              </button>
              {reportMsg ? <p className="tiny muted mt-1">{reportMsg}</p> : null}
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
