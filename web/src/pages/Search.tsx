import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { isReloadNavigation } from '../lib/navigation';
import { addRecentSearch, clearRecentSearches, readRecentSearches } from '../lib/recent';
import { Card, Empty, ErrorBox, Loading, Pager, ZoomableImage, formatBytes } from '../ui';
import { PublicSummaryPanel } from '../PublicSummary';
import { LINK_FORM_META, linkFormLabel } from '../../../shared/link-form';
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
  type AiScreenedItem,
  type AiWorkerScreenResponse,
  type SearchAiProviderId,
} from '../../../shared/ai-screening';

const PAGE_SIZE = 24;

interface AiScreenState {
  loading: boolean;
  done: boolean;
  items: AiScreenedItem[];
  total: number;
  recalled: number;
  error: string | null;
}

const EMPTY_AI_SCREEN: AiScreenState = { loading: false, done: false, items: [], total: 0, recalled: 0, error: null };

type AiTab = 'original' | 'ai';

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
  const [aiTab, setAiTab] = useState<AiTab>('original');
  const [aiScreen, setAiScreen] = useState<AiScreenState>(EMPTY_AI_SCREEN);
  const aiReady = aiEnabled && (!aiProviderConfig.requiresKey || Boolean(aiKey));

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
      setAiTab('original');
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

  // AI 智筛：DeepSeek 主通道由浏览器直连；Worker AI 免费通道由同源 Worker 做多路召回 + 精排。
  useEffect(() => {
    let cancelled = false;
    const query = q.trim();
    if (!user?.id || !query || !aiReady) {
      setAiScreen(EMPTY_AI_SCREEN);
      return;
    }
    setAiScreen({ ...EMPTY_AI_SCREEN, loading: true });
    void (async () => {
      try {
        if (aiProvider === 'worker-ai') {
          const res = await api.post<AiWorkerScreenResponse>('/api/materials/ai-screen', {
            q: query,
            type,
            form,
          });
          if (cancelled) return;
          setAiScreen({
            loading: false,
            done: true,
            items: res.items,
            total: res.total,
            recalled: res.recalled,
            error: null,
          });
          return;
        }
        const res = await api.post<AiCandidatesResponse>('/api/materials/ai-candidates', {
          q: query,
          type,
          form,
        });
        if (cancelled) return;
        if (res.candidates.length === 0) {
          setAiScreen({ loading: false, done: true, items: [], total: res.total, recalled: 0, error: null });
          return;
        }
        const matches = await screenSearchCandidates(
          query,
          res.candidates.map((c) => c.profile),
          { apiKey: aiKey },
        );
        if (cancelled) return;
        const selected = selectAiCandidates(
          res.candidates.map((c) => ({ ref: c.ref, item: c.item })),
          matches,
        );
        setAiScreen({
          loading: false,
          done: true,
          items: selected.map(({ candidate, reason }) => ({ ref: candidate.ref, item: candidate.item, reason })),
          total: res.total,
          recalled: res.candidates.length,
          error: null,
        });
      } catch (err) {
        if (cancelled) return;
        setAiScreen({
          ...EMPTY_AI_SCREEN,
          error: err instanceof Error ? err.message : 'AI 智筛暂不可用',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, q, type, form, aiReady, aiKey, aiProvider]);

  useEffect(() => {
    if (!aiReady) setAiTab('original');
  }, [aiReady]);

  /** 切换通道：清除 DeepSeek 内存 Key 与旧结果；切到 Worker AI 时直接启用免费通道。 */
  function chooseSearchAiProvider(next: SearchAiProviderId) {
    if (next === aiProvider) return;
    clearSearchAiKey();
    setAiProvider(next);
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(next === 'worker-ai');
    setAiScreen(EMPTY_AI_SCREEN);
    setAiTab('original');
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
    clearSearchAiKey();
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(false);
    setAiNotice('已清除 Key。');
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
                    onChange={(e) => setAiEnabled(e.target.checked)}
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
                    onChange={(e) => setAiEnabled(e.target.checked)}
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

      {q && aiReady ? (
        <div className="seg ai-result-tabs" role="group" aria-label="搜索结果视图">
          <button
            type="button"
            className={aiTab === 'original' ? 'active' : ''}
            aria-pressed={aiTab === 'original'}
            onClick={() => setAiTab('original')}
          >
            原词搜索
          </button>
          <button
            type="button"
            className={aiTab === 'ai' ? 'active' : ''}
            aria-pressed={aiTab === 'ai'}
            onClick={() => setAiTab('ai')}
          >
            AI智筛
          </button>
        </div>
      ) : null}

      {!aiReady || aiTab === 'original' ? (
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

      {q && aiReady && aiTab === 'ai' ? (
        <section className="mt-2 ai-result-panel" aria-label="AI 智筛结果" aria-live="polite">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>
                {aiScreen.loading
                  ? 'AI 正在精排…'
                  : aiScreen.error
                    ? 'AI 智筛暂不可用'
                    : `AI 智筛结果（${aiScreen.items.length} 条）`}
              </h2>
              {!aiScreen.loading && !aiScreen.error ? (
                <p className="tiny muted">从 {aiScreen.recalled} 条候选中筛出 {aiScreen.items.length} 条，可能漏选或误判。</p>
              ) : null}
            </div>
          </div>
          {aiScreen.loading ? <Loading /> : null}
          {!aiScreen.loading && aiScreen.error ? (
            <div className="notice notice-warn" role="status">
              <p className="tiny">AI 智筛暂不可用：{aiScreen.error}。原词搜索不受影响。</p>
            </div>
          ) : null}
          {!aiScreen.loading && !aiScreen.error && aiScreen.items.length > 0 ? (
            <div className="mat-grid">
              {aiScreen.items.map(({ ref, item, reason }) => (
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
          {!aiScreen.loading && !aiScreen.error && aiScreen.done && aiScreen.items.length === 0 ? (
            <p className="tiny muted">AI 暂未筛出匹配资料，可切换到「原词搜索」查看。</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
