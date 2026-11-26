import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, Empty, Loading, formatBytes, formatDate } from '../ui';
import { MATERIAL_TYPES, type MaterialListItem, type Paginated } from '../../../shared/types';
import { termLabel } from '../../../shared/naming';

export default function Home() {
  useDocumentTitle('');
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const stats = useAsync(() => api.get<{ published: number; courses: number }>('/api/stats'), []);
  const latest = useAsync<Paginated<MaterialListItem>>(
    () =>
      user
        ? api.get<Paginated<MaterialListItem>>('/api/materials?size=6&sort=new')
        : Promise.resolve({ items: [], total: 0, page: 1, size: 6 }),
    [user?.id],
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    navigate(`/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  }

  return (
    <>
      <section className="hero">
        <span className="hero-kicker">厦门大学 · 学习资料索引</span>
        <h1>
          把上一届的笔记，
          <br />
          <em>传给</em>下一届。
        </h1>
        <p className="hero-lead">
          我们不存资料，只负责让你找到它。资料由同学托管在自己的 GitHub 仓库，传灯记录「哪门课、什么类型、去哪拿」。
        </p>
        <form className="hero-search" onSubmit={submit}>
          <input
            className="input"
            placeholder="搜课程代码、课程名、教师，例如 math101"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="搜索资料"
          />
          <button className="btn btn-primary btn-lg" type="submit">
            找资料
          </button>
        </form>
        <p className="hero-hint">用 @stu.xmu.edu.cn 邮箱登录后可见具体条目，无需注册。</p>

        <div className="stats-strip">
          <div className="stat">
            <b>{stats.data?.published ?? '—'}</b>
            <span>已收录资料</span>
          </div>
          <div className="stat">
            <b>{stats.data?.courses ?? '—'}</b>
            <span>覆盖课程</span>
          </div>
          <div className="stat">
            <b>2</b>
            <span>位审核员独立通过</span>
          </div>
        </div>
      </section>

      <div className="section-title">
        <h2>最新收录</h2>
        <p>{user ? '每一条都由两位审核员独立看过' : '登录后可见'}</p>
      </div>

      {!user ? (
        <Card className="center" style={{ padding: '34px 22px' }}>
          <p className="muted">站内共有 {stats.data?.published ?? 0} 份资料。登录后即可搜索、查看与跳转下载。</p>
          <div className="mt-2">
            <Link className="btn btn-primary" to="/login?next=%2F">
              用校园邮箱登录
            </Link>
          </div>
          <p className="tiny muted mt-2">没有账号？不需要注册，验证一次邮箱即可。</p>
        </Card>
      ) : latest.loading ? (
        <Loading />
      ) : latest.data && latest.data.items.length > 0 ? (
        <Card className="flush">
          <div className="list">
            {latest.data.items.map((item) => (
              <div className="list-item" key={item.id}>
                <div>
                  <h3>
                    <Link to={`/m/${item.id}`}>{item.title}</Link>
                  </h3>
                  <div className="meta">
                    <span>{item.course_code}</span>
                    {item.course_name ? <span>{item.course_name}</span> : null}
                    {item.teacher ? <span>{item.teacher}</span> : null}
                    <span>{termLabel(item.term)}</span>
                    <span>{formatBytes(item.asset_size)}</span>
                    <span>{formatDate(item.published_at)}</span>
                  </div>
                </div>
                <div className="item-links">
                  <span className="badge badge-lamp">
                    {MATERIAL_TYPES.find((t) => t.value === item.material_type)?.label ?? item.material_type}
                  </span>
                  {item.teacher_authorized ? <span className="badge badge-green">已获教师授权</span> : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Empty
          title="还没有收录任何资料"
          hint="如果你手上有整理好的笔记，欢迎成为第一个分享的人。"
          action={
            <Link className="btn btn-primary" to="/submit">
              分享我的笔记
            </Link>
          }
        />
      )}

      <div className="section-title">
        <h2>它怎么运作</h2>
        <p>文件从头到尾没有经过我们的服务器</p>
      </div>
      <div className="flow">
        <div className="flow-step">
          <b>1</b>
          <p>在传灯选文件、填课程信息。文件不上传，只在本地算哈希。</p>
        </div>
        <div className="flow-step">
          <b>2</b>
          <p>传灯生成规范的仓库名 / 标签 / 文件名，并核对来源与分类。</p>
        </div>
        <div className="flow-step">
          <b>3</b>
          <p>你在自己的 GitHub 上建 Release 并上传，传灯给两个预填链接。</p>
        </div>
        <div className="flow-step">
          <b>4</b>
          <p>回来点校验，哈希与大小对上后进入双人审核，通过即公开。</p>
        </div>
      </div>

      <div className="section-title">
        <h2>收什么，不收什么</h2>
        <p>只收笔记；原始资料唯一的例外是经老师明确授权的课件</p>
      </div>
      <div className="grid grid-2">
        <Card>
          <h3 style={{ fontSize: 17, marginBottom: 12 }}>✅ 可以收</h3>
          <ul className="check-list">
            {MATERIAL_TYPES.map((t) => (
              <li key={t.value}>
                <span className="ok">✓</span>
                <span>
                  <strong>{t.label}</strong>
                  {t.value === 'teacher_slides' ? '：' : '：'}
                  {t.definition}
                  {t.forbid ? <span className="muted">（{t.forbid}）</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h3 style={{ fontSize: 17, marginBottom: 12 }}>❌ 一律拒收</h3>
          <ul className="check-list">
            <li>
              <span className="bad">✗</span>任何正在售卖的资料（付费店铺、付费题库、付费网盘）
            </li>
            <li>
              <span className="bad">✗</span>整本教材、教材扫描件、教辅
            </li>
            <li>
              <span className="bad">✗</span>完整试卷原件、逐字转录的题干
            </li>
            <li>
              <span className="bad">✗</span>未经老师授权的课件
            </li>
            <li>
              <span className="bad">✗</span>从他人网站、店铺、小程序爬取或转存的内容
            </li>
            <li>
              <span className="bad">✗</span>含他人姓名、学号、成绩等个人信息的材料
            </li>
          </ul>
        </Card>
      </div>

      <Card className="mt-3">
        <div className="row-between">
          <div>
            <h3 style={{ fontSize: 18 }}>你整理的笔记，值得被看见</h3>
            <p className="muted small mt-1">
              署公会公开展示。你随时可以撤回或更新——发 v2 就是新链接，旧链接仍然有效。
            </p>
          </div>
          <Link className="btn btn-dark" to="/submit">
            开始分享
          </Link>
        </div>
      </Card>
    </>
  );
}
