import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { removeOptionAt } from '../lib/quiz-form';
import { Card, Empty, ErrorBox, Field, Loading, Modal, formatDate } from '../ui';

interface QuestionRow {
  id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string | null;
  position: number;
  active: boolean;
  created_at: number;
  updated_at: number;
}

interface AttemptRow {
  id: string;
  user_id: string;
  edu_email: string | null;
  github_login: string | null;
  answers: number[];
  score: number;
  total: number;
  passed: boolean;
  created_at: number;
}

interface FormState {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  position: number;
  active: boolean;
}

const EMPTY: FormState = {
  question: '',
  options: ['', '', '', ''],
  correct_index: 0,
  explanation: '',
  position: 0,
  active: true,
};

export default function AdminQuiz() {
  useDocumentTitle('题库与答题');
  const questions = useAsync<{ items: QuestionRow[] }>(
    () => api.get<{ items: QuestionRow[] }>('/api/owner/quiz/questions'),
    [],
  );
  const attempts = useAsync<{ items: AttemptRow[] }>(
    () => api.get<{ items: AttemptRow[] }>('/api/owner/quiz/attempts?limit=100'),
    [],
  );
  const [form, setForm] = useState<FormState>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<QuestionRow | null>(null);
  const activeCount = questions.data?.items.filter((q) => q.active).length ?? 0;

  function reset() {
    setForm({ ...EMPTY, position: nextPosition() });
    setEditing(null);
    setError(null);
  }

  function nextPosition(): number {
    const items = questions.data?.items ?? [];
    return items.length ? Math.max(...items.map((q) => q.position)) + 1 : 0;
  }

  // 新题默认排在最后，避免所有题都写 0 导致顺序不可控
  useEffect(() => {
    if (editing) return;
    setForm((f) => ({ ...f, position: nextPosition() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions.data?.items.length]);

  function edit(q: QuestionRow) {
    setEditing(q.id);
    setForm({
      question: q.question,
      options: q.options,
      correct_index: q.correct_index,
      explanation: q.explanation ?? '',
      position: q.position,
      active: q.active,
    });
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = {
        question: form.question,
        options: form.options,
        correct_index: form.correct_index,
        explanation: form.explanation || undefined,
        position: form.position,
        active: form.active,
      };
      if (editing) {
        await api.patch(`/api/owner/quiz/questions/${editing}`, body);
        setNotice('题目已更新');
      } else {
        await api.post('/api/owner/quiz/questions', body);
        setNotice('题目已添加');
      }
      reset();
      questions.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await api.del(`/api/owner/quiz/questions/${deleting.id}`);
      setNotice('题目已删除');
      setDeleting(null);
      questions.reload();
      attempts.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function setOption(i: number, value: string) {
    setForm((f) => ({ ...f, options: f.options.map((o, idx) => (idx === i ? value : o)) }));
  }

  function addOption() {
    setForm((f) => (f.options.length >= 6 ? f : { ...f, options: [...f.options, ''] }));
  }

  function removeOption(i: number) {
    setForm((f) => {
      const next = removeOptionAt(f.options, f.correct_index, i);
      return { ...f, options: next.options, correct_index: next.correctIndex };
    });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>题库与答题</h1>
          <p className="sub">
            新用户是临时身份，必须答对全部题目才转正。这个页面<strong>只有站点所有者</strong>能打开。
          </p>
        </div>
      </div>

      {notice ? <div className="notice notice-success" style={{ marginBottom: 14 }}>{notice}</div> : null}

      {questions.data && activeCount === 0 ? (
        <div className="notice notice-warn" style={{ marginBottom: 14 }}>
          当前没有启用题目：临时用户打开答题页会自动转正，并写入审计日志。
        </div>
      ) : null}

      <Card>
        <h2 style={{ fontSize: 17, marginBottom: 10 }}>{editing ? '编辑题目' : '新增题目'}</h2>
        {error ? <div style={{ marginBottom: 12 }}><ErrorBox error={error} /></div> : null}
        <div className="stack">
          <Field label="题干" required hint="4–300 字，问清楚一个规则">
            <textarea
              className="input"
              value={form.question}
              onChange={(e) => setForm({ ...form, question: e.target.value })}
              placeholder="例如：以下哪一类资料本站绝对不收？"
            />
          </Field>

          <div>
            <span className="field-label" style={{ marginBottom: 8 }}>
              选项（2–6 个，勾选正确项）
            </span>
            <div className="stack" style={{ gap: 8 }}>
              {form.options.map((opt, i) => (
                <div className="row" key={i} style={{ gap: 8 }}>
                  <label className="check" style={{ flex: '0 0 auto' }}>
                    <input
                      type="radio"
                      name="correct"
                      checked={form.correct_index === i}
                      onChange={() => setForm({ ...form, correct_index: i })}
                    />
                    <span className="mono tiny">{String.fromCharCode(65 + i)}</span>
                  </label>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    value={opt}
                    onChange={(e) => setOption(i, e.target.value)}
                    placeholder={`选项 ${String.fromCharCode(65 + i)}`}
                  />
                  {form.options.length > 2 ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeOption(i)}>
                      删除
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            {form.options.length < 6 ? (
              <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={addOption}>
                加一个选项
              </button>
            ) : null}
          </div>

          <div className="form-grid">
            <Field label="出题备注（可选）" hint="仅自己可见，不会下发给答题者">
              <input
                className="input"
                value={form.explanation}
                onChange={(e) => setForm({ ...form, explanation: e.target.value })}
                placeholder="例如：整本教材扫描件一律不收，见提交须知「不收什么」。"
              />
            </Field>
            <Field label="排序" hint="数字越小越靠前">
              <input
                className="input"
                type="number"
                value={form.position}
                onChange={(e) => setForm({ ...form, position: Number(e.target.value) || 0 })}
              />
            </Field>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            <span>启用（取消勾选后，这道题不参与答题）</span>
          </label>

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {editing ? (
              <button type="button" className="btn btn-ghost" onClick={reset} disabled={busy}>
                取消编辑
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              onClick={save}
              disabled={busy || form.question.trim().length < 4 || form.options.some((o) => !o.trim())}
            >
              {busy ? '保存中…' : editing ? '保存修改' : '添加题目'}
            </button>
          </div>
        </div>
      </Card>

      <div className="section-title">
        <h2>题目列表</h2>
        <p>
          共 {questions.data?.items.length ?? 0} 道，启用{' '}
          {questions.data?.items.filter((q) => q.active).length ?? 0} 道
        </p>
      </div>

      {questions.loading ? (
        <Loading />
      ) : questions.error ? (
        <ErrorBox error={questions.error} onRetry={questions.reload} />
      ) : !questions.data || questions.data.items.length === 0 ? (
        <Empty title="还没有题目" hint="至少录入 1 道题，临时用户才能答题转正。" />
      ) : (
        <div className="stack">
          {questions.data.items.map((q) => (
            <Card key={q.id}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="badge">#{q.position}</span>
                    {q.active ? <span className="badge badge-green">启用</span> : <span className="badge">停用</span>}
                  </div>
                  <h3 style={{ fontSize: 16, marginTop: 8 }}>{q.question}</h3>
                  <ol style={{ margin: '8px 0 0', paddingLeft: 22 }} className="small">
                    {q.options.map((o, i) => (
                      <li key={i} style={{ fontWeight: i === q.correct_index ? 700 : 400 }}>
                        {o} {i === q.correct_index ? <span className="badge badge-green">正确答案</span> : null}
                      </li>
                    ))}
                  </ol>
                  {q.explanation ? <p className="tiny muted mt-1">说明：{q.explanation}</p> : null}
                </div>
                <div className="item-links">
                  <button className="btn btn-ghost btn-sm" onClick={() => edit(q)}>
                    编辑
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => setDeleting(q)}>
                    删除
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="section-title">
        <h2>答题记录</h2>
        <p>只记录分数与时间，不记录姓名等额外信息</p>
      </div>
      {attempts.loading ? (
        <Loading />
      ) : attempts.error ? (
        <ErrorBox error={attempts.error} onRetry={attempts.reload} />
      ) : !attempts.data || attempts.data.items.length === 0 ? (
        <Empty title="还没有人答题" />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>时间</th>
                <th>用户</th>
                <th>得分</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              {attempts.data.items.map((a) => (
                <tr key={a.id}>
                  <td className="tiny nowrap">{formatDate(a.created_at, true)}</td>
                  <td className="mono tiny">
                    {a.edu_email ?? a.user_id.slice(0, 8)}
                    {a.github_login ? <div className="muted">{a.github_login}</div> : null}
                  </td>
                  <td className="nowrap">
                    {a.score} / {a.total}
                  </td>
                  <td>
                    <span className={`badge ${a.passed ? 'badge-green' : 'badge-red'}`}>
                      {a.passed ? '已转正' : '未通过'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deleting ? (
        <Modal title="删除这道题？" onClose={() => setDeleting(null)}>
          <p className="small">删除后不可恢复，历史答题记录会保留。</p>
          <p className="small mt-1" style={{ fontWeight: 600 }}>
            {deleting.question}
          </p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>
              取消
            </button>
            <button className="btn btn-danger" onClick={remove} disabled={busy}>
              {busy ? '删除中…' : '确认删除'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
