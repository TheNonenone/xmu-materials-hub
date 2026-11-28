import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { Card, ErrorBox, Loading, Spinner, formatDate } from '../ui';

interface QuizResp {
  required: boolean;
  can_submit: boolean;
  auto_promoted?: boolean;
  questions: { id: string; question: string; options: string[] }[];
  attempts: number;
  last_attempt: { score: number; total: number; passed: boolean; created_at: number } | null;
}

export default function Quiz() {
  useDocumentTitle('入门答题');
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync<QuizResp | null>(
    () => (user ? api.get<QuizResp>('/api/quiz') : Promise.resolve(null)),
    [user?.id],
  );
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [result, setResult] = useState<{ passed: boolean; score: number; total: number } | null>(null);

  const questions = data?.questions ?? [];
  const allAnswered = questions.length > 0 && questions.every((q) => answers[q.id] !== undefined);

  // 题库为空时后端会直接转正；刷新一次用户信息，让导航/徽章立即更新
  useEffect(() => {
    if (data?.auto_promoted) refresh();
  }, [data?.auto_promoted, refresh]);

  async function submit() {
    if (!allAnswered) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await api.post<{ passed: boolean; score: number; total: number }>('/api/quiz/submit', {
        answers: questions.map((q) => answers[q.id]),
      });
      setResult(res);
      if (res.passed) {
        await refresh();
      }
    } catch (err) {
      setSubmitError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!user) return null;

  if (result?.passed || !data?.required) {
    return (
      <>
        {data?.auto_promoted ? (
          <div className="notice notice-success" style={{ maxWidth: 620, margin: '20px auto 0' }}>
            题库暂未配置，已自动为你转正，可以直接上传资料了。
          </div>
        ) : null}
        <Card style={{ maxWidth: 620, margin: '20px auto' }}>
          <div className="center" style={{ padding: '10px 0' }}>
            <div style={{ fontSize: 38 }}>🎓</div>
            <h1 style={{ fontSize: 23, marginTop: 8 }}>已转正</h1>
            <p className="muted small mt-1">
              {result ? `答对 ${result.score}/${result.total}，` : ''}你现在是正式学生身份，可以提交资料了。
            </p>
          </div>
          <div className="row mt-3" style={{ justifyContent: 'center' }}>
            <Link className="btn btn-primary" to="/submit">
              分享我的笔记
            </Link>
            <Link className="btn btn-ghost" to="/search">
              去找资料
            </Link>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>入门答题</h1>
          <p className="sub">
            你目前是<strong>临时身份</strong>：可以浏览和搜索，但提交资料前需要先答对这套题。
            题目关于本站收什么、不收什么，答案就在「提交须知」里。
          </p>
        </div>
        <Link className="btn btn-ghost" to="/guide">
          先看提交须知
        </Link>
      </div>

      {data?.last_attempt ? (
        <div className={`notice ${data.last_attempt.passed ? 'notice-success' : 'notice-warn'}`}>
          上一次作答：{data.last_attempt.score} / {data.last_attempt.total} ·{' '}
          {formatDate(data.last_attempt.created_at, true)} · 累计作答 {data.attempts} 次
        </div>
      ) : null}

      {submitError ? <div className="mt-2"><ErrorBox error={submitError} /></div> : null}

      {questions.length === 0 ? (
        <Card className="mt-2">
          <h2 style={{ fontSize: 18 }}>题库还没有配置</h2>
          <p className="muted small mt-1">
            管理员还没录入题目，暂时无法答题。请把工单/联系方式留给站点管理员，或晚点再来。
          </p>
          <p className="tiny muted mt-2">
            如果你就是管理员：去 <Link to="/admin/quiz">题库管理</Link> 录入题目（仅站点所有者可见）。
          </p>
        </Card>
      ) : (
        <div className="stack mt-2">
          {questions.map((q, qi) => (
            <Card key={q.id}>
              <h3 style={{ fontSize: 16, marginBottom: 12 }}>
                {qi + 1}. {q.question}
              </h3>
              <div className="stack" style={{ gap: 8 }}>
                {q.options.map((opt, oi) => (
                  <label className="check strong" key={`${q.id}-${oi}`} style={{ cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id] === oi}
                      onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                    />
                    <span>
                      <span className="mono tiny" style={{ marginRight: 8 }}>
                        {String.fromCharCode(65 + oi)}
                      </span>
                      {opt}
                    </span>
                  </label>
                ))}
              </div>
            </Card>
          ))}

          <Card>
            {result && !result.passed ? (
              <div className="notice notice-warn" role="status" style={{ marginBottom: 14 }}>
                <strong>
                  这次没通过：答对 {result.score} / {result.total}
                </strong>
                <p className="tiny" style={{ marginTop: 4 }}>
                  答案都在 <Link to="/guide">提交须知</Link> 里，回去对照后再试。
                  答错不会告诉你是哪一题，避免反复试出答案。
                </p>
              </div>
            ) : null}
            <div className="row-between">
              <p className="small muted">必须全部答对才能转正。答错可以重试，但每小时最多 5 次。</p>
              <div className="row">
                {busy ? <Spinner label="正在判卷" /> : null}
                <button className="btn btn-primary" onClick={submit} disabled={busy || !allAnswered}>
                  提交答案
                </button>
              </div>
            </div>
            {!allAnswered ? <p className="tiny muted mt-1">还有题目没选。</p> : null}
          </Card>
        </div>
      )}
    </>
  );
}
