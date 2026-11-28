import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { isReloadNavigation } from '../lib/navigation';
import { addRecentSearch, clearRecentSearches, readRecentSearches } from '../lib/recent';
import { Card, Empty, ErrorBox, Loading, Pager, formatBytes } from '../ui';
import { PublicSummaryPanel } from '../PublicSummary';
import CollegePicker from '../CollegePicker';
import { LINK_FORM_META, linkFormLabel } from '../../../shared/link-form';
import { MATERIAL_TYPES, type MaterialListItem, type Paginated } from '../../../shared/types';
import { courseLabel } from '../../../shared/naming';

const PAGE_SIZE = 24;

export default function Search() {
  useDocumentTitle('找资料');
  const { user, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = params.get('type') ?? '';
  const college = params.get('college') ?? '';
  const form = params.get('form') ?? '';
  const sort = params.get('sort') ?? 'new';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [qInput, setQInput] = useState(q);
  const [collegeInput, setCollegeInput] = useState(college);
  const [recent, setRecent] = useState<string[]>(() => readRecentSearches());
  const reloaded = useRef(isReloadNavigation());

  useEffect(() => setQInput(q), [q]);
  useEffect(() => setCollegeInput(college), [college]);

  // 刷新页面后清空搜索词（SPA 内跳转不受影响）
  useEffect(() => {
    if (!reloaded.current) return;
    reloaded.current = false;
    if (!q) return;
    const next = new URLSearchParams(params);
    next.delete('q');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = useAsync<Paginated<MaterialListItem> | null>(
    () =>
      user
        ? api.get<Paginated<MaterialListItem>>(
            `/api/materials${qs({ q, type, college, form, sort, page, size: PAGE_SIZE })}`,
          )
        : Promise.resolve(null),
    [user?.id, q, type, college, form, sort, page],
  );

  function update(next: Record<string, string>) {
    const merged: Record<string, string> = { q, type, college, form, sort, page: String(page) };
    Object.assign(merged, next);
    for (const k of Object.keys(merged)) {
      if (!merged[k] || (k === 'page' && merged[k] === '1') || (k === 'sort' && merged[k] === 'new')) delete merged[k];
    }
    setParams(merged);
  }

  function runSearch(text: string, nextCollege = collegeInput) {
    const value = text.trim();
    if (!value) {
      update({ q: '', college: nextCollege.trim(), page: '1' });
      return;
    }
    setQInput(value);
    setRecent(addRecentSearch(value));
    update({ q: value, college: nextCollege.trim(), page: '1' });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    runSearch(qInput, collegeInput);
  }

  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>找资料</h1>
            <p className="sub">登录后可按资料名、学院、课程、教师、类型检索。</p>
          </div>
        </div>
        <PublicSummaryPanel />
      </>
    );
  }

  const hasFilter = Boolean(q || type || college || form);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>找资料</h1>
          <p className="sub">共 {data.data?.total ?? 0} 条资料</p>
        </div>
      </div>

      <Card className="filter-card">
        <form className="filter-bar" onSubmit={submit} style={{ marginBottom: 0 }}>
          <input
            className="input"
            style={{ flex: '1 1 260px' }}
            placeholder="资料名/学院"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            aria-label="关键词"
          />
          <CollegePicker
            value={collegeInput}
            onChange={setCollegeInput}
            onCommit={(value) => update({ college: value.trim(), page: '1' })}
            allowAll
            placeholder="全部学院"
            ariaLabel="学院"
          />
          <select className="input" value={sort} onChange={(e) => update({ sort: e.target.value, page: '1' })} aria-label="排序">
            <option value="new">最新</option>
            <option value="old">最早</option>
            <option value="downloads">下载量</option>
            <option value="likes">点赞量</option>
          </select>
          <button className="btn btn-primary" type="submit">
            搜索
          </button>
        </form>
        <div className="type-tabs" role="tablist" aria-label="资料类型">
          <button
            type="button"
            role="tab"
            aria-selected={!type}
            className={!type ? 'active' : ''}
            onClick={() => update({ type: '', page: '1' })}
          >
            全部
          </button>
          {MATERIAL_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={type === t.value}
              className={type === t.value ? 'active' : ''}
              onClick={() => update({ type: t.value, page: '1' })}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="form-tabs" role="group" aria-label="链接形式">
          <span className="tiny muted">链接形式</span>
          <button
            type="button"
            className={`chip ${!form ? 'active' : ''}`}
            aria-pressed={!form}
            onClick={() => update({ form: '', page: '1' })}
          >
            全部
          </button>
          {LINK_FORM_META.map((f) => (
            <button
              key={f.value}
              type="button"
              className={`chip ${form === f.value ? 'active' : ''}`}
              aria-pressed={form === f.value}
              title={f.hint}
              onClick={() => update({ form: f.value, page: '1' })}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      {!hasFilter && recent.length > 0 ? (
        <div className="search-discovery">
          <div className="search-chip-row">
            <span className="tiny muted">最近搜索</span>
            {recent.map((item) => (
              <button type="button" className="chip" key={item} onClick={() => runSearch(item)}>
                {item}
              </button>
            ))}
            <button
              type="button"
              className="link-btn small"
              onClick={() => {
                clearRecentSearches();
                setRecent([]);
              }}
            >
              清空
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-2">
        {data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : null}
        {data.loading ? (
          <Loading />
        ) : data.data && data.data.items.length > 0 ? (
          <>
            <div className="mat-grid">
              {data.data.items.map((item) => (
                <Link className="mat-card" to={`/m/${item.id}`} key={item.id}>
                  {item.preview_url ? <img className="mat-thumb" src={item.preview_url} alt="" /> : null}
                  <span className="mat-title">{item.title}</span>
                  <span className="mat-meta">
                    {courseLabel(item.course_code, item.course_name) ? (
                      <span>{courseLabel(item.course_code, item.course_name)}</span>
                    ) : null}
                    {item.college ? <span>{item.college}</span> : null}
                    {item.content_kind === 'github' && item.asset_size > 0 ? <span>{formatBytes(item.asset_size)}</span> : null}
                  </span>
                  <span className="mat-foot">
                    <span className="badge badge-lamp">
                      {MATERIAL_TYPES.find((x) => x.value === item.material_type)?.label ?? item.material_type}
                    </span>
                    {item.content_kind === 'link' ? (
                      <span className={`badge ${item.link_form === 'repo' ? 'badge-blue' : ''}`}>
                        {linkFormLabel(item.link_form)}
                      </span>
                    ) : null}
                    <span className="counts">
                      <span>♥ {item.like_count}</span>
                      <span>↓ {item.download_count}</span>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            <Pager page={page} size={PAGE_SIZE} total={data.data.total} onChange={(p) => update({ page: String(p) })} />
          </>
        ) : (
          <Empty
            title={hasFilter ? '没有匹配' : '还没有资料'}
            hint={hasFilter ? '换个关键词或筛选条件试试。' : '你可以成为第一个上传的人。'}
            action={
              <Link className="btn btn-primary" to="/submit">
                上传
              </Link>
            }
          />
        )}
      </div>
    </>
  );
}
