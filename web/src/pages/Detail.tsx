import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, LoginGate, StatusPill, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES, STATUS_LABELS, type MaterialDetail, type QuotaInfo } from '../../../shared/types';
import { linkFormLabel } from '../../../shared/link-form';
import { courseLabel } from '../../../shared/naming';

function displaySource(item: MaterialDetail): string {
  if (item.content_kind === 'github' && item.repo_owner && item.repo_name) {
    return `https://github.com/${item.repo_owner}/${item.repo_name}/releases`;
  }
  const raw = item.source_url ?? item.download_url;
  try {
    const u = new URL(raw);
    if (u.hostname === 'github.com') {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 4 && parts[2] === 'releases') {
        return `https://github.com/${parts[0]}/${parts[1]}/releases`;
      }
    }
  } catch {
    // keep the original URL if it cannot be parsed
  }
  return raw;
}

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
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const quotaState = useAsync<{ quota: QuotaInfo } | null>(
    () => (user ? api.get<{ quota: QuotaInfo }>('/api/me/quota') : Promise.resolve(null)),
    [user?.id],
  );
  const quota = quotaState.data?.quota ?? null;
  const item = data?.item ?? null;
  useDocumentTitle(item?.title ?? '资料');

  useEffect(() => {
    setLikeState(null);
    setDownloadState(null);
    setDownloadError(null);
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
  const isRepo = item.content_kind === 'link' && item.link_form === 'repo';
  const sourceHref = displaySource(item);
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
  const quotaExhausted =
    !!quota && quota.enabled && (quota.daily_remaining <= 0 || quota.monthly_remaining <= 0);

  async function handleDownload() {
    if (!item || downloading) return;
    if (quotaExhausted) {
      setDownloadError(
        quota.daily_remaining <= 0
          ? `今日下载额度已用完（${quota.daily_used}/${quota.daily_limit}）。`
          : `本月下载额度已用完（${quota.monthly_used}/${quota.monthly_limit}）。`,
      );
      return;
    }
    // 先同步开一个空白页，避免 fetch 后 window.open 被拦截
    const tab = window.open('', '_blank');
    if (!tab) {
      setDownloadError('浏览器拦截了新窗口，请允许本站弹窗后再试。');
      return;
    }
    setDownloading(true);
    setDownloadError(null);
    try {
      const res = await fetch(`/api/materials/${item.id}/download?format=json`, {
        headers: { 'x-requested-with': 'XMLHttpRequest' },
      });
      const payload = (await res.json().catch(() => null)) as
        | { url?: string; quota?: QuotaInfo; error?: { message?: string } }
        | null;
      if (!res.ok) {
        tab.close();
        setDownloadError(payload?.error?.message ?? '下载失败，请稍后重试。');
        quotaState.reload();
        return;
      }
      const target = payload?.url;
      if (!target) {
        tab.close();
        setDownloadError('下载地址为空，请报告失效。');
        return;
      }
      tab.location.href = target;
      if (!downloaded) {
        setDownloadState({ downloaded: true, count: downloadCount + 1 });
      }
      quotaState.reload();
      window.setTimeout(reload, 1600);
    } catch (err) {
      tab.close();
      setDownloadError((err as Error).message);
    } finally {
      setDownloading(false);
    }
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
      <div className="detail-head">
        <div className="detail-badges">
          <span className="badge badge-lamp">{typeMeta?.label ?? item.material_type}</span>
          {courseLabel(item.course_code, item.course_name) ? (
            <Link className="badge" to={`/c/${item.course_code}`}>
              {courseLabel(item.course_code, item.course_name)}
            </Link>
          ) : null}
          {item.college ? <span className="badge">{item.college}{item.department ? ` · ${item.department}` : ''}</span> : null}
          {item.teacher_authorized ? <span className="badge badge-green">已获教师授权</span> : null}
          {item.content_kind === 'link' ? (
            <span className={`badge ${isRepo ? 'badge-blue' : ''}`}>{linkFormLabel(item.link_form)}</span>
          ) : null}
          {unavailable ? <StatusPill status={item.status} /> : null}
        </div>
        <h1>{item.title}</h1>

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

        {item.preview_url ? <img className="help-img detail-preview" src={item.preview_url} alt="预览图" /> : null}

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
          <h3>{isRepo ? '打开 GitHub 仓库' : item.content_kind === 'link' ? '打开源文件' : '去 GitHub 下载'}</h3>
          <p>
            {isRepo
              ? '这是仓库首页，不是单个文件；页面需要能访问 GitHub。'
              : '文件托管在github上，本站只做跳转。'}
          </p>
          {isRepo ? (
            <p className="small muted" style={{ marginTop: 8 }}>
              如果打不开，建议让上传者补充 Release 直链或备用镜像。
            </p>
          ) : null}
          {item.status === 'published' ? (
            <button
              className="btn btn-primary btn-block"
              onClick={handleDownload}
              disabled={downloading || quotaExhausted}
            >
              {downloading
                ? '正在打开…'
                : quotaExhausted
                  ? quota.daily_remaining <= 0
                    ? '今日额度已用完'
                    : '本月额度已用完'
                  : isRepo
                    ? '打开仓库'
                    : '下载/跳转'}
            </button>
          ) : (
            <button className="btn btn-block" disabled>当前不可下载</button>
          )}
          {quota?.enabled ? (
            <p style={{ marginTop: 8 }}>
              今日剩余 {quota.daily_remaining}/{quota.daily_limit} 次 · 本月剩余{' '}
              {quota.monthly_remaining}/{quota.monthly_limit} 次
              {quota.daily_bonus > 0 ? `（上传奖励 +${quota.daily_bonus}）` : ''}
            </p>
          ) : null}
          {downloadError ? <p style={{ marginTop: 8, color: '#ffd0c8' }}>{downloadError}</p> : null}
          {downloaded ? (
            <p style={{ marginTop: 8 }}>点击后是空白页?   请上网搜索如何访问github</p>
          ) : null}
        </div>

        <Card className="mt-2">
          <p className="small muted">点击后是空白页或没有反应？</p>
          <a
            className="btn btn-ghost btn-sm mt-1"
            href="https://www.bing.com/search?q=github+%E6%97%A0%E6%B3%95%E8%AE%BF%E9%97%AE"
            target="_blank"
            rel="noreferrer noopener"
          >
            上网查询如何访问 GitHub
          </a>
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
