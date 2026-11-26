import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading, Pager, formatBytes, formatDate } from '../ui';
import { PublicSummaryPanel } from '../PublicSummary';
import { MATERIAL_TYPES, type MaterialListItem, type Paginated } from '../../../shared/types';
import { termLabel } from '../../../shared/naming';

const PAGE_SIZE = 20;

export default function Search() {
  useDocumentTitle('找资料');
  const { user, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = params.get('type') ?? '';
  const term = params.get('term') ?? '';
  const sort = params.get('sort') ?? 'new';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [qInput, setQInput] = useState(q);

  useEffect(() => {
    setQInput(q);
  }, [q]);

  const data = useAsync<Paginated<MaterialListItem> | null>(
    () =>
      user
        ? api.get<Paginated<MaterialListItem>>(
            `/api/materials${qs({ q, type, term, sort, page, size: PAGE_SIZE })}`,
          )
        : Promise.resolve(null),
    [user?.id, q, type, term, sort, page],
  );

  function update(next: Record<string, string>) {
    const merged: Record<string, string> = { q, type, term, sort, page: String(page) };
    Object.assign(merged, next);
    for (const k of Object.keys(merged)) {
      if (!merged[k] || (k === 'page' && merged[k] === '1') || (k === 'sort' && merged[k] === 'new')) {
        delete merged[k];
      }
    }
    setParams(merged);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    update({ q: qInput.trim(), page: '1' });
  }

  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>找资料</h1>
            <p className="sub">登录后可按课程代码、教师、学期、类型检索具体条目；未登录只能看到数量。</p>
          </div>
        </div>
        <PublicSummaryPanel />
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>找资料</h1>
          <p className="sub">按课程代码、课程名、教师、学期或类型检索。当前共有 {data.data?.total ?? 0} 条结果。</p>
        </div>
      </div>

      <Card>
        <form className="filter-bar" onSubmit={submit}>
          <input
            className="input"
            style={{ flex: '1 1 260px', minWidth: 220 }}
            placeholder="课程代码 / 课程名 / 教师 / 标签"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            aria-label="关键词"
          />
          <select className="input" value={type} onChange={(e) => update({ type: e.target.value, page: '1' })}>
            <option value="">全部类型</option>
            {MATERIAL_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <input
            className="input"
            style={{ width: 150 }}
            placeholder="学期 2024f"
            value={term}
            onChange={(e) => update({ term: e.target.value.trim(), page: '1' })}
            aria-label="学期"
          />
          <select className="input" value={sort} onChange={(e) => update({ sort: e.target.value, page: '1' })}>
            <option value="new">最新优先</option>
            <option value="old">最早优先</option>
          </select>
          <button className="btn btn-primary" type="submit">
            搜索
          </button>
          {q || type || term ? (
            <button type="button" className="link-btn small" onClick={() => setParams({})}>
              清空条件
            </button>
          ) : null}
        </form>
      </Card>

      <div className="mt-2">
        {data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : null}
        {data.loading ? (
          <Loading />
        ) : data.data && data.data.items.length > 0 ? (
          <>
            <Card className="flush">
              <div className="list">
                {data.data.items.map((item) => (
                  <div className="list-item" key={item.id}>
                    <div>
                      <h3>
                        <Link to={`/m/${item.id}`}>{item.title}</Link>
                      </h3>
                      <div className="meta">
                        <span>{item.course_code}</span>
                        {item.course_name ? <span>{item.course_name}</span> : null}
                        {item.teacher ? <span>{item.teacher}</span> : null}
                        <span>{termLabel(item.term)}</span>
                        <span>{formatBytes(item.asset_size)}</span>
                        <span>{formatDate(item.published_at)}</span>
                        {item.submitter_github ? <span>整理者 {item.submitter_github}</span> : null}
                      </div>
                      {item.tags.length > 0 ? (
                        <div className="meta">
                          {item.tags.map((t) => (
                            <span key={t} className="badge">
                              #{t}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="item-links">
                      <span className="badge badge-lamp">
                        {MATERIAL_TYPES.find((x) => x.value === item.material_type)?.label ?? item.material_type}
                      </span>
                      {item.teacher_authorized ? <span className="badge badge-green">已获教师授权</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Pager
              page={page}
              size={PAGE_SIZE}
              total={data.data.total}
              onChange={(p) => update({ page: String(p) })}
            />
          </>
        ) : (
          <Empty
            title={q || type || term ? '没有匹配的资料' : '还没有收录任何资料'}
            hint={
              q || type || term
                ? '试试换个课程代码，或去掉部分筛选条件。也可以直接提交你手上的笔记。'
                : '成为第一个分享的人？'
            }
            action={
              <Link className="btn btn-primary" to="/submit">
                分享我的笔记
              </Link>
            }
          />
        )}
      </div>
    </>
  );
}
