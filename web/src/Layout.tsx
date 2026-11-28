import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { useAsync } from './lib/hooks';
import { ThemeToggle } from './theme';
import SuggestionBox from './SuggestionBox';
import UsernamePrompt from './UsernamePrompt';

function FlameMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden>
      <path d="M32 9c5 7 9 12 9 18a9 9 0 1 1-18 0c0-6 4-11 9-18Z" fill="var(--logo-red)" />
      <path d="M32 22c2.4 3.2 4.3 5.7 4.3 8.6a4.3 4.3 0 1 1-8.6 0c0-2.9 1.9-5.4 4.3-8.6Z" fill="var(--logo-red-core)" />
      <rect x="22" y="40" width="20" height="4" rx="2" fill="currentColor" />
      <rect x="25" y="47" width="14" height="3.5" rx="1.75" fill="currentColor" />
      <rect x="28" y="53" width="8" height="3" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export default function Layout() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [tick, setTick] = useState(0);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  useEffect(() => {
    const refresh = () => setTick((t) => t + 1);
    window.addEventListener('cd-unread', refresh);
    return () => window.removeEventListener('cd-unread', refresh);
  }, []);
  const unread = useAsync<{ unread: number } | null>(
    () => (user ? api.get<{ unread: number }>('/api/messages/unread').catch(() => null) : Promise.resolve(null)),
    [user?.id, location.pathname, tick],
  );
  const unreadCount = unread.data?.unread ?? 0;

  async function logout() {
    await api.post('/api/auth/logout').catch(() => {});
    setUser(null);
    navigate('/');
  }

  const probating = user?.probation && user.role === 'student' && !user.is_owner;
  const name = user?.display_name || user?.github_login || '同学';
  const initial = name.slice(0, 1);

  return (
    <>
      <header className="topbar">
        <div className="shell topbar-inner">
          <Link to="/" className="brand">
            <FlameMark />
            <span>传灯</span>
          </Link>
          <nav className="nav">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
              首页
            </NavLink>
            <NavLink to="/search" className={({ isActive }) => (isActive ? 'active' : '')}>
              找资料
            </NavLink>
            <NavLink to={probating ? '/quiz' : '/submit'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {probating ? '答题转正' : '上传'}
            </NavLink>
            <NavLink to="/rank" className={({ isActive }) => (isActive ? 'active' : '')}>
              榜单
            </NavLink>
            {user ? (
              <NavLink to="/messages" className={({ isActive }) => (isActive ? 'active' : '')}>
                信息
                {unreadCount > 0 ? <span className="nav-dot">{unreadCount > 9 ? '9+' : unreadCount}</span> : null}
              </NavLink>
            ) : null}
            {(user?.role === 'reviewer' || user?.role === 'admin') && (
              <NavLink to="/review" className={({ isActive }) => (isActive ? 'active' : '')}>
                审核
              </NavLink>
            )}
            {user?.role === 'admin' && (
              <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
                后台
              </NavLink>
            )}
          </nav>
          <div className="user-area">
            <ThemeToggle />
            {loading ? null : user ? (
              <>
                <Link to="/me" className="user-chip" title="个人资料">
                  {user.avatar ? (
                    <img className="avatar-img" src={user.avatar} alt="" />
                  ) : (
                    <span className="avatar">{initial.toUpperCase()}</span>
                  )}
                  <span>{name}</span>
                  {user.is_owner ? <span className="badge badge-lamp">所有者</span> : null}
                  {probating ? <span className="badge badge-blue">临时</span> : null}
                </Link>
                <button type="button" className="link-btn small" onClick={logout}>
                  退出
                </button>
              </>
            ) : (
              <Link
                to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
                className="btn btn-primary btn-sm"
              >
                登录
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="main">
        <div className="shell">
          <Outlet />
        </div>
      </main>

      <footer className="footer">
        <div className="shell footer-grid">
          <div className="disclaimer">
            <p>本站不存储任何资料文件，只做索引；资料由分享者托管在自己的仓库。</p>
            <p style={{ marginTop: 6 }}>
              有异议请走 <Link to="/rights">权利人通道</Link>，无需注册。
            </p>
          </div>
          <div>
            <p>
              <Link to="/help">使用帮助</Link> · <Link to="/guide">提交须知</Link> ·{' '}
              <Link to="/disclaimer">免责声明</Link> · <Link to="/rights">权利异议</Link> ·{' '}
              <button type="button" className="link-btn" onClick={() => setSuggestionOpen(true)}>
                提建议
              </button>
            </p>
            <p className="tiny" style={{ marginTop: 8 }}>
              传灯 · 厦大学习资料索引 · 非官方，纯公益，无广告
            </p>
          </div>
        </div>
      </footer>
      <SuggestionBox open={suggestionOpen} onOpenChange={setSuggestionOpen} />
      <UsernamePrompt />
    </>
  );
}
