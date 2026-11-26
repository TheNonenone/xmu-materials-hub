import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, LoginGate, StatusPill, formatBytes, formatDate } from '../ui';
import {
  MATERIAL_TYPES,
  STATUS_LABELS,
  sourceTypeMeta,
  type MaterialDetail,
} from '../../../shared/types';
import { termLabel } from '../../../shared/naming';

export default function Detail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync<{ item: MaterialDetail } | null>(
    () => (user && id ? api.get<{ item: MaterialDetail }>(`/api/materials/${encodeURIComponent(id)}`) : Promise.resolve(null)),
    [user?.id, id],
  );
  const item = data?.item ?? null;
  useDocumentTitle(item?.title ?? '资料详情');

  if (!user) return <LoginGate next={`/m/${id ?? ''}`} />;
  if (loading) return <Loading />;

  if (error) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <Empty
          title="找不到这份资料"
          hint="它可能已被下架、暂时挂起，或者链接不对。"
          action={
            <Link className="btn btn-ghost" to="/search">
              回去搜索
            </Link>
          }
        />
      );
    }
    return <ErrorBox error={error} onRetry={reload} />;
  }
  if (!item) return null;

  const typeMeta = MATERIAL_TYPES.find((t) => t.value === item.material_type);
  const sourceMeta = sourceTypeMeta(item.source_type);
  const isUnavailable = item.status !== 'published';

  return (
    <>
      <div className="detail-grid">
        <div>
          <div className="detail-head">
            <div className="detail-badges">
              <span className="badge badge-lamp">{typeMeta?.label ?? item.material_type}</span>
              <span className="badge">{termLabel(item.term)}</span>
              <span className="badge">
                {item.course_code}
                {item.course_name ? ` · ${item.course_name}` : ''}
              </span>
              {item.teacher_authorized ? <span className="badge badge-green">已获授课教师授权</span> : null}
              {isUnavailable ? <StatusPill status={item.status} /> : null}
            </div>
            <h1>{item.title}</h1>
          </div>

          {isUnavailable ? (
            <div className="notice notice-warn">
              该条目当前状态为「{STATUS_LABELS[item.status]}」，暂不对外公开；只有你本人与管理员能看到这一页。
            </div>
          ) : null}

          {typeMeta ? (
            <div className="notice mt-2">
              <strong>{typeMeta.definition}</strong>
              {typeMeta.forbid ? <> — {typeMeta.forbid}</> : null}
            </div>
          ) : null}

          <Card className="mt-2">
            <h3 style={{ fontSize: 17, marginBottom: 12 }}>资料信息</h3>
            <dl className="kv">
              <dt>课程</dt>
              <dd>
                {item.course_code}
                {item.course_name ? ` · ${item.course_name}` : ''}
              </dd>
              {item.teacher ? (
                <>
                  <dt>授课教师</dt>
                  <dd>{item.teacher}</dd>
                </>
              ) : null}
              <dt>学期</dt>
              <dd>{termLabel(item.term)}</dd>
              <dt>整理者</dt>
              <dd>{item.submitter_github ? `@${item.submitter_github}` : '（未填写 GitHub 用户名）'}</dd>
              <dt>来源类型</dt>
              <dd>
                {sourceMeta?.label ?? item.source_type}
                {item.evidence_url ? (
                  <>
                    {' · '}
                    <a href={item.evidence_url} target="_blank" rel="noreferrer noopener">
                      查看凭证
                    </a>
                  </>
                ) : null}
              </dd>
              <dt>文件</dt>
              <dd className="mono tiny">{item.asset_name}</dd>
              <dt>大小</dt>
              <dd>{formatBytes(item.asset_size)}</dd>
              <dt>收录时间</dt>
              <dd>{formatDate(item.published_at ?? item.created_at, true)}</dd>
              {item.tags.length ? (
                <>
                  <dt>标签</dt>
                  <dd className="row">
                    {item.tags.map((t) => (
                      <span className="badge" key={t}>
                        #{t}
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
              {item.quoted_sources ? (
                <>
                  <dt>引用来源</dt>
                  <dd>
                    {Object.entries(item.quoted_sources)
                      .filter(([, v]) => v !== null && v !== '')
                      .map(([k, v]) => `${labelForQuoted(k)}：${String(v)}`)
                      .join('；')}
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
            <h3>去 GitHub 下载</h3>
            <p>文件托管在整理者自己的 GitHub Release 里，本站不做中转。</p>
            {item.status === 'published' ? (
              <a className="btn btn-primary btn-block" href={item.download_url} target="_blank" rel="noreferrer noopener">
                打开 Release 页面
              </a>
            ) : (
              <button className="btn btn-block" disabled>
                当前不可下载
              </button>
            )}
            <p style={{ marginTop: 12 }}>
              国内访问 GitHub 可能较慢，建议用多线程下载工具；如果打不开，可稍后重试。
            </p>
            <div className="hash" style={{ marginTop: 12 }}>
              SHA-256
              <br />
              {item.sha256}
            </div>
          </div>

          <Card className="mt-2">
            <h3 style={{ fontSize: 16, marginBottom: 8 }}>关于核对</h3>
            <p className="small muted">
              提交时已比对文件大小与内容哈希。若你下载到的内容与标题不符，请通过权利人通道反馈。
            </p>
            <div className="mt-2">
              <Link className="btn btn-ghost btn-sm" to={`/rights?submission=${item.id}`}>
                对这份资料有异议
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function labelForQuoted(key: string): string {
  const map: Record<string, string> = {
    book: '教材',
    edition: '版次',
    chapter: '章节',
    exam_session: '考试场次',
    official_public: '学校已公开',
  };
  return map[key] ?? key;
}
