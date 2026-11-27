import { Link, useLocation } from 'react-router-dom';
import { api } from './api';
import { useAsync } from './lib/hooks';
import { Card, ErrorBox, Loading } from './ui';
import { MATERIAL_TYPES, type PublicSummary } from '../../shared/types';

/**
 * 游客可见的聚合摘要（方案 B）：课程 + 类型 + 数量。
 * 只显示统计，不显示任何标题、链接或提交者。
 */
export function PublicSummaryPanel() {
  const location = useLocation();
  const { data, error, loading, reload } = useAsync<PublicSummary>(
    () => api.get<PublicSummary>('/api/public/summary'),
    [],
  );
  const loginTo = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;

  if (loading) return <Loading label="正在读取站点概况" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <Card>
      <div className="row-between">
        <div>
          <h2 style={{ fontSize: 19 }}>站内已收录 {data.total} 份资料</h2>
          <p className="small muted mt-1">
            登录可以看到具体条目、跳转下载
          </p>
        </div>
      </div>

      <div className="grid grid-4 mt-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 10 }}>
        {MATERIAL_TYPES.map((t) => {
          const count = data.types.find((x) => x.material_type === t.value)?.count ?? 0;
          return (
            <div key={t.value} className="stat-card">
              <b>{count}</b>
              <span>{t.label}</span>
            </div>
          );
        })}
      </div>

      
    </Card>
  );
}
