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
import { curatedAliasTerms } from '../../../shared/search-assist';
import { clearSearchAiKey, getSearchAiKey, screenSearchCandidates, setSearchAiKey } from '../lib/ai-search';
import {
  DEFAULT_SEARCH_AI_PROVIDER,
  MAX_AI_CANDIDATES,
  SEARCH_AI_PROVIDERS,
  SEARCH_AI_PROVIDER_LIST,
  selectAiCandidates,
  type AiCandidatesResponse,
  type SearchAiProviderId,
} from '../../../shared/ai-screening';

const PAGE_SIZE = 24;

interface RelatedResponse {
  items: MaterialListItem[];
  total: number;
  terms: { aliases: string[]; used: string[] };
  mode: 'none' | 'curated_aliases';
}

interface RelatedState {
  loading: boolean;
  items: MaterialListItem[];
  total: number;
  terms: { aliases: string[]; used: string[] } | null;
  mode: RelatedResponse['mode'];
  error: string | null;
}

const EMPTY_RELATED: RelatedState = { loading: false, items: [], total: 0, terms: null, mode: 'none', error: null };

interface AiScreenedItem {
  ref: string;
  item: MaterialListItem;
  reason: string;
}

interface AiScreenState {
  loading: boolean;
  done: boolean;
  items: AiScreenedItem[];
  total: number;
  scanned: number;
  error: string | null;
}

