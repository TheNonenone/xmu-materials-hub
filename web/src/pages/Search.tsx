import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, qs } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { isReloadNavigation } from '../lib/navigation';
import { addRecentSearch, clearRecentSearches, readRecentSearches } from '../lib/recent';
import { Card, Empty, ErrorBox, Loading, Pager, ZoomableImage, formatBytes } from '../ui';
import { PublicSummaryPanel } from '../PublicSummary';
import { linkFormLabel } from '../../../shared/link-form';
import { MATERIAL_TYPES, type MaterialListItem, type Paginated } from '../../../shared/types';
import { courseLabel } from '../../../shared/naming';
import { collegeDisplay } from '../../../shared/colleges';
import {
  SEARCH_AI_PROVIDERS,
  type AiScreenCacheResponse,
  type AiScreenResult,
  type AiWorkerScreenResponse,
  type SearchAiProviderId,
} from '../../../shared/ai-screening';
import { aiScreenCacheKey, parseAiScreenScope, type AiScreenScope } from '../../../shared/ai-screen-cache';

const PAGE_SIZE = 24;

interface AiRunState {
  scopeKey: string;
  status: 'idle' | 'loading' | 'success' | 'error';
  entry: AiScreenResult | null;
  error: string | null;
  /** Worker 接口在并发下直接返回了别人刚写入的结果。 */
  fromCache: boolean;
}

const EMPTY_AI_RUN: AiRunState = { scopeKey: '', status: 'idle', entry: null, error: null, fromCache: false };

interface AiCacheState {
  scopeKey: string;
  status: 'loading' | 'ready';
  result: AiScreenResult | null;
}

type AiTab = 'original' | 'ai';

