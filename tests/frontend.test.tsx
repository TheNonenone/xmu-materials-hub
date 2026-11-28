// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../web/src/App';
import { AuthProvider } from '../web/src/auth';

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

const rankFixture = {
  metric: 'downloads',
  scope: 'all',
  type: 'lecture_notes',
  college: null,
  items: [
    {
      id: 'm1',
      title: '高数 A 期末复习提纲',
      course_code: 'math101',
      course_name: '高等数学 A',
      teacher: null,
      material_type: 'lecture_notes',
      college: '数学科学学院',
      preview_url: null,
      download_count: 42,
      like_count: 18,
      submitter_name: '小林',
    },
  ],
  colleges: [{ college: '数学科学学院', total: 42, count: 1 }],
  type_counts: { lecture_notes: 1, exam_notes: 0, teacher_slides: 0, collection: 0 },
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
  if (p === '/api/rankings') return json(rankFixture);
  if (p === '/api/materials') return json({ items: [material], total: 1, page: 1, size: 20 });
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
  if (/^\/api\/rights\/target\//.test(p)) return json({ id: 'm1', title: material.title, course_code: 'math101', status: 'published' });
  return json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404);
}

beforeEach(() => {
  sessionUser = { ...user };
  quizQuestions = [{ id: 'q1', question: '以下哪类资料本站绝对不收？', options: ['整本教材扫描件', '本人原创笔记'] }];
  adminSubmissions = [];
  announcement = null;
  materialOverride = null;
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
    const collegeInput = screen.getByLabelText('学院');
    fireEvent.focus(collegeInput);
    expect(screen.getByRole('option', { name: '全部学院' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '其他' })).toBeTruthy();
    fireEvent.change(collegeInput, { target: { value: '信息' } });
    expect(screen.getByRole('option', { name: '信息学院' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: '数学科学学院' })).toBeNull();
    expect(screen.queryByText('热门课程')).toBeNull();
    expect(screen.getByPlaceholderText('资料名/学院')).toBeTruthy();
    expect(screen.getByRole('option', { name: '下载量' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '点赞量' })).toBeTruthy();
    const formGroup = screen.getByRole('group', { name: '链接形式' });
    expect(within(formGroup).getByRole('button', { name: '仓库' })).toBeTruthy();
    expect(within(formGroup).getByRole('button', { name: '直链' })).toBeTruthy();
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
    expect(screen.getByText(/这是仓库首页，不是单个文件/)).toBeTruthy();
  });

  it('资料详情渲染下载入口', async () => {
    renderAt('/m/m1');
    await waitFor(() => expect(screen.getByText('去 GitHub 下载')).toBeTruthy());
    expect(screen.getByText('下载/跳转')).toBeTruthy();
    expect(screen.getByText('♥ 3')).toBeTruthy();
  });

  it('上传页默认一个链接一个方框，并提供批量上传', async () => {
    const view = renderAt('/submit');
    await waitFor(() =>
      expect(
        view.container.querySelector('input[aria-label="链接"]'),
      ).toBeTruthy(),
    );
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
    fireEvent.click(screen.getByRole('button', { name: /确定，生成 2 个链接框/ }));

    await waitFor(() =>
      expect(
        view.container.querySelectorAll('input[aria-label="链接"]'),
      ).toHaveLength(2),
    );
    expect(screen.getAllByPlaceholderText('例如：高数期末复习提纲')).toHaveLength(2);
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

  it('排行榜渲染四类，院榜有学院选项', async () => {
    renderAt('/rank');
    await waitFor(() => expect(screen.getByRole('heading', { name: '榜单' })).toBeTruthy());
    expect(screen.getByText('下载榜')).toBeTruthy();
    expect(screen.getByText('笔记')).toBeTruthy();
    expect(screen.getByText('试卷')).toBeTruthy();
    expect(screen.getByText('课件')).toBeTruthy();
    expect(screen.getByText('合集')).toBeTruthy();
    expect(screen.getByText('高数 A 期末复习提纲')).toBeTruthy();
    expect(screen.getAllByText('数学科学学院').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '院榜' }));
    await waitFor(() => expect(screen.getByRole('option', { name: '全部学院' })).toBeTruthy());
    expect(screen.getByRole('option', { name: '数学科学学院' })).toBeTruthy();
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

  it('上传页学院支持输入并部分匹配', async () => {
    renderAt('/submit');
    const input = await waitFor(() => screen.getByRole('combobox', { name: '学院' }));
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '信息' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '信息学院' })).toBeTruthy());
    fireEvent.click(screen.getByRole('option', { name: '信息学院' }));
    expect((input as HTMLInputElement).value).toBe('信息学院');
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

  it('勾选唯一一条承诺后上传按钮可用', async () => {
    const view = renderAt('/submit');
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
});
