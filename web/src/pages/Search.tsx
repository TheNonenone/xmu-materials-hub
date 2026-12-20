import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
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
import { clearSearchAiKey, getSearchAiKey, screenSearchCandidates, setSearchAiKey } from '../lib/ai-search';
import {
  DEFAULT_SEARCH_AI_PROVIDER,
  SEARCH_AI_PROVIDERS,
  SEARCH_AI_PROVIDER_LIST,
  selectAiCandidates,
  type AiCandidatesResponse,
  type AiScreenCacheResponse,
  type AiScreenCacheSaveResponse,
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
  const [aiOpen, setAiOpen] = useState(false);
  const [aiProvider, setAiProvider] = useState<SearchAiProviderId>(DEFAULT_SEARCH_AI_PROVIDER);
  const aiProviderConfig = SEARCH_AI_PROVIDERS[aiProvider];
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [aiKey, setAiKey] = useState(() => getSearchAiKey());
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const aiReady = aiEnabled && (!aiProviderConfig.requiresKey || Boolean(aiKey));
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
  // 退出登录后清除仅存于浏览器内存的 key/扩展缓存，避免共用设备的下一位用户继承。
  useEffect(() => {
    if (!user) {
      clearSearchAiKey();
      setAiProvider(DEFAULT_SEARCH_AI_PROVIDER);
      setAiKey('');
      setAiKeyInput('');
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
  }, [user?.id, aiScopeKey, aiReady, aiCacheReady, cachedAiResult, aiProvider, aiKey]);

  /**
   * 实际运行一次 AI 智筛并回存共享缓存。
   * DeepSeek 主通道由浏览器直连自家模型；Worker AI 免费通道由同源 Worker 多路召回 + 精排。
   * refresh=true 时是用户主动重筛：Worker 带 refresh 绕过缓存，DeepSeek 绕过本页内存缓存并重新请求模型。
   */
  async function runAiScreen(
    scope: AiScreenScope,
    key: string,
    refresh: boolean,
    options: { provider?: SearchAiProviderId; apiKey?: string } = {},
  ): Promise<void> {
    const provider = options.provider ?? aiProvider;
    const apiKey = options.apiKey ?? aiKey;
    const seq = ++aiRunSeq.current;
    setAiRun({ scopeKey: key, status: 'loading', entry: null, error: null, fromCache: false });
    try {
      if (provider === 'worker-ai') {
        const body: Record<string, unknown> = { q: scope.q, type: scope.type, form: scope.form };
        if (refresh) body.refresh = true;
        const res = await api.post<AiWorkerScreenResponse>('/api/materials/ai-screen', body);
        if (seq !== aiRunSeq.current) return;
        const entry: AiScreenResult = res;
        setAiRun({ scopeKey: key, status: 'success', entry, error: null, fromCache: res.cached === true });
        setAiCache({ scopeKey: key, status: 'ready', result: entry });
        return;
      }
      if (!apiKey) throw new Error('还没有填写自己的 AI API Key');
      const res = await api.post<AiCandidatesResponse>('/api/materials/ai-candidates', {
        q: scope.q,
        type: scope.type,
        form: scope.form,
      });
      if (seq !== aiRunSeq.current) return;
      let entry: AiScreenResult;
      if (res.candidates.length === 0) {
        entry = {
          items: [],
          total: res.total,
          eligible: res.eligible,
          recalled: 0,
          limit: res.limit,
          model: SEARCH_AI_PROVIDERS.deepseek.model,
          mode: 'ai_screening',
          provider: 'deepseek',
          generated_at: Math.floor(Date.now() / 1000),
        };
      } else {
        const matches = await screenSearchCandidates(
          scope.q,
          res.candidates.map((c) => c.profile),
          { apiKey, bypassCache: refresh },
        );
        if (seq !== aiRunSeq.current) return;
        const selected = selectAiCandidates(
          res.candidates.map((c) => ({ ref: c.ref, item: c.item })),
          matches,
        );
        entry = {
          items: selected.map(({ candidate, reason }) => ({ ref: candidate.ref, item: candidate.item, reason })),
          total: res.total,
          eligible: res.eligible,
          recalled: res.candidates.length,
          limit: res.limit,
          model: SEARCH_AI_PROVIDERS.deepseek.model,
          mode: 'ai_screening',
          provider: 'deepseek',
          generated_at: Math.floor(Date.now() / 1000),
        };
      }
      if (seq !== aiRunSeq.current) return;
      // 成功（包括合法空结果）才回存；只交 id/理由/计数，不交 Key 或资料快照。
      try {
        const saved = await api.post<AiScreenCacheSaveResponse>('/api/materials/ai-screen/cache', {
          q: scope.q,
          type: scope.type,
          form: scope.form,
          items: entry.items.map(({ item, reason }) => ({ id: item.id, reason })),
          total: entry.total,
          eligible: entry.eligible,
          recalled: entry.recalled,
        });
        if (seq !== aiRunSeq.current) return;
        if (saved?.result) entry = saved.result;
      } catch {
        // 共享缓存写入失败不妨碍本次结果展示；刷新后可能只能重新筛选。
        if (seq !== aiRunSeq.current) return;
      }
      setAiRun({ scopeKey: key, status: 'success', entry, error: null, fromCache: false });
      setAiCache({ scopeKey: key, status: 'ready', result: entry });
    } catch (err) {
      if (seq !== aiRunSeq.current) return;
      setAiRun({
        scopeKey: key,
        status: 'error',
        entry: null,
        error: err instanceof Error ? err.message : 'AI 智筛暂不可用',
        fromCache: false,
      });
    }
  }

  /** 用户明确决定重新筛选：按当前通道重跑；未启用时尝试直接启用当前通道，缺 Key 则展开设置。 */
  function rerunAiScreen(): void {
    if (!aiScope.q || aiLoading) return;
    if (aiReady) {
      void runAiScreen(aiScope, aiScopeKey, true);
      return;
    }
    if (aiProvider === 'worker-ai') {
      setAiEnabled(true);
      setAiNotice('Worker AI 免费通道已启用，正在重新筛选。');
      void runAiScreen(aiScope, aiScopeKey, true, { provider: 'worker-ai' });
      return;
    }
    if (aiKey) {
      setAiEnabled(true);
      void runAiScreen(aiScope, aiScopeKey, true, { provider: 'deepseek', apiKey: aiKey });
      return;
    }
    const draft = aiKeyInput.trim();
    if (draft) {
      try {
        const saved = setSearchAiKey(draft);
        setAiKey(saved);
        setAiKeyInput('');
        setAiEnabled(true);
        setAiNotice('Key 仅保存在本页内存，刷新、退出登录或切换通道后清除。');
        void runAiScreen(aiScope, aiScopeKey, true, { provider: 'deepseek', apiKey: saved });
      } catch (err) {
        setAiOpen(true);
        setAiNotice(err instanceof Error ? err.message : 'Key 格式有误');
      }
      return;
    }
    setAiOpen(true);
    setAiNotice('重新筛选需先启用 AI：填写 DeepSeek API Key，或切换到 Worker AI 免费通道。');
  }

  /** 切换通道：清除仅存本页的 DeepSeek Key 与本次运行态；共享缓存仍可查看。 */
  function chooseSearchAiProvider(next: SearchAiProviderId) {
    if (next === aiProvider) return;
    aiRunSeq.current += 1;
    clearSearchAiKey();
    setAiProvider(next);
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(next === 'worker-ai');
    setAiRun({ scopeKey: aiScopeKey, status: 'idle', entry: null, error: null, fromCache: false });
    setAiTabState({ scopeKey: aiScopeKey, tab: cachedAiResult ? 'ai' : 'original' });
    setAiNotice(next === 'worker-ai'
      ? 'Worker AI 免费通道已启用，无需 Key。'
      : '已切换到 DeepSeek 官方，请填写自己的 API Key。');
  }

  /** 把输入框里的 Key 存入本页内存并启用 AI；成功返回 true。 */
  function saveSearchAiKey(): boolean {
    const draft = aiKeyInput.trim();
    if (!draft) {
      if (aiKey) return true;
      setAiNotice('请先填写 DeepSeek API Key。');
      return false;
    }
    try {
      const saved = setSearchAiKey(draft);
      setAiKey(saved);
      setAiKeyInput('');
      setAiEnabled(true);
      setAiNotice('Key 仅保存在本页内存，刷新、退出登录或切换通道后清除。');
      return true;
    } catch (err) {
      setAiNotice(err instanceof Error ? err.message : 'Key 格式有误');
      return false;
    }
  }

  function forgetSearchAiKey() {
    aiRunSeq.current += 1;
    clearSearchAiKey();
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(false);
    setAiRun({ scopeKey: aiScopeKey, status: 'idle', entry: null, error: null, fromCache: false });
    setAiNotice('已清除 Key。');
  }

  function toggleAiEnabled(checked: boolean) {
    if (!checked) {
      aiRunSeq.current += 1;
      setAiRun({ scopeKey: aiScopeKey, status: 'idle', entry: null, error: null, fromCache: false });
    }
    setAiEnabled(checked);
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
    // 用户填了 Key 后直接点“搜索”/按回车时自动保存并启用，不再要求先找到保存按钮。
    if (aiKeyInput.trim()) saveSearchAiKey();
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
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="link-btn small"
              aria-expanded={aiOpen}
              onClick={() => setAiOpen((v) => !v)}
            >
              {aiOpen ? '收起 AI 智筛设置' : 'AI 智筛设置'}
            </button>
            {aiProvider === 'worker-ai' ? (
              <>
                <span className="badge badge-green">Worker AI · 免费</span>
                <label className="check" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={aiEnabled}
                    onChange={(e) => toggleAiEnabled(e.target.checked)}
                  />
                  <span className="small">启用 AI 智筛</span>
                </label>
              </>
            ) : aiKey ? (
              <>
                <span className="badge badge-blue">DeepSeek 官方 · Key 仅本页内存</span>
                <label className="check" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={aiEnabled}
                    onChange={(e) => toggleAiEnabled(e.target.checked)}
                  />
                  <span className="small">启用 AI 智筛</span>
                </label>
              </>
            ) : (
              <span className="tiny muted">
                {aiKeyInput.trim() ? '已填写，搜索时自动启用' : '未配置'}
              </span>
            )}
          </div>
          {aiOpen ? (
            <div className="notice mt-1" style={{ marginBottom: 0 }}>
              <div className="ai-channel-picker" role="radiogroup" aria-label="AI 筛选通道">
                <span className="tiny muted">通道</span>
                <div className="ai-channel-options">
                  {SEARCH_AI_PROVIDER_LIST.map((provider) => (
                    <label
                      key={provider.id}
                      className={`ai-channel-choice${aiProvider === provider.id ? ' active' : ''}`}
                    >
                      <input
                        type="radio"
                        name="search-ai-channel"
                        value={provider.id}
                        checked={aiProvider === provider.id}
                        onChange={() => chooseSearchAiProvider(provider.id)}
                      />
                      <span className="ai-channel-copy">
                        <span className="ai-channel-name">
                          {provider.label}
                          <span className={`badge ${provider.requiresKey ? 'badge-blue' : 'badge-green'}`}>
                            {provider.badge}
                          </span>
                        </span>
                        <span className="tiny muted">{provider.summary}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              {aiProvider === 'worker-ai' ? (
                <p className="tiny mt-1">
                  使用站点 Cloudflare Workers AI 免费额度，无需 Key；每日额度有限，用完自动停用。仅发送公开资料画像，不含原文、下载链接或提交者信息。
                </p>
              ) : (
                <>
                  <p className="tiny mt-1">
                    浏览器直连 DeepSeek 官方，Key 只存本页内存，不发给传灯；仅发送公开资料画像，不含原文、下载链接或提交者信息。
                  </p>
                  {aiKey ? (
                    <div className="row mt-1" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="tiny muted">DeepSeek 官方 · deepseek-flash</span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={forgetSearchAiKey}>
                        清除 Key
                      </button>
                    </div>
                  ) : (
                    <div className="row mt-1" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <label htmlFor="search-ai-key" className="tiny">
                        DeepSeek API Key
                      </label>
                      <input
                        id="search-ai-key"
                        className="input"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        value={aiKeyInput}
                        onChange={(e) => setAiKeyInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveSearchAiKey();
                          }
                        }}
                        placeholder="sk-…（仅本页内存）"
                        style={{ flex: '1 1 240px', minWidth: 180 }}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={saveSearchAiKey}
                        disabled={!aiKeyInput.trim()}
                      >
                        保存并启用
                      </button>
                    </div>
                  )}
                </>
              )}
              {aiNotice ? (
                <p className="tiny mt-1 muted">{aiNotice}</p>
              ) : null}
            </div>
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
                    {formatGeneratedAt(aiResult.generated_at)
                      ? `结果生成于 ${formatGeneratedAt(aiResult.generated_at)}（北京时间）`
                      : '结果来自共享缓存'}
                    {' · '}
                    {SEARCH_AI_PROVIDERS[aiResult.provider]?.label ?? aiResult.provider}
                  </p>
                  <p className="tiny muted">从 {aiResult.recalled} 条候选中筛出 {aiResult.items.length} 条，可能漏选或误判。</p>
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