/** 结果产生日期固定按北京时间展示，与浏览器所在时区无关。 */
function formatGeneratedAt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const d = new Date((seconds + 8 * 60 * 60) * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export default function Search() {
  useDocumentTitle('找资料');
  const { user, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = params.get('type') ?? '';
  const form = params.get('form') ?? '';
  const sort = params.get('sort') ?? 'new';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [qInput, setQInput] = useState(q);
  const [recent, setRecent] = useState<string[]>(() => readRecentSearches());
  const reloaded = useRef(isReloadNavigation());
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const aiReady = aiEnabled;
  const aiScope = parseAiScreenScope({ q, type, form });
  const aiScopeKey = aiScope.q ? aiScreenCacheKey(aiScope) : '';
  const [aiTabState, setAiTabState] = useState<{ scopeKey: string; tab: AiTab }>({ scopeKey: '', tab: 'original' });
  const aiTab: AiTab = aiTabState.scopeKey === aiScopeKey ? aiTabState.tab : 'original';
  const [aiCache, setAiCache] = useState<AiCacheState>({ scopeKey: '', status: 'ready', result: null });
  const [aiRun, setAiRun] = useState<AiRunState>(EMPTY_AI_RUN);
  const aiRunSeq = useRef(0);
  const aiCacheReady = aiCache.scopeKey === aiScopeKey && aiCache.status === 'ready';
  const cachedAiResult = aiCacheReady ? aiCache.result : null;
  // 未启用/已停用 AI 时不再展示本次会话刚生成的“新结果”，但共享缓存里已有的此前结果仍可查看。
  const liveAi = aiRun.scopeKey === aiScopeKey && aiReady ? aiRun : EMPTY_AI_RUN;
  const aiLoading = liveAi.status === 'loading';
  const aiError = liveAi.status === 'error' ? liveAi.error : null;
  const aiResult: AiScreenResult | null = liveAi.status === 'success' && liveAi.entry ? liveAi.entry : cachedAiResult;
  const aiResultIsPrior = Boolean(aiResult) && (liveAi.status !== 'success' || liveAi.fromCache);
  const showAiTabs = Boolean(user && q && (aiReady || aiResult));

  function selectAiTab(tab: AiTab): void {
    setAiTabState({ scopeKey: aiScopeKey, tab });
  }

  useEffect(() => setQInput(q), [q]);
  // 退出登录后停用本次会话的 AI 状态，避免共用设备的下一位用户继承。
  useEffect(() => {
    if (!user) {
      setAiEnabled(false);
      setAiNotice(null);
      aiRunSeq.current += 1;
      setAiTabState({ scopeKey: '', tab: 'original' });
      setAiCache({ scopeKey: '', status: 'ready', result: null });
      setAiRun(EMPTY_AI_RUN);
    }
  }, [user]);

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
            `/api/materials${qs({ q, type, form, sort, page, size: PAGE_SIZE })}`,
          )
        : Promise.resolve(null),
    [user?.id, q, type, form, sort, page],
  );

  // 换查询/换账号即作废旧请求；迟到的模型结果不能写回新查询。
  useEffect(() => {
    aiRunSeq.current += 1;
    setAiRun({ scopeKey: aiScopeKey, status: 'idle', entry: null, error: null, fromCache: false });
    return () => {
      aiRunSeq.current += 1;
    };
  }, [aiScopeKey, user?.id]);

  // 每次搜索先查共享缓存：未启用 AI 的登录用户也能看到此前结果；缓存本身不含 Key，不消耗 AI 次数。
  useEffect(() => {
    const key = aiScopeKey;
    if (!user?.id || !aiScope.q) {
      setAiCache({ scopeKey: key, status: 'ready', result: null });
      return;
    }
    let cancelled = false;
    setAiCache({ scopeKey: key, status: 'loading', result: null });
    void (async () => {
      try {
        const res = await api.get<AiScreenCacheResponse>(
          `/api/materials/ai-screen/cache${qs({ q: aiScope.q, type: aiScope.type, form: aiScope.form })}`,
        );
        if (cancelled) return;
        setAiCache({ scopeKey: key, status: 'ready', result: res.result ?? null });
        // 命中此前结果时优先展示它，不自动消耗 AI 次数；是否重新筛选由用户决定。
        if (res.result) setAiTabState({ scopeKey: key, tab: 'ai' });
      } catch {
        if (cancelled) return;
        // 缓存查询失败按未命中处理，已启用 AI 时仍可正常实时筛选。
        setAiCache({ scopeKey: key, status: 'ready', result: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, aiScopeKey]);

  // 只有缓存未命中且 AI 已就绪才自动运行；命中时等用户点击“重新 AI 智筛”。
  useEffect(() => {
    if (!user?.id || !aiScope.q || !aiReady || !aiCacheReady || cachedAiResult) return;
    void runAiScreen(aiScope, aiScopeKey, false);
    return () => {
      aiRunSeq.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, aiScopeKey, aiReady, aiCacheReady, cachedAiResult]);

  /**
   * 实际运行一次 AI 智筛并回存共享缓存。
   * 两个通道都由同源 Worker 完成多路召回 + 精排：默认先用 Worker AI 免费通道，免费额度用完/不可用时再用魔搭备用通道。
   * refresh=true 时是用户主动重筛：带 refresh 绕过共享缓存，重新请求模型并覆盖旧结果。
   */
  async function runAiScreen(
    scope: AiScreenScope,
    key: string,
    refresh: boolean,
    options: { provider?: SearchAiProviderId } = {},
  ): Promise<void> {
    const seq = ++aiRunSeq.current;
    setAiRun({ scopeKey: key, status: 'loading', entry: null, error: null, fromCache: false });
    const providers: SearchAiProviderId[] = options.provider ? [options.provider] : ['worker-ai', 'modelscope'];
    let lastErrorMessage = 'AI 智筛暂不可用';
    let fallbackNotice: string | null = null;
    for (let index = 0; index < providers.length; index += 1) {
      const provider = providers[index]!;
      const body: Record<string, unknown> = { q: scope.q, type: scope.type, form: scope.form };
      if (refresh) body.refresh = true;
      try {
        const res = await api.post<AiWorkerScreenResponse>(
          provider === 'modelscope' ? '/api/materials/ai-screen/modelscope' : '/api/materials/ai-screen',
          body,
        );
        if (seq !== aiRunSeq.current) return;
        const entry: AiScreenResult = res;
        setAiRun({ scopeKey: key, status: 'success', entry, error: null, fromCache: res.cached === true });
        setAiCache({ scopeKey: key, status: 'ready', result: entry });
        if (provider === 'worker-ai') setAiNotice(null);
        else if (index > 0) setAiNotice(fallbackNotice ?? 'Worker AI 免费通道暂时不可用，已自动切换魔搭备用通道。');
        return;
      } catch (err) {
        if (seq !== aiRunSeq.current) return;
        const message = err instanceof Error ? err.message : 'AI 智筛暂不可用';
        if (provider === 'worker-ai') {
          // 429/RATE_LIMITED 表示免费次数或全站每日免费额度已用完；其它错误也回退，但提示措辞区分。
          fallbackNotice = err instanceof ApiError && err.status === 429
            ? 'Worker AI 免费额度已用完，已自动切换魔搭备用通道。'
            : 'Worker AI 免费通道暂时不可用，已自动切换魔搭备用通道。';
        } else {
          lastErrorMessage = message;
        }
      }
    }
    setAiNotice(null);
    setAiRun({ scopeKey: key, status: 'error', entry: null, error: lastErrorMessage, fromCache: false });
  }

  /** 用户明确决定重新筛选：未启用时先一键启用，再带 refresh 重跑（默认 Worker AI，免费额度用完或不可用再用魔搭）。 */
  function rerunAiScreen(): void {
    if (!aiScope.q || aiLoading) return;
    if (!aiReady) {
      setAiEnabled(true);
      setAiNotice(null);
    }
    void runAiScreen(aiScope, aiScopeKey, true);
  }

  /** 一键启用/停用：不再展开通道、Key 等具体配置；启用后缓存未命中会自动筛选。 */
  function toggleAiEnabled() {
    if (aiEnabled) {
      aiRunSeq.current += 1;
      setAiEnabled(false);
      setAiRun({ scopeKey: aiScopeKey, status: 'idle', entry: null, error: null, fromCache: false });
      setAiNotice(null);
    } else {
      setAiEnabled(true);
      setAiNotice(null);
    }
  }

  function update(next: Record<string, string>) {
    const merged: Record<string, string> = { q, type, form, sort, page: String(page) };
    Object.assign(merged, next);
    for (const k of Object.keys(merged)) {
      if (!merged[k] || (k === 'page' && merged[k] === '1') || (k === 'sort' && merged[k] === 'new')) delete merged[k];
    }
    setParams(merged);
  }

  function runSearch(text: string) {
    const value = text.trim();
    if (!value) {
      update({ q: '', page: '1' });
      return;
    }
    setQInput(value);
    setRecent(addRecentSearch(value));
    update({ q: value, page: '1' });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    runSearch(qInput);
  }

  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>找资料</h1>
            <p className="sub">登录后可按资料名、课程、教师、类型检索。</p>
          </div>
        </div>
        <PublicSummaryPanel />
      </>
    );
  }

  const hasFilter = Boolean(q || type || form);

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
            placeholder="资料名、课程、教师等"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            aria-label="关键词"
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
        <div className="ai-settings">
          <div className="ai-settings-row">
            <button
              type="button"
              className={`btn btn-sm ai-enable-btn ${aiEnabled ? 'btn-primary' : 'btn-ghost'}`}
              aria-pressed={aiEnabled}
              onClick={toggleAiEnabled}
            >
              {aiEnabled ? '已启用AI智筛' : '已关闭AI智筛'}
            </button>
          </div>
          {aiNotice ? (
            <p className="tiny muted ai-notice" role="status">{aiNotice}</p>
          ) : null}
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

      {showAiTabs ? (
        <div className="seg ai-result-tabs" role="group" aria-label="搜索结果视图">
          <button
            type="button"
            className={aiTab === 'original' ? 'active' : ''}
            aria-pressed={aiTab === 'original'}
            onClick={() => selectAiTab('original')}
          >
            原词搜索
          </button>
          <button
            type="button"
            className={aiTab === 'ai' ? 'active' : ''}
            aria-pressed={aiTab === 'ai'}
            onClick={() => selectAiTab('ai')}
          >
            AI智筛
          </button>
        </div>
      ) : null}

      {!showAiTabs || aiTab === 'original' ? (
      <div className="mt-2">
        {q ? (
          <p className="tiny muted" style={{ marginBottom: 6 }}>
            原词结果{typeof data.data?.total === 'number' ? ` · 共 ${data.data.total} 条` : ''}
          </p>
        ) : null}
        {data.error ? <ErrorBox error={data.error} onRetry={data.reload} /> : null}
        {data.loading ? (
          <Loading />
        ) : data.data && data.data.items.length > 0 ? (
          <>
            <div className="mat-grid">
              {data.data.items.map((item) => (
                <div className="mat-card" key={item.id}>
                  {item.preview_url ? (
                    <ZoomableImage
                      src={item.preview_url}
                      alt=""
                      title={item.title}
                      className="mat-thumb-btn"
                      imgClassName="mat-thumb"
                    />
                  ) : null}
                  <Link className="mat-title mat-card-hit" to={`/m/${item.id}`}>{item.title}</Link>
                  <span className="mat-meta">
                    {courseLabel(item.course_code, item.course_name) ? (
                      <span>{courseLabel(item.course_code, item.course_name)}</span>
                    ) : null}
                    {collegeDisplay(item) ? <span>{collegeDisplay(item)}</span> : null}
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
                </div>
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
      ) : null}

      {showAiTabs && aiTab === 'ai' ? (
        <section className="mt-2 ai-result-panel" aria-label="AI 智筛结果" aria-live="polite">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>
                {aiLoading
                  ? 'AI 正在精排…'
                  : aiResult
                    ? `AI 智筛结果（${aiResult.items.length} 条）`
                    : 'AI 智筛暂不可用'}
              </h2>
              {!aiLoading && aiResult ? (
                <>
                  <p className="tiny muted ai-result-generated">
                    {aiResultIsPrior ? <span className="badge badge-lamp">此前结果</span> : null}
                    {aiResultIsPrior ? ' ' : ''}
                    {formatGeneratedAt(aiResult.generated_at) ? (
                      <>
                        结果生成于 <strong className="ai-result-time">{formatGeneratedAt(aiResult.generated_at)}</strong>
                      </>
                    ) : (
                      '结果来自共享缓存'
                    )}
                    {' · '}
                    {SEARCH_AI_PROVIDERS[aiResult.provider]?.label ?? aiResult.provider}
                  </p>
                </>
              ) : null}
            </div>
            {!aiLoading && aiResult ? (
              <button type="button" className="btn btn-ghost btn-sm ai-rerun-btn" onClick={rerunAiScreen}>
                重新 AI 智筛
              </button>
            ) : null}
          </div>
          {aiLoading ? <Loading /> : null}
          {!aiLoading && aiError ? (
            <div className="notice notice-warn" role="status">
              <p className="tiny">
                {aiResult
                  ? `重新筛选未成功：${aiError}。已保留此前结果。`
                  : `AI 智筛暂不可用：${aiError}。原词搜索不受影响。`}
              </p>
              {!aiResult ? (
                <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={rerunAiScreen}>
                  重新 AI 智筛
                </button>
              ) : null}
            </div>
          ) : null}
          {!aiLoading && aiResult && aiResult.items.length > 0 ? (
            <div className="mat-grid">
              {aiResult.items.map(({ ref, item, reason }) => (
                <div className="mat-card" key={ref}>
                  {item.preview_url ? (
                    <ZoomableImage
                      src={item.preview_url}
                      alt=""
                      title={item.title}
                      className="mat-thumb-btn"
                      imgClassName="mat-thumb"
                    />
                  ) : null}
                  <Link className="mat-title mat-card-hit" to={`/m/${item.id}`}>{item.title}</Link>
                  <span className="mat-meta">
                    {courseLabel(item.course_code, item.course_name) ? (
                      <span>{courseLabel(item.course_code, item.course_name)}</span>
                    ) : null}
                    {collegeDisplay(item) ? <span>{collegeDisplay(item)}</span> : null}
                    {item.content_kind === 'github' && item.asset_size > 0 ? <span>{formatBytes(item.asset_size)}</span> : null}
                  </span>
                  <span className="mat-ai-reason">依据：{reason || '模型未给出具体理由'}</span>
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
                </div>
              ))}
            </div>
          ) : null}
          {!aiLoading && !aiError && aiResult && aiResult.items.length === 0 ? (
            <p className="tiny muted">AI 暂未筛出匹配资料，可切换到「原词搜索」查看。</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
