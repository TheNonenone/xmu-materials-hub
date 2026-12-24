// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../web/src/App';
import { AuthProvider } from '../web/src/auth';
import { setPendingPrefill } from '../web/src/lib/uploader-prefill';
import { clearSearchAiKey } from '../web/src/lib/ai-search';

const user = {
  id: 'u1',
  edu_email: 'dev.admin@stu.xmu.edu.cn',
  github_login: 'chuandeng-admin',
  display_name: '站长',
  avatar: null,
  role: 'admin',
  status: 'active',
  is_owner: true,
  probation: false,
  has_password: true,
  created_at: 1760000000,
  last_login_at: 1760000000,
};

let sessionUser: typeof user | null = { ...user };
let quizQuestions: { id: string; question: string; options: string[] }[] = [];
let adminSubmissions: unknown[] = [];
let announcement: { title: string; body: string; updated_at: number } | null = null;
let materialOverride: typeof material | null = null;
let listPreviewUrl: string | null = null;

const summary = {
  total: 6,
  courses: [{ code: 'math101', name: '高等数学 A', count: 3 }],
  types: [{ material_type: 'lecture_notes', count: 4 }],
  generated_at: 1760000000,
};

const material = {
  id: 'm1',
  title: '高数 A 期末复习提纲',
  course_code: 'math101',
  course_name: '高等数学 A',
  teacher: null,
  material_type: 'lecture_notes',
  asset_size: 1258291,
  published_at: 1760000000,
  tags: ['期末'],
  status: 'published',
  submitter_github: 'student-demo',
  teacher_authorized: false,
  source_type: 'self_authored',
  description: '按章节整理',
  download_url: 'https://github.com/demo/xmu-materials/releases/tag/math101-2026f-notes-v1',
  source_url: 'https://github.com/demo/xmu-materials/releases/tag/math101-2026f-notes-v1',
  evidence_url: null,
  repo_owner: 'demo',
  repo_name: 'xmu-materials',
  tag: 'math101-2026f-notes-v1',
  asset_name: 'math101-2026f-notes-final-review.pdf',
  sha256: 'a'.repeat(64),
  quoted_sources: null,
  created_at: 1760000000,
  updated_at: 1760000000,
  is_mine: false,
  submitter_name: '小林',
  submitter_avatar: null,
  content_kind: 'github',
  link_form: 'release',
  college: '数学科学学院',
  department: null,
  preview_url: null,
  download_count: 5,
  like_count: 3,
  liked_by_me: false,
};

const auditFixture = [
  {
    id: 1,
    actor_id: 'u1',
    actor_label: '站长',
    action: 'force_status',
    target_type: 'submission',
    target_id: 'm1',
    target_label: '高数 A 期末复习提纲',
    payload: { status: 'published' },
    created_at: 1760000000,
  },
];

const adminUsersFixture = [
  {
    id: 'u9',
    edu_email: 'long.name@stu.xmu.edu.cn',
    display_name: '小林',
    role: 'student',
    status: 'active',
    is_owner: false,
    probation: true,
    created_at: 1760000000,
    last_login_at: 1760000200,
    quota: null,
  },
];

const reviewItem = {
  ...material,
  description: '按章节整理',
  quoted_sources: null,
  repo_owner: 'demo',
  repo_name: 'xmu-materials',
  tag: 'math101-2026f-notes-v1',
  submitter_github: 'student-demo',
  declared_at: 1760000000,
  verify_warnings: [],
  verify_mocked: 1,
  verified_at: 1760000000,
  teacher_authorized: false,
  needs_arbitration: 0,
  review_count: 0,
};

const overview = {
  stats: { pending: 1, arbitrations: 0, openClaims: 0, published: 6, suspended: 0, users: 4, whitelistActive: 1 },
  recent_audit: [
    { id: 1, actor_id: null, action: 'publish', target_type: 'submission', target_id: 'm1', created_at: 1760000000, payload: {} },
  ],
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function route(url: URL): Response {
  const p = url.pathname;
  if (p === '/api/config') return json({ edu_domain: 'stu.xmu.edu.cn', turnstile_site_key: null, dev_mode: true });
  if (p === '/api/me') {
    return sessionUser
      ? json({ user: sessionUser })
      : json({ error: { code: 'UNAUTHORIZED', message: '请先登录' } }, 401);
  }
  if (p === '/api/public/summary') return json(summary);
  if (p === '/api/auth/request-code') return json({ ok: true, dev_code: '123456' });
  if (p === '/api/quiz/submit') return json({ passed: false, score: 0, total: 1, probation: true });
  if (p === '/api/quiz') {
    const autoPromoted = sessionUser?.probation === true && quizQuestions.length === 0;
    return json({
      required: sessionUser?.probation === true && !autoPromoted,
      can_submit: quizQuestions.length > 0,
      auto_promoted: autoPromoted,
      questions: quizQuestions,
      attempts: 0,
      last_attempt: null,
    });
  }
  if (p === '/api/owner/quiz/questions') return json({ items: [] });
  if (p === '/api/owner/quiz/attempts') return json({ items: [] });
  if (p === '/api/stats') return json({ published: 6, courses: 4, generated_at: 1760000000 });
  if (p === '/api/messages') return json({ items: [], unread: 0 });
  if (p === '/api/messages/unread') return json({ unread: 0 });
  if (p === '/api/announcement') return json({ announcement });
  if (p === '/api/me/stats') return json({ uploads: 0, likes: 0, downloads: 0, badge: { key: 'none', name: '路人' } });
  if (p === '/api/me/quota')
    return json({
      quota: {
        enabled: true,
        daily_limit: 16,
        daily_used: 0,
        daily_remaining: 16,
        monthly_limit: 150,
        monthly_used: 0,
        monthly_remaining: 150,
        daily_bonus: 0,
        monthly_bonus: 0,
        published_count: 0,
        override_daily: null,
        override_monthly: null,
      },
    });
  if (p === '/api/courses') return json({ items: [] });
  if (p === '/api/materials') return json({ items: [{ ...material, preview_url: listPreviewUrl }], total: 1, page: 1, size: 20 });
  if (p === '/api/materials/ai-screen/cache') return json({ result: null });
  if (/^\/api\/materials\/[^/]+$/.test(p)) return json({ item: materialOverride ?? material });
  if (p === '/api/submissions/mine') return json({ items: [] });
  if (p === '/api/review/queue') return json({ items: [], total: 0 });
  if (/^\/api\/review\/[^/]+$/.test(p)) return json({ item: reviewItem, my_review: null });
  if (p === '/api/admin/overview') return json(overview);
  if (p === '/api/admin/arbitrations') return json({ items: [], total: 0 });
  if (p === '/api/admin/submissions') return json({ items: adminSubmissions, total: adminSubmissions.length });
  if (p === '/api/admin/rights') return json({ items: [], total: 0 });
  if (p === '/api/admin/whitelist') return json({ items: [], total: 0 });
  if (p === '/api/admin/users') return json({ items: adminUsersFixture, total: adminUsersFixture.length });
  if (p === '/api/admin/audit') return json({ items: auditFixture, total: auditFixture.length });
  if (p === '/api/owner/bulk-verdict') return json({ ok: true, approved: ['p1'], skipped: [] });
  if (/^\/api\/rights\/target\//.test(p)) return json({ id: 'm1', title: material.title, course_code: 'math101', status: 'published' });
  return json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
}

beforeEach(() => {
  sessionUser = { ...user };
  quizQuestions = [{ id: 'q1', question: '以下哪类资料本站绝对不收？', options: ['整本教材扫描件', '本人原创笔记'] }];
  adminSubmissions = [];
  announcement = null;
  materialOverride = null;
  listPreviewUrl = null;
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return route(new URL(raw, 'http://127.0.0.1:8787'));
    }),
  );
});

