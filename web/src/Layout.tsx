import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';

function FlameMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden>
      <path d="M32 9c5 7 9 12 9 18a9 9 0 1 1-18 0c0-6 4-11 9-18Z" fill="#c2410c" />
      <path d="M32 22c2.4 3.2 4.3 5.7 4.3 8.6a4.3 4.3 0 1 1-8.6 0c0-2.9 1.9-5.4 4.3-8.6Z" fill="#fde68a" />
      <rect x="22" y="40" width="20" height="4" rx="2" fill="#211f1b" />
      <rect x="25" y="47" width="14" height="3.5" rx="1.75" fill="#211f1b" />
      <rect x="28" y="53" width="8" height="3" rx="1.5" fill="#211f1b" />
    </svg>
  );
}

export default function Layout() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  async function logout() {
    await api.post('/api/auth/logout').catch(() => {});
    setUser(null);
    navigate('/');
  }

  const initial = (user?.github_login ?? user?.edu_email ?? '?').slice(0, 1);

  return (
    <>
      <header className="topbar">
        <div className="shell topbar-inner">
          <Link to="/" className="brand">
            <FlameMark />
            <span>
              传灯
              <br />
              <small>Lampada</small>
            </span>
          </Link>
          <nav className="nav">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
              首页
            </NavLink>
            <NavLink to="/search" className={({ isActive }) => (isActive ? 'active' : '')}>
              找资料
            </NavLink>
            {user?.probation && user.role === 'student' && !user.is_owner ? (
              <NavLink to="/quiz" className={({ isActive }) => (isActive ? 'active' : '')}>
                答题转正
              </NavLink>
            ) : (
              <NavLink to="/submit" className={({ isActive }) => (isActive ? 'active' : '')}>
                分享笔记
              </NavLink>
            )}
            {(user?.role === 'reviewer' || user?.role === 'admin') && (
              <NavLink to="/review" className={({ isActive }) => (isActive ? 'active' : '')}>
                审核台
              </NavLink>
            )}
            {user?.role === 'admin' && (
              <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
                后台
              </NavLink>
            )}
          </nav>
          <div className="user-area">
            {loading ? (
              <span>…</span>
            ) : user ? (
              <>
                <Link to="/me" className="user-chip">
                  <span className="avatar">{initial.toUpperCase()}</span>
                  <span>{user.github_login ?? user.edu_email.split('@')[0]}</span>
                  {user.is_owner ? <span className="badge badge-lamp">站点所有者</span> : null}
                  {user.probation ? <span className="badge badge-blue">临时</span> : null}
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
                校园邮箱登录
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
            <p>
              <strong>本站不存储、不上传、不中转任何资料文件。</strong>
              所有资料均由用户自行托管于其 GitHub 仓库，本站仅提供索引与分类信息。
            </p>
            <p style={{ marginTop: 8 }}>
              如您认为站内内容侵犯了您的权利，请通过{' '}
              <Link to="/rights">权利人通道</Link> 提交，无需注册。我们会在收到通知后立即下架该条目。
            </p>
          </div>
          <div>
            <p>
              <Link to="/guide">提交须知</Link> · <Link to="/disclaimer">免责声明</Link> ·{' '}
              <Link to="/rights">权利异议</Link>
            </p>
            <p className="tiny" style={{ marginTop: 8 }}>
              传灯 · 厦门大学学生学习资料索引 · 非官方项目，不收费、不投放广告
            </p>
            <p className="tiny" style={{ marginTop: 4 }}>
              © 2026 传灯 · 一灯燃百千灯
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
