import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useDocumentTitle, useAsync } from '../lib/hooks';
import { Card, Empty, ErrorBox, Loading } from '../ui';
import { MATERIAL_TYPES, type MaterialType, type RankingResponse } from '../../../shared/types';
import { courseLabel } from '../../../shared/naming';

export default function Rank() {
  useDocumentTitle('榜单');
  const [params, setParams] = useSearchParams();
  const metric = params.get('metric') === 'likes' ? 'likes' : 'downloads';
  const scope = params.get('scope') === 'college' ? 'college' : 'all';
  const type = (MATERIAL_TYPES.some((t) => t.value === params.get('type'))
    ? params.get('type')
    : 'lecture_notes') as MaterialType;
  const college = params.get('college') ?? '';

  const { data, error, loading, reload } = useAsync<RankingResponse>(
    () => api.get<RankingResponse>(`/api/rankings${qs({ metric, scope, type, college })}`),
    [metric, scope, type, college],
  );

  function set(next: Record<string, string>) {
    const merged: Record<string, string> = { metric, scope, type, college };
    Object.assign(merged, next);
    for (const k of Object.keys(merged)) {
      if (
        !merged[k] ||
        (k === 'metric' && merged[k] === 'downloads') ||
        (k === 'scope' && merged[k] === 'all') ||
        (k === 'type' && merged[k] === 'lecture_notes') ||
        (k === 'college' && merged.scope !== 'college')
      ) {
        delete merged[k];
      }
    }
    setParams(merged);
  }

  // 没指定分类且默认的「笔记」为空时，自动落到第一个有数据的分类
  useEffect(() => {
    if (!data?.type_counts || params.get('type')) return;
    if ((data.type_counts[type] ?? 0) > 0) return;
    const first = MATERIAL_TYPES.find((t) => (data.type_counts[t.value] ?? 0) > 0);
    if (first) set({ type: first.value });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, params]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>榜单</h1>
        </div>
      </div>

      <div className="rank-head">
        <div className="seg">
          {MATERIAL_TYPES.map((t) => {
            const count = data?.type_counts?.[t.value] ?? 0;
            return (
              <button
                key={t.value}
                className={type === t.value ? 'active' : ''}
                onClick={() => set({ type: t.value })}
              >
                {t.label}
                {count > 0 ? <span className="rank-tab-count">{count}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="seg">
          <button className={metric === 'downloads' ? 'active' : ''} onClick={() => set({ metric: 'downloads' })}>
            下载榜
          </button>
          <button className={metric === 'likes' ? 'active' : ''} onClick={() => set({ metric: 'likes' })}>
            点赞榜
          </button>
        </div>
        <div className="seg">
          <button className={scope === 'all' ? 'active' : ''} onClick={() => set({ scope: 'all', college: '' })}>
            总榜
          </button>
          <button
            className={scope === 'college' ? 'active' : ''}
            onClick={() => set({ scope: 'college', college: college || data?.colleges[0]?.college || '' })}
          >
            院榜
          </button>
        </div>
        {scope === 'college' ? (
          <select
            className="input"
            style={{ width: 200 }}
            value={college}
            onChange={(e) => set({ scope: 'college', college: e.target.value })}
            aria-label="学院"
          >
            <option value="">全部学院</option>
            {(data?.colleges ?? []).map((c) => (
              <option key={c.college} value={c.college}>
                {c.college}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !data || data.items.length === 0 ? (
        <Empty title="这个榜还是空的" hint="换个类型，或者去上传第一份。" />
      ) : (
        <div className="detail-grid">
          <div className="rank-list">
            {data.items.map((item, i) => (
              <Link className="rank-item" to={`/m/${item.id}`} key={item.id}>
                <span className={`rank-num ${i < 3 ? 'top' : ''}`}>{i + 1}</span>
                {item.preview_url ? (
                  <img
                    src={item.preview_url}
                    alt=""
                    style={{ width: 64, height: 42, objectFit: 'cover', borderRadius: 6 }}
                  />
                ) : null}
                <span className="rank-main">
                  <b>{item.title}</b>
                  <span>
                    {[courseLabel(item.course_code, item.course_name), item.college].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="counts">
                  <span>♥ {item.like_count}</span>
                  <span>↓ {item.download_count}</span>
                </span>
              </Link>
            ))}
          </div>

          <Card>
            <h2 style={{ fontSize: 16, marginBottom: 8 }}>院榜</h2>
            <p className="tiny muted">按{metric === 'likes' ? '点赞' : '下载'}总量排序</p>
            <div className="college-list mt-2">
              <button className={scope === 'all' ? 'active' : ''} onClick={() => set({ scope: 'all', college: '' })}>
                <span>全部学院</span>
                <span>{data.items.reduce((n, x) => n + (metric === 'likes' ? x.like_count : x.download_count), 0)}</span>
              </button>
              {data.colleges.map((c) => (
                <button
                  key={c.college}
                  className={scope === 'college' && college === c.college ? 'active' : ''}
                  onClick={() => set({ scope: 'college', college: c.college })}
                >
                  <span>{c.college}</span>
                  <span>{c.total}</span>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