afterEach(() => {
  cleanup();
  clearSearchAiKey();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function encodePrefillForTest(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `j:${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
}

describe('前端页面冒烟测试', () => {
  it('首页渲染，并显示已登录导航', async () => {
    renderAt('/');
    await waitFor(() => expect(screen.getAllByText('传灯').length).toBeGreaterThan(0));
    expect(screen.getByText(/一灯燃百千灯/)).toBeTruthy();
    expect(screen.getByText(/维摩诘经/)).toBeTruthy();
    expect(screen.getByText('公告')).toBeTruthy();
  });

  it('搜索页渲染结果', async () => {
    renderAt('/search?q=math101');
    await waitFor(() => expect(screen.getAllByText('找资料').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy());
    // 搜索页的学院筛选下拉已整体移除；卡片上的学院文字只是资料元数据。
    expect(screen.queryByRole('combobox', { name: '学院' })).toBeNull();
    expect(screen.queryByPlaceholderText('全部学院')).toBeNull();
    expect(screen.queryByText('热门课程')).toBeNull();
    expect(screen.getByPlaceholderText('资料名、课程、教师等')).toBeTruthy();
    expect(screen.getByRole('option', { name: '下载量' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '点赞量' })).toBeTruthy();
    // task_9：资料分类按钮与链接形式按钮整体不再显示；卡片上的类型/链接徽标仍保留。
    expect(screen.queryByRole('tablist', { name: '资料类型' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '教材' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '其他' })).toBeNull();
    expect(screen.queryByRole('group', { name: '链接形式' })).toBeNull();
    expect(screen.queryByRole('button', { name: '仓库' })).toBeNull();
    expect(screen.queryByRole('button', { name: '其他链接' })).toBeNull();
    expect(screen.queryByText('链接形式')).toBeNull();
    expect(screen.getAllByText('笔记').length).toBeGreaterThan(0);
    expect(screen.getByRole('combobox', { name: '排序' })).toBeTruthy();
    expect(screen.queryByText(/学期/)).toBeNull();
  });

  it('仓库链接详情显示仓库提示', async () => {
    materialOverride = {
      ...material,
      content_kind: 'link',
      link_form: 'repo',
      download_url: 'https://github.com/owner/repo',
      source_url: 'https://github.com/owner/repo',
    };
    renderAt('/m/m1');
    await waitFor(() => expect(screen.getByText('打开 GitHub 仓库')).toBeTruthy());
    expect(screen.getByText('打开仓库')).toBeTruthy();
    expect(screen.getByText(/这是 GitHub 仓库首页/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '点击后是空白页？' }));
    expect(screen.getByRole('dialog', { name: '点击后是空白页？' })).toBeTruthy();
    expect(screen.getByText(/一般 20 秒内会开始下载/)).toBeTruthy();
    const downloadLink = screen.getByRole('link', { name: /dev-sidecar\.zip/ });
    expect(downloadLink.getAttribute('href')).toBe('/downloads/dev-sidecar.zip');
  });

  it('其他链接详情使用对应描述', async () => {
    materialOverride = {
      ...material,
      content_kind: 'link',
      link_form: 'direct',
      download_url: 'https://example.com/book.pdf',
      source_url: 'https://example.com/book.pdf',
    };
    renderAt('/m/m1');
    await waitFor(() => expect(screen.getByText('打开其他链接')).toBeTruthy());
    expect(screen.getByText(/这是其他外部链接/)).toBeTruthy();
  });

  it('资料详情渲染下载入口', async () => {
    renderAt('/m/m1');
    await waitFor(() => expect(screen.getByText('去 GitHub 下载')).toBeTruthy());
    expect(screen.getByText('下载/跳转')).toBeTruthy();
    expect(screen.getByText('♥ 3')).toBeTruthy();
  });

  it('上传页默认一个链接一个方框，并提供批量上传', async () => {
    const view = renderAt('/submit');
    const linkInput = await waitFor(() => {
      const el = view.container.querySelector('input[aria-label="链接"]') as HTMLInputElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    // task_10：链接、标题、类型、学院、系别、课程、标签、简介、预览图等字段全部改为标签与控件同一行。
    const linkField = linkInput.closest('.field');
    expect(linkField?.classList.contains('field-inline')).toBe(true);
    expect(linkField?.querySelector('.field-label')?.textContent).toContain('链接');
    expect(linkField?.contains(linkInput)).toBe(true);
    const rowFields = [...view.container.querySelectorAll<HTMLElement>('.upload-page .link-row .field')];
    expect(rowFields.length).toBeGreaterThanOrEqual(9);
    expect(rowFields.every((field) => field.classList.contains('field-inline'))).toBe(true);
    for (const label of ['标题', '类型', '学院', '系别', '课程', '标签', '简介', '预览图']) {
      expect(rowFields.some((field) => field.querySelector('.field-label')?.textContent?.includes(label))).toBe(true);
    }
    expect(screen.getByRole('button', { name: /批量上传/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /\+ 一个链接/ })).toBeTruthy();
    expect(screen.getByText(/已填 0 个链接/)).toBeTruthy();
    expect(screen.getByText(/提交 0 条/)).toBeTruthy();
    expect(screen.getByPlaceholderText('例如：高数期末复习提纲')).toBeTruthy();
  });

  it('批量上传会为每行链接生成一个链接框', async () => {
    const view = renderAt('/submit');
    await waitFor(() => expect(screen.getByRole('button', { name: /批量上传/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /批量上传/ }));

    const box = await waitFor(() => {
      const el = document.querySelector('textarea.link-textarea');
      expect(el).toBeTruthy();
      return el as HTMLTextAreaElement;
    });

    fireEvent.change(box, {
      target: { value: 'https://example.com/a.pdf https://example.com/b.pdf' },
    });
    await waitFor(() => expect(screen.getByText('链接格式有误')).toBeTruthy());
    expect(screen.getByText(/这一行里有多个链接，请一行一个/)).toBeTruthy();

    fireEvent.change(box, {
      target: { value: 'https://example.com/a.pdf\nhttps://example.com/b.pdf' },
    });
    fireEvent.click(screen.getByRole('button', { name: /生成 2 条/ }));

    await waitFor(() =>
      expect(
        view.container.querySelectorAll('input[aria-label="链接"]'),
      ).toHaveLength(2),
    );
    expect(screen.getAllByPlaceholderText('例如：高数期末复习提纲')).toHaveLength(2);
    expect(screen.getAllByRole('combobox', { name: /^类型/ })).toHaveLength(2);
  });

  it('单个链接框粘贴多个链接会提示格式错误', async () => {
    const view = renderAt('/submit');
    const input = await waitFor(() => {
      const el = view.container.querySelector('input[aria-label="链接"]');
      expect(el).toBeTruthy();
      return el as HTMLInputElement;
    });
    fireEvent.change(input, {
      target: { value: 'https://example.com/a.pdf https://example.com/b.pdf' },
    });
    await waitFor(() => expect(screen.getByText('链接格式有误')).toBeTruthy());
    expect(screen.getAllByText(/一个方框只能填一个链接/).length).toBeGreaterThan(0);
  });

  it('上传页带出 AI 建议/草稿但不自动填不确定学院；候选可多选或全选，必须核对确认后才可提交', async () => {
    const payload = encodePrefillForTest({
      v: 2,
      rows: [[
        'https://github.com/demo/xmu-materials/releases/download/v1/a.pdf',
        '高数期末复习提纲.pdf',
        {
          assist: { provider: 'deepseek', model: 'deepseek-flash', unresolved: ['college'], fields: {
            title: { status: 'suggested', value: '高数期末复习提纲（函数与极限）' },
            material_type: { status: 'suggested', value: 'lecture_notes', reason: 'RULE_FILENAME_KEYWORD' },
            course_name: { status: 'suggested', value: '高等数学' },
            college: { status: 'uncertain', value: null, candidates: ['信息学院', '数学科学学院'], reason: 'MULTIPLE_COLLEGES' },
            description: { status: 'draft', value: '资料类型：复习提纲\n覆盖内容：极限与导数\n适用：期末复习' },
            tags: { status: 'suggested', value: ['极限', '导数', '期末复习'] },
          } },
          preview_url: 'https://github.com/demo/xmu-materials/releases/download/v1/preview-a.jpg',
        },
      ]],
    });
    setPendingPrefill(payload);
    renderAt('/submit');
    await waitFor(() => expect(screen.getByText(/AI 草稿 1 条，预览图 1 张/)).toBeTruthy());
    const titleInput = screen.getByRole('textbox', { name: '标题' }) as HTMLInputElement;
    // AI 给出的标题建议会预填并标记，用户可直接改；修改后不再标 AI。
    expect(titleInput.value).toBe('高数期末复习提纲（函数与极限）');
    const titleField = titleInput.closest('label')!;
    expect(within(titleField).getByText('AI 建议，需确认；可修改')).toBeTruthy();
    fireEvent.change(titleInput, { target: { value: '高数期末复习：函数与极限' } });
    expect(titleInput.value).toBe('高数期末复习：函数与极限');
    expect(titleField.querySelector('.field-hint')).toBeNull();
    expect((screen.getByRole('combobox', { name: '类型 1' }) as HTMLSelectElement).value).toBe('lecture_notes');
    expect((screen.getByRole('textbox', { name: '课程 1' }) as HTMLInputElement).value).toBe('高等数学');
    // 不确定的学院不能被当作建议值预填。
    expect((screen.getByRole('combobox', { name: '学院' }) as HTMLInputElement).value).toBe('');
    expect(screen.queryAllByRole('button', { name: /^移除学院 / })).toHaveLength(0);
    const aiDescriptionBox = screen.getByRole('textbox', { name: '简介 1' }) as HTMLTextAreaElement;
    expect(aiDescriptionBox.value).toBe('资料类型：复习提纲\n覆盖内容：极限与导数\n适用：期末复习');
    expect(aiDescriptionBox.getAttribute('rows')).toBe('3');
    expect((screen.getByRole('textbox', { name: '标签 1' }) as HTMLInputElement).value).toBe('极限 导数 期末复习');
    const previewImg = screen.getByAltText('预览') as HTMLImageElement;
    expect(previewImg.getAttribute('src')).toBe('https://github.com/demo/xmu-materials/releases/download/v1/preview-a.jpg');
    expect(screen.getByText(/AI 候选学院（未选中/)).toBeTruthy();
    const submit = screen.getByRole('button', { name: '提交 1 条' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '采用：信息学院' }));
    expect((screen.getByRole('combobox', { name: '学院' }) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /采用：信息学院/ }).getAttribute('aria-pressed')).toBe('true');
    // 可继续选第二个候选，也可一键全选；都只是可能学院，不产生重复。
    fireEvent.click(screen.getByRole('button', { name: '采用：数学科学学院' }));
    expect(screen.getByRole('button', { name: '移除学院 数学科学学院' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '全选候选' }));
    expect(screen.getAllByRole('button', { name: /^移除学院 / })).toHaveLength(2);
    // 再点一次已选候选可取消该可能学院。
    fireEvent.click(screen.getByRole('button', { name: /采用：数学科学学院/ }));
    expect(screen.queryByRole('button', { name: '移除学院 数学科学学院' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /不含正在售卖/ }));
    // 仍未确认 AI 草稿：即使勾了承诺也保持禁用。
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /我已核对以上 AI 草稿/ }));
    expect(submit.disabled).toBe(false);
  });

  it('AI 不确定资料类型时必须亲自选，不能借默认值或全局勾选绕过', async () => {
    setPendingPrefill(encodePrefillForTest({
      v: 2,
      rows: [[
        'https://github.com/demo/xmu-materials/releases/download/v1/b.pdf',
        '待判断资料.pdf',
        { assist: { fields: {
          material_type: { status: 'uncertain', value: null, candidates: ['exam_notes'], reason: 'INSUFFICIENT_EVIDENCE' },
          description: { status: 'draft', value: '一份数学复习资料草稿。' },
        } } },
      ]],
    }));
    renderAt('/submit');
    await waitFor(() => expect(screen.getByText(/AI 不确定资料类型/)).toBeTruthy());
    expect((screen.getByRole('combobox', { name: '类型 1' }) as HTMLSelectElement).value).toBe('exam_notes');
    const submit = screen.getByRole('button', { name: '提交 1 条' }) as HTMLButtonElement;
    fireEvent.click(screen.getByRole('checkbox', { name: /我已核对以上 AI 草稿/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /不含正在售卖/ }));
    expect(screen.getByText(/还有资料类型处于「AI 不确定」状态/)).toBeTruthy();
    expect(submit.disabled).toBe(true);
    // 点候选/确认当前选择后该字段归用户决定，其他草稿仍待确认但已经勾选。
    fireEvent.click(screen.getByRole('button', { name: '确认：试卷' }));
    expect(submit.disabled).toBe(false);
  });

  it('搜索页精简：未配置 AI 时只显示原词结果，不再请求或展示受控别名补充', async () => {
    renderAt('/search?q=高数');
    await waitFor(() => expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy());
    expect(screen.getByText('原词结果 · 共 1 条')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '受控别名补充结果' })).toBeNull();
    expect(screen.queryByText('实际检索的受控别名')).toBeNull();
    expect(screen.queryByRole('button', { name: '原词搜索' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'AI智筛' })).toBeNull();
    expect(screen.getByRole('button', { name: 'AI 智筛设置' })).toBeTruthy();
    expect(screen.queryByText('AI 智能筛选（可选，用自己的 API）')).toBeNull();
    const urls = vi.mocked(fetch).mock.calls.map(([input]) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return new URL(raw, 'http://127.0.0.1:8787').pathname;
    });
    expect(urls).not.toContain('/api/materials/related');
  });

  it('DeepSeek 主通道：搜索后显示「原词搜索」「AI智筛」两个按钮并切换结果，成功结果回存；清除 Key 后仍可查看此前结果', async () => {
    const aiCalls: { url: string; init?: RequestInit }[] = [];
    const candidateBodies: Record<string, unknown>[] = [];
    const cacheSaveBodies: Record<string, unknown>[] = [];
    const paths: string[] = [];
    const fakeKey = 'sk-browser-test-only';
    const aiHit = { ...material, id: 'm-ai', title: 'AI 判定命中的微积分资料' };
    const aiMiss = { ...material, id: 'm-no', title: '不相关的线性代数试卷' };
    const baseGeneratedAt = Math.floor(new Date('2026-12-21T03:45:00+08:00').getTime() / 1000);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) {
        aiCalls.push({ url: raw, init });
        return json({ choices: [{ message: { content: '{"matches":[{"ref":"c1","reason":"标题与简介符合微积分复习需求"},{"ref":"c99","reason":"伪造的编号"}]}' } }] });
      }
      const url = new URL(raw, 'http://127.0.0.1:8787');
      paths.push(url.pathname);
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      expect(bodyText).not.toContain(fakeKey);
      if (url.pathname === '/api/materials/ai-screen/cache') {
        if ((init?.method ?? 'GET') === 'GET') return json({ result: null });
        const saveBody = JSON.parse(bodyText || '{}') as Record<string, unknown>;
        cacheSaveBodies.push(saveBody);
        const saveNo = cacheSaveBodies.length;
        return json({
          result: {
            items: [{ ref: 'c1', item: aiHit, reason: '标题与简介符合微积分复习需求' }],
            total: saveBody.total,
            eligible: saveBody.eligible,
            recalled: saveBody.recalled,
            limit: 80,
            model: 'deepseek-flash',
            mode: 'ai_screening',
            provider: 'deepseek',
            generated_at: baseGeneratedAt + (saveNo - 1) * 60,
          },
        });
      }
      if (url.pathname === '/api/materials/ai-candidates') {
        candidateBodies.push(JSON.parse(bodyText || '{}') as Record<string, unknown>);
        return json({
          candidates: [
            { ref: 'c1', item: aiHit, profile: { ref: 'c1', title: aiHit.title, type: '笔记', course: '高等数学 A · math101', college: '数学科学学院', tags: ['微积分', '期末'], description: '按章节整理极限与微积分速成要点。' } },
            { ref: 'c2', item: aiMiss, profile: { ref: 'c2', title: aiMiss.title, type: '试卷', course: '线性代数 · math102', college: '数学科学学院', tags: ['期末'], description: '线代历年真题。' } },
          ],
          total: 2,
          eligible: 200,
          recalled: 2,
          limit: 80,
          mode: 'ai_screening',
        });
      }
      return route(url);
    }));
    renderAt('/search?q=高数');
    await waitFor(() => expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy());
    expect(aiCalls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    const deepRadio = screen.getByRole('radio', { name: /DeepSeek 官方/ }) as HTMLInputElement;
    const workerRadio = screen.getByRole('radio', { name: /Worker AI/ }) as HTMLInputElement;
    expect(deepRadio.checked).toBe(true);
    expect(workerRadio.checked).toBe(false);
    expect(screen.queryByRole('radio', { name: /硅基流动/ })).toBeNull();
    expect(document.body.textContent).not.toContain('硅基流动');
    fireEvent.change(screen.getByLabelText('DeepSeek API Key'), { target: { value: fakeKey } });
    fireEvent.click(screen.getByRole('button', { name: '保存并启用' }));
    await waitFor(() => expect(aiCalls).toHaveLength(1));
    // 启用后搜索页出现两个按钮，默认停在原词结果；点击 AI智筛才展示 AI 结果。
    expect((screen.getByRole('button', { name: '原词搜索' }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /AI 智筛结果/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'AI智筛' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI 智筛结果（1 条）' })).toBeTruthy());
    expect(screen.getByText('AI 判定命中的微积分资料')).toBeTruthy();
    expect(screen.queryByText('不相关的线性代数试卷')).toBeNull();
    expect(screen.getByText(/依据：.*标题与简介符合微积分复习需求/)).toBeTruthy();
    expect(screen.getByText('从 2 条候选中筛出 1 条，可能漏选或误判。')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 03:45（北京时间）/)).toBeTruthy();
    expect(screen.queryByText('此前结果')).toBeNull();
    expect(screen.getByRole('button', { name: '重新 AI 智筛' })).toBeTruthy();
    expect(screen.queryByText('高数 A 期末复习提纲')).toBeNull();
    expect((screen.getByRole('button', { name: 'AI智筛' }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');
    // 点回原词搜索，原词结果与分页照旧，不与 AI 结果混在一起。
    fireEvent.click(screen.getByRole('button', { name: '原词搜索' }));
    expect(screen.getByText('原词结果 · 共 1 条')).toBeTruthy();
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /AI 智筛结果/ })).toBeNull();
    expect(paths).not.toContain('/api/materials/related');
    expect(candidateBodies).toHaveLength(1);
    expect(candidateBodies[0]!.q).toBe('高数');
    expect('college' in candidateBodies[0]!).toBe(false);
    expect(JSON.stringify(candidateBodies)).not.toContain(fakeKey);
    expect(cacheSaveBodies).toHaveLength(1);
    expect(cacheSaveBodies[0]).toMatchObject({
      q: '高数',
      type: '',
      form: '',
      items: [{ id: 'm-ai', reason: '标题与简介符合微积分复习需求' }],
      total: 2,
      eligible: 200,
      recalled: 2,
    });
    expect(Object.keys((cacheSaveBodies[0]!.items as Record<string, unknown>[])[0]!).sort()).toEqual(['id', 'reason']);
    expect(JSON.stringify(cacheSaveBodies)).not.toContain(fakeKey);
    // 用户明确点击“重新 AI 智筛”：绕过本页 10 分钟内存缓存，真实再次请求模型并覆盖共享缓存。
    fireEvent.click(screen.getByRole('button', { name: 'AI智筛' }));
    fireEvent.click(screen.getByRole('button', { name: '重新 AI 智筛' }));
    await waitFor(() => expect(aiCalls).toHaveLength(2));
    await waitFor(() => expect(screen.getByText(/结果生成于 2026-12-21 03:46（北京时间）/)).toBeTruthy());
    expect(candidateBodies).toHaveLength(2);
    expect(cacheSaveBodies).toHaveLength(2);
    expect(cacheSaveBodies[1]).toMatchObject({
      q: '高数',
      items: [{ id: 'm-ai', reason: '标题与简介符合微积分复习需求' }],
    });
    expect(screen.getByText('AI 判定命中的微积分资料')).toBeTruthy();
    expect(screen.queryByText('此前结果')).toBeNull();
    expect(aiCalls[0]!.url).toBe('https://api.deepseek.com/chat/completions');
    const requestBody = JSON.parse(String(aiCalls[0]!.init?.body));
    expect(requestBody.model).toBe('deepseek-flash');
    expect(requestBody.thinking).toEqual({ type: 'disabled' });
    expect(requestBody.response_format).toEqual({ type: 'json_object' });
    expect(requestBody.messages[1].content).toContain('按章节整理极限与微积分速成要点');
    const aiUserPayload = JSON.parse(requestBody.messages[1].content.slice(requestBody.messages[1].content.indexOf('{')));
    expect(aiUserPayload.queryAliases).toEqual(['高等数学']);
    expect(new Headers(aiCalls[0]!.init?.headers).get('authorization')).toBe(`Bearer ${fakeKey}`);
    expect(String(aiCalls[0]!.init?.body)).not.toContain(fakeKey);
    expect(document.body.textContent).not.toContain(fakeKey);
    // 清除 Key 后仅停用再次调用 AI 的能力；刚生成的共享缓存结果仍可查看，并标为“此前结果”。
    fireEvent.click(screen.getByRole('button', { name: '清除 Key' }));
    await waitFor(() => expect(screen.getByText('未配置')).toBeTruthy());
    expect(screen.getByRole('button', { name: '原词搜索' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI智筛' })).toBeTruthy();
    expect(screen.getByText('AI 判定命中的微积分资料')).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 03:46（北京时间）/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新 AI 智筛' })).toBeTruthy();
    expect(aiCalls).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '原词搜索' }));
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /AI 智筛结果/ })).toBeNull();
  });

  it('只填写 Key 不点保存，直接搜索会自动启用，出现两个按钮并可切到 AI智筛（计网场景）', async () => {
    const fakeKey = 'sk-browser-test-only';
    const target = { ...material, id: 'm-net', title: '计算机网络与通信期中试卷及部分答案解析资料包', course_code: 'cl1joas', course_name: '计算机网络' };
    const aiCalls: RequestInit[] = [];
    const candidateBodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) {
        aiCalls.push(init ?? {});
        return json({ choices: [{ message: { content: '{"matches":[{"ref":"c1","reason":"计算机网络即计网，期中试卷符合需求"}]}' } }] });
      }
      const url = new URL(raw, 'http://127.0.0.1:8787');
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      expect(bodyText).not.toContain(fakeKey);
      if (url.pathname === '/api/materials') return json({ items: [], total: 0, page: 1, size: 24 });
      if (url.pathname === '/api/materials/ai-candidates') {
        candidateBodies.push(JSON.parse(bodyText || '{}') as Record<string, unknown>);
        return json({
          candidates: [{
            ref: 'c1',
            item: target,
            profile: { ref: 'c1', title: target.title, type: '试卷', course: '计算机网络 · cl1joas', college: '信息学院', tags: ['计算机网络', '期中试卷'], description: '计算机网络与通信课程期中复习材料。' },
          }],
          total: 34,
          eligible: 34,
          recalled: 34,
          limit: 80,
          mode: 'ai_screening',
        });
      }
      return route(url);
    }));
    renderAt('/search');
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI 智筛设置' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    fireEvent.change(screen.getByLabelText('DeepSeek API Key'), { target: { value: fakeKey } });
    expect(screen.getByText('已填写，搜索时自动启用')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '计网' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    await waitFor(() => expect(aiCalls).toHaveLength(1));
    expect(screen.getByRole('button', { name: '原词搜索' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'AI智筛' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI 智筛结果（1 条）' })).toBeTruthy());
    expect(screen.getByText(target.title)).toBeTruthy();
    expect(screen.getByText(/依据：.*计算机网络即计网/)).toBeTruthy();
    expect(candidateBodies).toHaveLength(1);
    expect(candidateBodies[0]).toMatchObject({ q: '计网' });
    const requestBody = JSON.parse(String(aiCalls[0]!.body));
    const aiUserPayload = JSON.parse(requestBody.messages[1].content.slice(requestBody.messages[1].content.indexOf('{')));
    expect(aiUserPayload.query).toBe('计网');
    expect(aiUserPayload.queryAliases).toEqual(['计算机网络']);
    expect(String(aiCalls[0]!.body)).not.toContain(fakeKey);
    expect(document.body.textContent).not.toContain(fakeKey);
  });

  it('Worker AI 免费通道：缓存未命中时自动同源精排；切回主通道停用后仍保留此前结果供查看', async () => {
    const workerCalls: { url: string; init?: RequestInit }[] = [];
    const paths: string[] = [];
    const deepCalls: string[] = [];
    const workerHit = { ...material, id: 'm-worker', title: 'Worker AI 精排命中的高数资料' };
    const generatedAt = Math.floor(new Date('2026-12-21T04:10:00+08:00').getTime() / 1000);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) {
        deepCalls.push(raw);
        throw new Error('Worker AI 通道不应调用 DeepSeek');
      }
      const url = new URL(raw, 'http://127.0.0.1:8787');
      paths.push(url.pathname);
      if (url.pathname === '/api/materials/ai-screen') {
        workerCalls.push({ url: raw, init });
        return json({
          items: [{ ref: 'c3', item: workerHit, reason: '期末复习资料与高数目标匹配' }],
          total: 34,
          eligible: 34,
          recalled: 34,
          limit: 80,
          model: 'GLM-4.7-Flash',
          mode: 'worker_ai_rerank',
          provider: 'worker-ai',
          generated_at: generatedAt,
          cached: false,
        });
      }
      return route(url);
    }));
    renderAt('/search?q=高数');
    await waitFor(() => expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    const deepRadio = screen.getByRole('radio', { name: /DeepSeek 官方/ }) as HTMLInputElement;
    const workerRadio = screen.getByRole('radio', { name: /Worker AI/ }) as HTMLInputElement;
    expect(deepRadio.checked).toBe(true);
    expect(workerRadio.checked).toBe(false);
    expect(screen.queryByRole('radio', { name: /硅基流动/ })).toBeNull();
    fireEvent.click(workerRadio);
    await waitFor(() => expect(workerCalls).toHaveLength(1));
    expect(workerRadio.checked).toBe(true);
    expect(deepRadio.checked).toBe(false);
    expect(screen.getByText('Worker AI 免费通道已启用，无需 Key。')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: '启用 AI 智筛' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText('DeepSeek API Key')).toBeNull();
    expect(screen.getByText(/Cloudflare Workers AI 免费额度/)).toBeTruthy();
    expect(screen.getByText(/用完自动停用/)).toBeTruthy();
    const workerBody = JSON.parse(String(workerCalls[0]!.init?.body));
    expect(workerBody).toMatchObject({ q: '高数', type: '', form: '' });
    expect('refresh' in workerBody).toBe(false);
    expect(deepCalls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'AI智筛' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI 智筛结果（1 条）' })).toBeTruthy());
    expect(screen.getByText('Worker AI 精排命中的高数资料')).toBeTruthy();
    expect(screen.getByText('依据：期末复习资料与高数目标匹配')).toBeTruthy();
    expect(screen.getByText('从 34 条候选中筛出 1 条，可能漏选或误判。')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 04:10（北京时间）/)).toBeTruthy();
    expect(screen.queryByText('此前结果')).toBeNull();
    expect(screen.getByRole('button', { name: '重新 AI 智筛' })).toBeTruthy();
    expect(paths).toContain('/api/materials/ai-screen');
    expect(paths).not.toContain('/api/materials/ai-candidates');
    expect(paths).not.toContain('/api/materials/related');
    expect(document.body.textContent).not.toContain('硅基流动');
    expect(document.body.textContent).not.toContain('Qwen3-8B');
    // 切回主通道：AI 停用、等待重新填 DeepSeek Key；成功结果已在共享缓存，仍可查看并显示此前产生日期。
    fireEvent.click(deepRadio);
    await waitFor(() => expect(screen.getByLabelText('DeepSeek API Key')).toBeTruthy());
    expect(screen.getByText('Worker AI 精排命中的高数资料')).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 04:10（北京时间）/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '原词搜索' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI智筛' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新 AI 智筛' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: '启用 AI 智筛' })).toBeNull();
    expect(deepCalls).toHaveLength(0);
    expect(workerCalls).toHaveLength(1);
  });

  it('未启用 AI 的 B 搜索同一关键词也直接看到共享缓存与产生日期；点重筛只提示启用，不调用模型', async () => {
    const cachedAt = Math.floor(new Date('2026-12-21T02:05:00+08:00').getTime() / 1000);
    const sharedHit = { ...material, id: 'm-shared', title: 'A 用 AI 智筛留下的大物结果' };
    const cached = {
      items: [{ ref: 'c1', item: sharedHit, reason: 'A 此前确认符合大物复习目标' }],
      total: 34,
      eligible: 34,
      recalled: 34,
      limit: 80,
      model: 'GLM-4.7-Flash',
      mode: 'worker_ai_rerank',
      provider: 'worker-ai',
      generated_at: cachedAt,
    };
    const apiCalls: { method: string; path: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) throw new Error('未启用 AI 不应调用外部模型');
      const url = new URL(raw, 'http://127.0.0.1:8787');
      const method = init?.method ?? 'GET';
      apiCalls.push({ method, path: url.pathname });
      if (url.pathname === '/api/materials/ai-screen/cache') {
        expect(method).toBe('GET');
        return json({ result: cached });
      }
      return route(url);
    }));
    renderAt('/search?q=大物');
    await waitFor(() => expect(screen.getByText('A 用 AI 智筛留下的大物结果')).toBeTruthy());
    expect(screen.getByRole('heading', { name: 'AI 智筛结果（1 条）' })).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 02:05（北京时间）/)).toBeTruthy();
    expect(screen.getByText(/依据：.*A 此前确认符合大物复习目标/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '原词搜索' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'AI智筛' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('高数 A 期末复习提纲')).toBeNull();
    expect(apiCalls.some((c) => c.method === 'POST' && c.path.startsWith('/api/materials/ai-screen'))).toBe(false);
    expect(screen.queryByRole('radio')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '重新 AI 智筛' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '收起 AI 智筛设置' })).toBeTruthy());
    expect(screen.getByText(/重新筛选需先启用 AI：填写 DeepSeek API Key，或切换到 Worker AI 免费通道/)).toBeTruthy();
    expect(screen.getByText('A 用 AI 智筛留下的大物结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 02:05（北京时间）/)).toBeTruthy();
    expect(apiCalls.some((c) => c.method === 'POST' && c.path.startsWith('/api/materials/ai-screen'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '原词搜索' }));
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.getByText('原词结果 · 共 1 条')).toBeTruthy();
  });

  it('B 开启 Worker AI 且存在共享缓存时先显示旧结果不自动重筛；点击重新 AI 智筛才带 refresh:true 调用并覆盖', async () => {
    const firstAt = Math.floor(new Date('2026-12-21T03:45:00+08:00').getTime() / 1000);
    const secondAt = Math.floor(new Date('2026-12-21T04:20:00+08:00').getTime() / 1000);
    const oldHit = { ...material, id: 'm-old-ai', title: 'A 之前筛出的旧结果' };
    const newHit = { ...material, id: 'm-new-ai', title: 'B 重筛后的新结果' };
    const cached = {
      items: [{ ref: 'c1', item: oldHit, reason: 'A 当时给出的旧依据' }],
      total: 34,
      eligible: 34,
      recalled: 34,
      limit: 80,
      model: 'GLM-4.7-Flash',
      mode: 'worker_ai_rerank',
      provider: 'worker-ai',
      generated_at: firstAt,
    };
    const fresh = {
      ...cached,
      items: [{ ref: 'c1', item: newHit, reason: 'B 重筛后的新依据' }],
      generated_at: secondAt,
      cached: false,
    };
    const screenPosts: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) throw new Error('Worker AI 不应调用 DeepSeek');
      const url = new URL(raw, 'http://127.0.0.1:8787');
      if (url.pathname === '/api/materials/ai-screen/cache') {
        expect(init?.method ?? 'GET').toBe('GET');
        return json({ result: cached });
      }
      if (url.pathname === '/api/materials/ai-screen') {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
        screenPosts.push(body);
        return json(fresh);
      }
      return route(url);
    }));
    renderAt('/search?q=大物');
    await waitFor(() => expect(screen.getByText('A 之前筛出的旧结果')).toBeTruthy());
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 03:45（北京时间）/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI智筛' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('checkbox', { name: '启用 AI 智筛' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    fireEvent.click(screen.getByRole('radio', { name: /Worker AI/ }));
    await waitFor(() => expect((screen.getByRole('checkbox', { name: '启用 AI 智筛' }) as HTMLInputElement).checked).toBe(true));
    // 已开启 AI 但命中缓存：不自动重新精排，仍优先展示旧结果与旧日期。
    expect(screenPosts).toHaveLength(0);
    expect(screen.getByText('A 之前筛出的旧结果')).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '重新 AI 智筛' }));
    await waitFor(() => expect(screen.getByText('B 重筛后的新结果')).toBeTruthy());
    expect(screenPosts).toHaveLength(1);
    expect(screenPosts[0]).toMatchObject({ q: '大物', type: '', form: '', refresh: true });
    expect(screen.queryByText('A 之前筛出的旧结果')).toBeNull();
    expect(screen.getByText(/依据：B 重筛后的新依据/)).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 04:20（北京时间）/)).toBeTruthy();
    expect(screen.queryByText('此前结果')).toBeNull();
  });

  it('DeepSeek 已启用且命中缓存时先显示旧结果、不请求模型；主动重筛失败后保留旧结果并提示', async () => {
    const cachedAt = Math.floor(new Date('2026-12-21T02:30:00+08:00').getTime() / 1000);
    const oldHit = { ...material, id: 'm-cached-physics', title: '此前缓存的物理复习提纲' };
    const cached = {
      items: [{ ref: 'c1', item: oldHit, reason: 'A 之前用 DeepSeek 筛出的依据' }],
      total: 34,
      eligible: 34,
      recalled: 34,
      limit: 80,
      model: 'deepseek-flash',
      mode: 'ai_screening',
      provider: 'deepseek',
      generated_at: cachedAt,
    };
    const fakeKey = 'sk-browser-test-only';
    const aiCalls: RequestInit[] = [];
    const candidatePosts: Record<string, unknown>[] = [];
    const cacheSaves: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) {
        aiCalls.push(init ?? {});
        return json({ error: { message: 'temporary upstream outage' } }, 503);
      }
      const url = new URL(raw, 'http://127.0.0.1:8787');
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      expect(bodyText).not.toContain(fakeKey);
      if (url.pathname === '/api/materials/ai-screen/cache') {
        if ((init?.method ?? 'GET') === 'GET') return json({ result: cached });
        cacheSaves.push(JSON.parse(bodyText || '{}') as Record<string, unknown>);
        throw new Error('重筛失败不应回存覆盖');
      }
      if (url.pathname === '/api/materials/ai-candidates') {
        candidatePosts.push(JSON.parse(bodyText || '{}') as Record<string, unknown>);
        return json({
          candidates: [{
            ref: 'c1',
            item: oldHit,
            profile: { ref: 'c1', title: oldHit.title, type: '笔记', course: '大学物理 · phys101', college: '物理科学与技术学院', tags: ['物理'], description: '大学物理复习。' },
          }],
          total: 34, eligible: 34, recalled: 1, limit: 80, mode: 'ai_screening',
        });
      }
      return route(url);
    }));
    renderAt('/search?q=大物');
    await waitFor(() => expect(screen.getByText('此前缓存的物理复习提纲')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    fireEvent.change(screen.getByLabelText('DeepSeek API Key'), { target: { value: fakeKey } });
    fireEvent.click(screen.getByRole('button', { name: '保存并启用' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: '启用 AI 智筛' })).toBeTruthy());
    // 已启用 DeepSeek 但命中共享缓存：不自动调用候选接口或 DeepSeek，继续展示旧结果。
    expect(screen.getByText('此前缓存的物理复习提纲')).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 02:30（北京时间）/)).toBeTruthy();
    expect(aiCalls).toHaveLength(0);
    expect(candidatePosts).toHaveLength(0);
    expect(document.body.textContent).not.toContain(fakeKey);

    fireEvent.click(screen.getByRole('button', { name: '重新 AI 智筛' }));
    await waitFor(() => expect(screen.getByText(/重新筛选未成功：.*已保留此前结果/)).toBeTruthy());
    expect(aiCalls).toHaveLength(1);
    expect(candidatePosts).toHaveLength(1);
    expect(candidatePosts[0]).toMatchObject({ q: '大物', type: '', form: '' });
    expect(cacheSaves).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'AI 智筛结果（1 条）' })).toBeTruthy();
    expect(screen.getByText('此前缓存的物理复习提纲')).toBeTruthy();
    expect(screen.getByText('此前结果')).toBeTruthy();
    expect(screen.getByText(/结果生成于 2026-12-21 02:30（北京时间）/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新 AI 智筛' })).toBeTruthy();
    expect(document.body.textContent).not.toContain(fakeKey);
    expect(document.body.textContent).not.toContain('temporary upstream outage');
  });

  it('AI 智筛失败只提示原因，原词结果仍可切回查看', async () => {
    const fakeKey = 'sk-browser-test-only';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (raw.startsWith('https://api.deepseek.com/')) {
        return new Response('{"error":{"message":"bad key sk-browser-test-only"}}', { status: 401 });
      }
      const url = new URL(raw, 'http://127.0.0.1:8787');
      if (url.pathname === '/api/materials/ai-candidates') {
        return json({
          candidates: [{ ref: 'c1', item: { ...material, id: 'm-maybe' }, profile: { ref: 'c1', title: material.title, type: '笔记', course: '高等数学 A · math101', college: '数学科学学院', tags: ['期末'], description: '按章节整理' } }],
          total: 1, eligible: 1, recalled: 1, limit: 80, mode: 'ai_screening',
        });
      }
      return route(url);
    }));
    renderAt('/search?q=高数');
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI 智筛设置' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'AI 智筛设置' }));
    fireEvent.change(screen.getByLabelText('DeepSeek API Key'), { target: { value: fakeKey } });
    fireEvent.click(screen.getByRole('button', { name: '保存并启用' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI智筛' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'AI智筛' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI 智筛暂不可用' })).toBeTruthy());
    expect(screen.getByText(/AI 智筛暂不可用：.*无效或无权/)).toBeTruthy();
    expect(screen.queryByText('高数 A 期末复习提纲')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '原词搜索' }));
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.queryByText(/m-maybe/)).toBeNull();
    expect(document.body.textContent).not.toContain(fakeKey);
  });

  it('个人中心渲染（空状态）', async () => {
    renderAt('/me');
    await waitFor(() => expect(screen.getByText('我的上传')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('还没有上传')).toBeTruthy());
  });

  it('审核台渲染', async () => {
    renderAt('/review');
    await waitFor(() => expect(screen.getAllByText('审核台').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByText('队列空了')).toBeTruthy());
  });

  it('审核详情渲染四项检查', async () => {
    renderAt('/review/m1');
    await waitFor(() => expect(screen.getByText('四项检查')).toBeTruthy());
    expect(screen.getByText(/文件能打开/)).toBeTruthy();
    expect(screen.getByText(/类型选择正确/)).toBeTruthy();
    expect(screen.getByText('给出你的结论')).toBeTruthy();
    expect(screen.getByText('站点所有者一票权')).toBeTruthy();
  });

  it('条目管理里已发布条目不显示一票按钮', async () => {
    adminSubmissions = [
      {
        ...material,
        status: 'published',
        needs_arbitration: 0,
        asset_size: material.asset_size,
      },
    ];
    renderAt('/admin/submissions');
    await waitFor(() => expect(screen.getByText(material.title)).toBeTruthy());
    expect(screen.queryByText('一票通过')).toBeNull();
    expect(screen.queryByText('一票否决')).toBeNull();
    expect(screen.getByText('改状态')).toBeTruthy();
  });

  it('权利通道渲染', async () => {
    renderAt('/rights?submission=m1');
    await waitFor(() => expect(screen.getByText('提交权利投诉')).toBeTruthy());
    expect(screen.getByText(/先下架，再沟通/)).toBeTruthy();
  });

  it('提交须知与免责声明可达', async () => {
    const guide = renderAt('/guide');
    await waitFor(() => expect(guide.getByRole('heading', { name: '提交须知' })).toBeTruthy());
    cleanup();
    const disc = renderAt('/disclaimer');
    await waitFor(() => expect(disc.getByRole('heading', { name: '免责声明' })).toBeTruthy());
  });

  it('帮助页渲染主要说明', async () => {
    renderAt('/help');
    await waitFor(() => expect(screen.getByRole('heading', { name: '使用帮助' })).toBeTruthy());
    expect(screen.getByText('1. 找资料')).toBeTruthy();
    expect(screen.getByText(/3\. 上传助手（Windows）/)).toBeTruthy();
    expect(screen.getByText('4. 提建议 / 联系站长')).toBeTruthy();
  });

  it('榜单已下线：导航不再有入口，旧路径显示 404', async () => {
    renderAt('/rank');
    await waitFor(() => expect(screen.getByText('页面不存在')).toBeTruthy());
    expect(screen.queryByRole('link', { name: '榜单' })).toBeNull();
    expect(document.body.textContent).not.toContain('下载榜');
  });

  it('后台总览与各子页渲染', async () => {
    const paths = [
      '/admin',
      '/admin/arbitrations',
      '/admin/submissions',
      '/admin/rights',
      '/admin/whitelist',
      '/admin/users',
      '/admin/quiz',
      '/admin/audit',
    ];
    for (const p of paths) {
      const view = renderAt(p);
      await waitFor(() => expect(view.container.textContent ?? '').toContain('管理后台'));
      cleanup();
    }
  });

  it('游客访问找资料页展示聚合摘要', async () => {
    sessionUser = null;
    renderAt('/search');
    await waitFor(() => expect(screen.getByText(/站内已收录 6 份资料/)).toBeTruthy());
  });

  it('临时身份打不开上传页，会被引导去答题', async () => {
    sessionUser = { ...user, role: 'student', is_owner: false, probation: true };
    renderAt('/submit');
    await waitFor(() => expect(screen.getByText('临时身份')).toBeTruthy());
    expect(screen.getByText('去答题')).toBeTruthy();
  });

  it('登录页渲染邮箱表单（防路由遮蔽回归）', async () => {
    sessionUser = null;
    renderAt('/login');
    await waitFor(() => expect(screen.getByRole('heading', { name: '校园邮箱登录' })).toBeTruthy());
    expect(screen.getByText('发送验证码')).toBeTruthy();
    // 学生邮箱入口的小字说明
    expect(screen.getByRole('link', { name: 'https://mail.stu.xmu.edu.cn/' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '密码登录' })).toBeTruthy();
  });

  it('登录页可切到密码登录', async () => {
    sessionUser = null;
    renderAt('/login?mode=password');
    await waitFor(() => expect(screen.getByRole('heading', { name: '密码登录' })).toBeTruthy());
    expect(screen.getByText(/首次登录请先用邮箱验证码/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: '验证码登录' })).toBeTruthy();
  });

  it('登录页发出验证码后才显示「没收到验证码？」，弹窗含文字与邮箱截图', async () => {
    sessionUser = null;
    const view = renderAt('/login');
    await waitFor(() => expect(screen.getByRole('heading', { name: '校园邮箱登录' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: '没收到验证码？' })).toBeNull();

    fireEvent.change(view.container.querySelector('input[type=email]') as HTMLInputElement, {
      target: { value: 'dev.student@stu.xmu.edu.cn' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送验证码' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '没收到验证码？' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '没收到验证码？' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: '没收到验证码？' })).toBeTruthy());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/新站点发邮件容易被放进垃圾邮箱/)).toBeTruthy();
    expect(within(dialog).getByText('no-reply@chuandeng.xyz')).toBeTruthy();
    expect(view.container.querySelectorAll('.mail-help img')).toHaveLength(2);
  });

  it('个人中心显示密码设置区块', async () => {
    sessionUser = { ...user, has_password: false };
    renderAt('/me');
    await waitFor(() => expect(screen.getByText('登录密码')).toBeTruthy());
    expect(screen.getByText('未设置')).toBeTruthy();
    expect(screen.getByRole('button', { name: '设置密码' })).toBeTruthy();
  });

  it('临时身份可以打开入门答题并看到题目', async () => {
    sessionUser = { ...user, role: 'student', is_owner: false, probation: true };
    renderAt('/quiz');
    await waitFor(() => expect(screen.getByText('入门答题')).toBeTruthy());
    expect(screen.getByText(/以下哪类资料本站绝对不收/)).toBeTruthy();
    expect(screen.getByText('提交答案')).toBeTruthy();
  });

  it('答题没通过时给出分数提示', async () => {
    sessionUser = { ...user, role: 'student', is_owner: false, probation: true };
    renderAt('/quiz');
    await waitFor(() => expect(screen.getByText(/以下哪类资料本站绝对不收/)).toBeTruthy());
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }));
    await waitFor(() => expect(screen.getByText(/这次没通过：答对 0 \/ 1/)).toBeTruthy());
    expect(screen.getByText(/回去对照后再试/)).toBeTruthy();
  });

  it('题库管理页只对站点所有者渲染', async () => {
    renderAt('/admin/quiz');
    await waitFor(() => expect(screen.getByText('新增题目')).toBeTruthy());
    expect(screen.getByText(/只有站点所有者/)).toBeTruthy();
  });

  it('未知路径显示 404 页', async () => {
    renderAt('/nope');
    await waitFor(() => expect(screen.getByText('页面不存在')).toBeTruthy());
  });

  it('题库为空时自动转正并给出说明', async () => {
    sessionUser = { ...user, role: 'student', is_owner: false, probation: true };
    quizQuestions = [];
    renderAt('/quiz');
    await waitFor(() => expect(screen.getByText('已转正')).toBeTruthy());
    expect(screen.getByText(/题库暂未配置，已自动为你转正/)).toBeTruthy();
  });

  it('页脚「提建议」可打开弹窗，Esc 可关闭', async () => {
    renderAt('/');
    await waitFor(() => expect(screen.getByText('公告')).toBeTruthy());
    const footer = document.querySelector('.footer') as HTMLElement;
    fireEvent.click(within(footer).getByRole('button', { name: '提建议' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: /提建议/ })).toBeTruthy());
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('搜索页显示本机最近搜索', async () => {
    localStorage.setItem('cd.search.recent.v1', JSON.stringify(['高数']));
    renderAt('/search');
    await waitFor(() => expect(screen.getByText('最近搜索')).toBeTruthy());
    expect(screen.getByRole('button', { name: '高数' })).toBeTruthy();
  });

  it('上传页学院支持输入过滤、点选并连续多选', async () => {
    renderAt('/submit');
    const input = await waitFor(() => screen.getByRole('combobox', { name: '学院' }));
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '信息' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '信息学院' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: '信息学院' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy());
    expect((input as HTMLInputElement).value).toBe('');
    // 菜单保持打开，可继续输入并点选第二个学院。
    fireEvent.change(input, { target: { value: '数学' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '数学科学学院' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: '数学科学学院' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '移除学院 数学科学学院' })).toBeTruthy());
    expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy();
    // 移除标签后只剩另一个可能学院。
    fireEvent.click(screen.getByRole('button', { name: '移除学院 信息学院' }));
    expect(screen.queryByRole('button', { name: '移除学院 信息学院' })).toBeNull();
    expect(screen.getByRole('button', { name: '移除学院 数学科学学院' })).toBeTruthy();
  });

  it('后台批量通过页可以选中并一票通过', async () => {
    adminSubmissions = [
      { ...material, id: 'p1', title: '待审资料 A', status: 'pending', needs_arbitration: 0 },
      { ...material, id: 'p2', title: '待审资料 B', status: 'pending', needs_arbitration: 0 },
    ];
    renderAt('/admin/bulk-approve');
    await waitFor(() => expect(screen.getByRole('heading', { name: '批量通过' })).toBeTruthy());
    const boxes = await waitFor(() => {
      const found = screen.getAllByRole('checkbox', { name: /^选择 / });
      expect(found).toHaveLength(2);
      return found;
    });
    fireEvent.click(boxes[0]!);
    fireEvent.click(screen.getByRole('button', { name: /一票通过选中的 1 条/ }));
    expect(screen.getByRole('dialog', { name: '批量一票通过' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /确认通过 1 条/ }));
    await waitFor(() => expect(screen.getByText(/已一票通过 1 条/)).toBeTruthy());
  });

  it('上传页可以批量给所有链接填写多个可能学院', async () => {
    renderAt('/submit');
    const bulk = await waitFor(() => screen.getByRole('combobox', { name: '批量学院' }));
    fireEvent.focus(bulk);
    fireEvent.change(bulk, { target: { value: '信息' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '信息学院' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: '信息学院' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy());
    fireEvent.change(bulk, { target: { value: '数学' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '数学科学学院' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: '数学科学学院' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: '移除学院 数学科学学院' })).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: '应用批量学院' }));
    // 批量选择器本身仍保留这两个值，行内也写入同样的两个可能学院。
    expect(screen.getAllByRole('button', { name: '移除学院 信息学院' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '移除学院 数学科学学院' })).toHaveLength(2);
  });

  it('上传页可以批量填写类型、系别和简介', async () => {
    renderAt('/submit');
    const bulkType = await waitFor(() => screen.getByRole('combobox', { name: '批量类型' }));
    fireEvent.change(bulkType, { target: { value: 'textbook' } });
    fireEvent.click(screen.getByRole('button', { name: '应用批量类型' }));
    expect((screen.getByRole('combobox', { name: '类型 1' }) as HTMLSelectElement).value).toBe('textbook');

    const dept = await waitFor(() => screen.getByRole('textbox', { name: '批量系别' }));
    fireEvent.change(dept, { target: { value: '计算机系' } });
    fireEvent.click(screen.getByRole('button', { name: '应用批量系别' }));
    expect((screen.getByRole('textbox', { name: '系别 1' }) as HTMLInputElement).value).toBe('计算机系');

    const desc = screen.getByRole('textbox', { name: '批量简介' });
    fireEvent.change(desc, { target: { value: '统一简介内容' } });
    fireEvent.click(screen.getByRole('button', { name: '应用批量简介' }));
    expect((screen.getByRole('textbox', { name: '简介 1' }) as HTMLTextAreaElement).value).toBe('统一简介内容');
  });

  it('上传页会提示仓库首页链接', async () => {
    const view = renderAt('/submit');
    const input = await waitFor(() => {
      const el = view.container.querySelector('input[aria-label="链接"]');
      expect(el).toBeTruthy();
      return el as HTMLInputElement;
    });
    fireEvent.change(input, { target: { value: 'https://github.com/owner/repo' } });
    await waitFor(() => expect(screen.getByText(/检测到 1 个 GitHub 仓库首页/)).toBeTruthy());
    expect(screen.getByText('仓库首页')).toBeTruthy();
  });

  it('上传页草稿自动保存，刷新后恢复', async () => {
    const view = renderAt('/submit');
    const linkInput = await waitFor(() => {
      const el = view.container.querySelector('input[aria-label="链接"]');
      expect(el).toBeTruthy();
      return el as HTMLInputElement;
    });
    const titleInput = view.container.querySelector('input[placeholder="例如：高数期末复习提纲"]') as HTMLInputElement;
    fireEvent.change(linkInput, { target: { value: 'https://example.com/a.pdf' } });
    fireEvent.change(titleInput, { target: { value: '高数期末复习提纲' } });
    await waitFor(() => expect(localStorage.getItem('cd.upload.draft.v1:u1')).toBeTruthy(), { timeout: 2000 });

    view.unmount();
    const second = renderAt('/submit');
    await waitFor(() => expect(screen.getByText(/已恢复上次未提交的草稿/)).toBeTruthy());
    const restoredLink = second.container.querySelector('input[aria-label="链接"]') as HTMLInputElement;
    expect(restoredLink.value).toBe('https://example.com/a.pdf');
  });

  it('上传助手预填链接和标题，其他资料信息保持默认', async () => {
    const rows = [
      ['https://github.com/owner/repo/releases/download/v1.0/a.pdf', '高等数学 期末复习提纲'],
      ['https://github.com/owner/repo/releases/download/v1.0/b.zip', 'C语言程序设计_课件'],
    ];
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, rows }));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const payload = `j:${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
    setPendingPrefill(payload);

    const view = renderAt('/submit');
    await waitFor(() =>
      expect(screen.getByText(/已从上传助手填入 2 条链接和标题/)).toBeTruthy(),
    );

    const links = [...view.container.querySelectorAll<HTMLInputElement>('input[aria-label="链接"]')];
    const titles = [...view.container.querySelectorAll<HTMLInputElement>('input[aria-label="标题"]')];
    expect(links).toHaveLength(2);
    expect(links[0]?.value).toBe(rows[0]![0]);
    expect(titles[0]?.value).toBe(rows[0]![1]);
    expect(titles[1]?.value).toBe(rows[1]![1]);

    // 只填链接和标题：类型仍是默认的「笔记」
    const typeSelects = [...view.container.querySelectorAll<HTMLSelectElement>('select')];
    expect(typeSelects[0]?.value).toBe('lecture_notes');
  });

  it('勾选唯一一条承诺后上传按钮可用', async () => {    const view = renderAt('/submit');
    const linkInput = await waitFor(() => {
      const el = view.container.querySelector('input[aria-label="链接"]');
      expect(el).toBeTruthy();
      return el as HTMLInputElement;
    });
    fireEvent.change(linkInput, { target: { value: 'https://example.com/a.pdf' } });
    fireEvent.change(view.container.querySelector('input[placeholder="例如：高数期末复习提纲"]') as HTMLInputElement, {
      target: { value: '高数期末复习提纲' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    const submitBtn = await waitFor(() => screen.getByRole('button', { name: /提交 1 条/ }) as HTMLButtonElement);
    expect(submitBtn.disabled).toBe(false);
  });

  it('首页公告支持加粗与颜色', async () => {
    announcement = {
      title: '格式公告',
      body: '**重点** 与 {red}红字{/red}',
      updated_at: 1760000000,
    };
    renderAt('/');
    await waitFor(() => expect(screen.getByText('重点').tagName).toBe('STRONG'));
    const red = screen.getByText('红字');
    expect(red.tagName).toBe('SPAN');
    expect((red as HTMLElement).style.color).toBe('rgb(192, 57, 43)');
  });

  it('未取名的用户会先被要求设置用户名', async () => {
    sessionUser = { ...user, display_name: null };
    renderAt('/');
    await waitFor(() => expect(screen.getByText('给自己取个用户名')).toBeTruthy());
    expect(screen.getByText(/之后可以在「我的」里随时修改/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '确定' })).toBeTruthy();
  });

  it('第一次访问默认使用夜间主题', async () => {
    renderAt('/');
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'));
    expect(screen.getByTitle('切换页面风格').textContent).toContain('夜间');
  });

  it('用户与角色显示完整邮箱并移除 GitHub 列', async () => {
    renderAt('/admin/users');
    await waitFor(() => expect(screen.getByRole('heading', { name: '用户与角色' })).toBeTruthy());
    await waitFor(() => expect(screen.getByText('long.name@stu.xmu.edu.cn')).toBeTruthy());
    expect(screen.getByText('小林')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'GitHub' })).toBeNull();
    expect(screen.getByText('临时（待答题）')).toBeTruthy();
  });

  it('审计日志展示可读的操作人与目标，并提供友好筛选', async () => {
    renderAt('/admin/audit');
    await waitFor(() => expect(screen.getByRole('heading', { name: '审计日志' })).toBeTruthy());
    expect(screen.getByPlaceholderText('搜索标题 / 邮箱 / 理由 / ID')).toBeTruthy();
    expect(screen.getByRole('option', { name: '全部动作' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '全部目标' })).toBeTruthy();
    const table = await waitFor(() => {
      const el = document.querySelector('.table-wrap');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    await waitFor(() => expect(within(table).getByText('站长')).toBeTruthy());
    expect(within(table).getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(within(table).getByText('强制改状态')).toBeTruthy();
    expect(within(table).getByText('条目')).toBeTruthy();
  });

  it('详情页预览图可点击放大，并可用关闭按钮或 Esc 关闭', async () => {
    const preview = 'https://github.com/demo/xmu-materials/releases/download/v1/preview-detail.jpg';
    materialOverride = { ...material, preview_url: preview };
    renderAt('/m/m1');
    const trigger = await waitFor(() => screen.getByRole('button', { name: /放大预览图/ }));
    expect(screen.getByAltText('预览图').getAttribute('src')).toBe(preview);
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: /预览大图/ });
    const big = dialog.querySelector('.image-lightbox-img') as HTMLImageElement;
    expect(big.getAttribute('src')).toBe(preview);
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭大图' }));
    expect(screen.queryByRole('dialog', { name: /预览大图/ })).toBeNull();
    // 再次打开后按 Esc 关闭。
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: /预览大图/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /预览大图/ })).toBeNull());
  });

  it('找资料卡片的缩略图点击放大而不跳转详情', async () => {
    const preview = 'https://github.com/demo/xmu-materials/releases/download/v1/preview-card.jpg';
    listPreviewUrl = preview;
    renderAt('/search?q=math101');
    const trigger = await waitFor(() => screen.getByRole('button', { name: /放大预览图：高数 A 期末复习提纲/ }));
    const thumb = trigger.querySelector('img')!;
    expect(thumb.getAttribute('src')).toBe(preview);
    fireEvent.click(thumb);
    const dialog = screen.getByRole('dialog', { name: /预览大图：高数 A 期末复习提纲/ });
    expect(dialog.querySelector('.image-lightbox-img')?.getAttribute('src')).toBe(preview);
    // 点击遮罩关闭后仍在搜索页。
    fireEvent.click(dialog);
    expect(screen.queryByRole('dialog', { name: /预览大图/ })).toBeNull();
    expect(screen.getAllByText('找资料').length).toBeGreaterThan(0);
  });

  it('AI 候选学院全部未选中；用学院多选直接手选后清除 AI 候选并可继续添加', async () => {
    setPendingPrefill(encodePrefillForTest({
      v: 2,
      rows: [[
        'https://github.com/demo/xmu-materials/releases/download/v1/ai-college.pdf',
        'AI 学院候选测试.pdf',
        { assist: { fields: {
          college: { status: 'uncertain', value: null, candidates: ['信息学院', '数学科学学院', '物理科学与技术学院'], reason: 'MULTIPLE_COLLEGES' },
        } } },
      ]],
    }));
    renderAt('/submit');
    await waitFor(() => expect(screen.getByText(/AI 候选学院（未选中/)).toBeTruthy());
    // 待选候选全部只作为提示，不进入已选学院（不出现可移除的学院标签）。
    expect(screen.queryAllByRole('button', { name: /^移除学院 / })).toHaveLength(0);
    const input = screen.getByRole('combobox', { name: '学院' }) as HTMLInputElement;
    // 组合控件不应包在 label 里，否则点击分组文字会被转发为点击第一个移除按钮。
    expect(input.closest('label')).toBeNull();
    expect(screen.getByRole('group', { name: '学院' })).toBeTruthy();
    input.focus();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '信息' } });
    fireEvent.click(screen.getByRole('option', { name: '信息学院' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy());
    // 手动选学院即视为人工填写：AI 候选提示消失，不再要求确认学院候选。
    expect(screen.queryByText(/AI 候选学院/)).toBeNull();
    expect(screen.queryByText(/AI 草稿，待核对/)).toBeNull();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '数学' } });
    fireEvent.click(screen.getByRole('option', { name: '数学科学学院' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '移除学院 数学科学学院' })).toBeTruthy());
    expect(screen.getByRole('button', { name: '移除学院 信息学院' })).toBeTruthy();
  });

  it('上传页文案已精简，简介与预览图并排以减少纵向滚动', async () => {
    const view = renderAt('/submit');
    await waitFor(() => expect(view.container.querySelector('.upload-page')).toBeTruthy());
    expect(screen.getByRole('heading', { name: '填写资料' })).toBeTruthy();
    expect(screen.getByText('一个链接一条资料，逐条核对后提交。')).toBeTruthy();
    expect(screen.queryByText(/一链接一方框/)).toBeNull();
    expect(screen.queryByText(/每个文件都要有自己的标题/)).toBeNull();
    expect(screen.queryByText(/如果你手上有资料却不知道如何获取链接/)).toBeNull();
    expect(screen.queryByText(/请确保你已经知晓了/)).toBeNull();
    const extra = view.container.querySelector('.upload-extra-row');
    expect(extra?.querySelector('.upload-description')).toBeTruthy();
    expect(extra?.querySelector('.preview-inline')).toBeTruthy();
  });
});