const EMPTY_AI_SCREEN: AiScreenState = { loading: false, done: false, items: [], total: 0, scanned: 0, error: null };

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
  const [aiKey, setAiKey] = useState(() => getSearchAiKey(DEFAULT_SEARCH_AI_PROVIDER));
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [related, setRelated] = useState<RelatedState>(EMPTY_RELATED);
  const [aiScreen, setAiScreen] = useState<AiScreenState>(EMPTY_AI_SCREEN);

  useEffect(() => setQInput(q), [q]);
  // 退出登录后清除仅存于浏览器内存的 key/扩展缓存，避免共用设备的下一位用户继承。
  useEffect(() => {
    if (!user) {
      clearSearchAiKey();
      setAiProvider(DEFAULT_SEARCH_AI_PROVIDER);
      setAiKey('');
      setAiKeyInput('');
      setAiEnabled(false);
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

  // 受控校园别名补充（纯规则，不调用 AI）：不阻塞也不修改上面的原词结果/分页。
  useEffect(() => {
    let cancelled = false;
    const query = q.trim();
    if (!user?.id || !query) {
      setRelated(EMPTY_RELATED);
      return;
    }
    const aliases = curatedAliasTerms(query);
    if (aliases.length === 0) {
      setRelated(EMPTY_RELATED);
      return;
    }
    setRelated({ ...EMPTY_RELATED, loading: true });
    void (async () => {
      try {
        const res = await api.post<RelatedResponse>('/api/materials/related', {
          q: query,
          type,
          form,
        });
        if (cancelled) return;
        setRelated({
          loading: false,
          items: res.items,
          total: res.total,
          terms: res.terms,
          mode: res.mode,
          error: null,
        });
      } catch (err) {
        if (cancelled) return;
        setRelated({
          ...EMPTY_RELATED,
          error: err instanceof Error ? err.message : '相近结果暂时无法加载',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, q, type, form]);

  // AI 智能筛选（BYOK）：Worker 只按硬筛选提供清洗后的公开候选；浏览器直接问所选通道的自带 Key 模型。
  useEffect(() => {
    let cancelled = false;
    const query = q.trim();
    if (!user?.id || !query || !aiEnabled || !aiKey) {
      setAiScreen(EMPTY_AI_SCREEN);
      return;
    }
    setAiScreen({ ...EMPTY_AI_SCREEN, loading: true });
    void (async () => {
      try {
        const res = await api.post<AiCandidatesResponse>('/api/materials/ai-candidates', {
          q: query,
          type,
          form,
        });
        if (cancelled) return;
        if (res.candidates.length === 0) {
          setAiScreen({ loading: false, done: true, items: [], total: res.total, scanned: res.scanned, error: null });
          return;
        }
        const matches = await screenSearchCandidates(
          query,
          res.candidates.map((c) => c.profile),
          { apiKey: aiKey, provider: aiProvider },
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
          scanned: res.scanned,
          error: null,
        });
      } catch (err) {
        if (cancelled) return;
        setAiScreen({
          ...EMPTY_AI_SCREEN,
          error: err instanceof Error ? err.message : 'AI 筛选暂不可用',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, q, type, form, aiEnabled, aiKey, aiProvider]);

  /** 切换通道：清除上一通道的内存 Key 并停用，避免把 Key 发错服务商。 */
  function chooseSearchAiProvider(next: SearchAiProviderId) {
    if (next === aiProvider) return;
    clearSearchAiKey();
    setAiProvider(next);
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(false);
    setAiScreen(EMPTY_AI_SCREEN);
    setAiNotice({
      text: `已切换到${SEARCH_AI_PROVIDERS[next].label}，请填写对应服务的 Key；上一通道的 Key 已从内存清除。`,
      ok: true,
    });
  }

  /** 把输入框里的 Key 存入本页内存并启用 AI；成功返回 true。 */
  function saveSearchAiKey(): boolean {
    const draft = aiKeyInput.trim();
    if (!draft) {
      if (aiKey) return true;
      setAiNotice({ text: `请先填写${aiProviderConfig.keyLabel}。`, ok: false });
      return false;
    }
    try {
      const saved = setSearchAiKey(draft, aiProvider);
      setAiKey(saved);
      setAiKeyInput('');
      setAiEnabled(true);
      setAiNotice({
        text: `Key 只保存在当前页面的内存中，仅用于${aiProviderConfig.label}；刷新、关闭、退出登录或切换通道后会清除。`,
        ok: true,
      });
      return true;
    } catch (err) {
      setAiNotice({ text: err instanceof Error ? err.message : 'Key 格式有误', ok: false });
      return false;
    }
  }

  function forgetSearchAiKey() {
    clearSearchAiKey();
    setAiKey('');
    setAiKeyInput('');
    setAiEnabled(false);
    setAiNotice({ text: '已清除内存中的 AI Key。', ok: true });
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
        <div style={{ borderTop: '1px solid var(--border, #e5e1d8)', marginTop: 10, paddingTop: 8 }}>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="link-btn small"
              aria-expanded={aiOpen}
              onClick={() => setAiOpen((v) => !v)}
            >
              {aiOpen ? '收起 AI 筛选设置' : 'AI 智能筛选（可选，用自己的 API）'}
            </button>
            {aiKey ? (
              <>
                <span className="badge badge-blue">{aiProviderConfig.label} · Key 仅在本次页面内存</span>
                <label className="check" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={aiEnabled}
                    onChange={(e) => setAiEnabled(e.target.checked)}
                  />
                  <span className="small">启用 AI 筛选</span>
                </label>
              </>
            ) : (
              <span className="tiny muted">
                {aiKeyInput.trim() ? '已填写；点击搜索会自动保存并启用 AI 筛选' : '未配置；原关键词搜索不受影响'}
              </span>
            )}
          </div>
          {aiOpen ? (
            <div className="notice mt-1" style={{ marginBottom: 0 }}>
              <div className="ai-channel-picker" role="radiogroup" aria-label="AI 筛选通道">
                <span className="tiny muted">选择 AI 通道</span>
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
                          <span className={`badge ${provider.id === 'siliconflow' ? 'badge-green' : 'badge-blue'}`}>
                            {provider.badge}
                          </span>
                        </span>
                        <span className="tiny muted">{provider.summary}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <p className="tiny mt-1">
                开启后，传灯先从<strong>已发布且符合你当前筛选条件</strong>的资料里取有限候选（标题、类型、课程、学院、标签和清洗截断后的简介片段），由浏览器直接发给<strong>下方选中的自带 Key AI 通道</strong>，让 AI 判断哪些真正符合你的找资料目标，并只把 AI 选中的目标列在下方。原词结果照常先显示、不受影响；AI 可能漏选或判断错误，结果不是语义相似度分数。
                传灯服务器不会收到或保存你的 Key；发给 AI 的只有公开元数据片段，不含资料原文、下载链接或提交者身份。Key 只保存在当前页面内存，刷新、关闭、退出登录或切换通道后会清除。
              </p>
              {aiProvider === 'siliconflow' ? (
                <p className="tiny mt-1">
                  <strong>免费通道（自带 Key）：</strong>使用硅基流动的免费模型 Qwen3-8B，仍需自行注册硅基流动并填写自己的 API Key；传灯不代付、不代转。免费模型清单、实名要求、额度和限流以硅基流动为准；小模型可能更慢、漏选或误判。
                </p>
              ) : null}
              {aiKey ? (
                <div className="row mt-1" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="tiny muted">
                    当前通道：{aiProviderConfig.label} · {aiProviderConfig.model}。结果仅本页短时缓存；每查询最多交 {MAX_AI_CANDIDATES} 条候选。
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={forgetSearchAiKey}>
                    清除 Key
                  </button>
                </div>
              ) : (
                <div className="row mt-1" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label htmlFor="search-ai-key" className="tiny">
                    {aiProviderConfig.keyLabel}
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
                    placeholder="sk-…（只放当前页面内存）"
                    style={{ flex: '1 1 240px', minWidth: 180 }}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={saveSearchAiKey}
                    disabled={!aiKeyInput.trim()}
                    title="仅保存在当前页面内存；刷新、关闭、退出登录或切换通道后清除"
                  >
                    保存并启用
                  </button>
                </div>
              )}
              {aiNotice ? (
                <p className={`tiny mt-1 ${aiNotice.ok ? 'muted' : 'text-danger'}`}>{aiNotice.text}</p>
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

      {q && (related.loading || related.mode !== 'none' || related.error) ? (
        <section className="mt-3" aria-label="受控别名补充结果" aria-live="polite">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>
                {related.loading
                  ? '正在查找受控别名…'
                  : related.mode === 'curated_aliases'
                    ? '受控别名补充结果'
                    : '受控别名补充暂不可用'}
              </h2>
              {!related.loading && related.mode === 'curated_aliases' ? (
                <p className="tiny muted">这些是按人工维护的常见简称/别名（如“高数”与“高等数学”）找到的其他公开条目，纯规则字面匹配、不调用 AI；原词结果仍在上面。</p>
              ) : null}
            </div>
          </div>
          {related.loading ? <Loading /> : null}
          {!related.loading && related.error ? (
            <div className="notice notice-warn" role="status">
              <p className="tiny">受控别名补充暂时无法加载：{related.error}。原词结果不受影响。</p>
            </div>
          ) : null}
          {!related.loading && related.terms && related.terms.used.length > 0 ? (
            <div className="search-chip-row" style={{ marginBottom: 8 }}>
              <span className="tiny muted">实际检索的受控别名</span>
              {related.terms.used.map((term) => (
                <span className="chip" key={term}>
                  {term}
                </span>
              ))}
            </div>
          ) : null}
          {!related.loading && related.items.length > 0 ? (
            <>
              <div className="mat-grid">
                {related.items.map((item) => (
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
              <p className="tiny muted mt-1">共有 {related.total} 条受控别名命中，最多展示 {related.items.length} 条。</p>
            </>
          ) : null}
          {!related.loading && !related.error && related.mode === 'curated_aliases' && related.items.length === 0 ? (
            <p className="tiny muted">受控别名暂时没有命中其他公开资料。</p>
          ) : null}
        </section>
      ) : null}

      {q && aiEnabled && aiKey ? (
        <section className="mt-3" aria-label="AI 筛选结果" aria-live="polite">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 style={{ fontSize: 18, margin: 0 }}>
                {aiScreen.loading
                  ? '正在用 AI 筛选资料…'
                  : aiScreen.error
                    ? 'AI 筛选暂不可用'
                    : `AI 筛选结果（${aiScreen.items.length} 条）`}
              </h2>
              {!aiScreen.loading && !aiScreen.error ? (
                <p className="tiny muted">
                  AI 从 {aiScreen.scanned} 条候选公开资料中判断出 {aiScreen.items.length} 条匹配；只依据标题、类型、课程、学院、标签和截断后的简介片段，可能漏选或判断错误，结果不是语义相似度分数，原词结果保持不变。
                  {aiScreen.total > aiScreen.scanned
                    ? ` 符合筛选条件的资料共 ${aiScreen.total} 条；候选过多，本次按词法相关度与较新资料取前 ${aiScreen.scanned} 条交给 AI。`
                    : ''}
                </p>
              ) : null}
            </div>
          </div>
          {aiScreen.loading ? <Loading /> : null}
          {!aiScreen.loading && aiScreen.error ? (
            <div className="notice notice-warn" role="status">
              <p className="tiny">AI 筛选暂不可用：{aiScreen.error}。原词结果不受影响；可以检查 Key、额度或服务商限流后重试，也可以切换通道或关闭 AI 筛选。</p>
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
                  <span className="mat-ai-reason">AI 判断依据：{reason || '模型未给出具体理由'}</span>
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
            <p className="tiny muted">AI 判断当前候选里没有足够匹配的公开资料。可以换个说法再搜，或查看上方原词结果。</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
