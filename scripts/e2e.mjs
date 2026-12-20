#!/usr/bin/env node
/**
 * 端到端冒烟测试：M1–M7 的验收路径都在这里跑一遍。
 * 前置：pnpm build && pnpm db:migrate && pnpm db:seed && wrangler dev（默认 8787）
 */
import { randomBytes } from 'node:crypto';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const RUN = Date.now().toString(36);
let pass = 0;
let fail = 0;
const failures = [];

function ok(cond, label, extra) {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${label}`);
  } else {
    fail += 1;
    failures.push(label);
    console.log(`  ✗ ${label}${extra === undefined ? '' : ` — ${JSON.stringify(extra).slice(0, 400)}`}`);
  }
}

function eq(actual, expected, label) {
  ok(actual === expected, label, { actual, expected });
}

function section(title) {
  console.log(`\n${title}`);
}

function jar() {
  return { cookie: null };
}

async function call(path, opts = {}) {
  const { method = 'GET', body, session, headers = {}, cookie, omitCsrf = false } = opts;
  const h = { ...headers };
  if (!omitCsrf) h['x-requested-with'] = 'XMLHttpRequest';
  if (body !== undefined) h['content-type'] = 'application/json';
  const cookieValue = cookie ?? session?.cookie;
  if (cookieValue) h.cookie = cookieValue;
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of setCookies) {
    const m = /^(cd_sid=[^;]*)/.exec(c);
    if (m && session) session.cookie = m[1];
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data, headers: res.headers };
}

async function login(email) {
  const session = jar();
  const req = await call('/api/auth/request-code', { method: 'POST', body: { email }, session });
  if (!req.data?.dev_code) {
    throw new Error(`request-code 没有返回 dev_code（是否忘了 DEV_AUTH_BYPASS=1）：${JSON.stringify(req.data)}`);
  }
  const ver = await call('/api/auth/verify', { method: 'POST', body: { email, code: req.data.dev_code }, session });
  if (ver.status !== 200) throw new Error(`登录失败 ${email}: ${JSON.stringify(ver.data)}`);
  return session;
}

function hex64() {
  return randomBytes(32).toString('hex');
}

async function submit(session, meta, opts = {}) {
  const namingRes = await call('/api/submissions/naming', {
    method: 'POST',
    session,
    body: {
      course_code: meta.course_code,
      term: meta.term,
      material_type: meta.material_type,
      title: meta.title,
      extension: opts.extension ?? 'pdf',
      teacher: meta.teacher,
    },
  });
  const naming = namingRes.data?.naming;
  const assetSha = opts.sha ?? hex64();
  const verifyRes = await call('/api/submissions/verify', {
    method: 'POST',
    session,
    body: {
      repo_owner: 'chuandeng-demo',
      repo_name: 'xmu-materials',
      tag: naming?.tag,
      asset_name: naming?.assetName,
      asset_size: opts.size ?? 12345,
      sha256: assetSha,
      material_type: meta.material_type,
      course_code: meta.course_code,
      teacher: meta.teacher,
    },
  });
  const createRes = await call('/api/submissions', {
    method: 'POST',
    session,
    body: {
      title: meta.title,
      description: meta.description ?? 'E2E 测试条目',
      course_code: meta.course_code,
      course_name: meta.course_name,
      teacher: meta.teacher,
      term: meta.term,
      material_type: meta.material_type,
      quoted_sources: meta.quoted_sources,
      tags: meta.tags ?? ['e2e'],
      source_type: 'source_type' in meta ? meta.source_type : 'self_authored',
      evidence_url: meta.evidence_url,
      commitments: [true, true, true],
      github_login: 'e2e-student',
      file: {
        repo_owner: 'chuandeng-demo',
        repo_name: 'xmu-materials',
        tag: naming?.tag,
        asset_name: verifyRes.data?.result?.asset?.name ?? naming?.assetName,
        asset_size: opts.size ?? 12345,
        sha256: assetSha,
      },
    },
  });
  return { namingRes, verifyRes, createRes, sha256: assetSha, naming };
}

async function approve(session, id) {
  return call(`/api/review/${id}/decision`, {
    method: 'POST',
    session,
    body: { decision: 'approve', notes: '内容可用，引用比例正常。' },
  });
}

async function reject(session, id) {
  return call(`/api/review/${id}/decision`, {
    method: 'POST',
    session,
    body: { decision: 'reject', reason_codes: ['WRONG_TYPE'], notes: '这份其实是教材扫描，不是笔记。' },
  });
}

async function main() {
  console.log(`传灯 E2E · ${BASE} · run ${RUN}`);

  section('M1 骨架与静态资源');
  const health = await call('/api/health');
  eq(health.status, 200, '/api/health 返回 200');
  eq(health.data?.ok, true, 'D1 与 KV 都可用');
  const home = await call('/');
  eq(home.status, 200, '首页 HTML 200');
  ok(typeof home.data === 'string' && home.data.includes('传灯'), '首页包含站点名');
  const favicon = await call('/favicon.svg');
  eq(favicon.status, 200, '静态资源 favicon 200');
  const spa = await call('/search');
  eq(spa.status, 200, 'SPA 路由 /search 回退到 index.html');
  const config = await call('/api/config');
  eq(config.data?.dev_mode, true, '开发模式标记生效');

  section('M2 认证与权限');
  // 每次运行用全新邮箱，避免撞上「同邮箱 1 分钟 1 次」的验证码限流
  const adminEmail = `dev.admin+${RUN}@stu.xmu.edu.cn`;
  const r1Email = `dev.reviewer1+${RUN}@stu.xmu.edu.cn`;
  const r2Email = `dev.reviewer2+${RUN}@stu.xmu.edu.cn`;
  const admin = await login(adminEmail);
  const r1 = await login(r1Email);
  const r2 = await login(r2Email);
  const grantAdmin = await call('/api/dev/role', {
    method: 'POST',
    session: admin,
    body: { email: adminEmail, role: 'admin' },
  });
  eq(grantAdmin.status, 200, '本地开发：可临时授予角色');
  await call('/api/dev/role', { method: 'POST', session: r1, body: { email: r1Email, role: 'reviewer' } });
  await call('/api/dev/role', { method: 'POST', session: r2, body: { email: r2Email, role: 'reviewer' } });
  const me = await call('/api/me', { session: admin });
  eq(me.data?.user?.role, 'admin', 'admin 登录后角色正确');
  const studentEmail = `dev.student+${RUN}@stu.xmu.edu.cn`;
  const observerEmail = `dev.observer+${RUN}@stu.xmu.edu.cn`;
  const qaEmail = `dev.qa+${RUN}@stu.xmu.edu.cn`;
  const student = await login(studentEmail);
  const observer = await login(observerEmail);
  const qa = await login(qaEmail);
  // 新用户默认是临时身份；本地开发接口同时解除 probation，让后续提交流程可测
  for (const [sess, email] of [
    [student, studentEmail],
    [observer, observerEmail],
    [qa, qaEmail],
  ]) {
    const granted = await call('/api/dev/role', {
      method: 'POST',
      session: sess,
      body: { email, role: 'student' },
    });
    eq(granted.status, 200, `本地开发：${email} 解除临时身份`);
  }

  const guestMat = await call('/api/materials');
  eq(guestMat.status, 401, '未登录看不到条目（401）');
  const guestStats = await call('/api/stats');
  ok((guestStats.data?.published ?? 0) >= 6, '未登录也看得到总数');

  const nonAdminPage = await call('/admin', { session: student });
  eq(nonAdminPage.status, 404, '非 admin 打开 /admin 返回 404');
  const nonAdminApi = await call('/api/admin/overview', { session: student });
  eq(nonAdminApi.status, 404, '非 admin 调管理接口返回 404');
  const reviewPageStudent = await call('/review', { session: student });
  eq(reviewPageStudent.status, 404, '非审核员打开 /review 返回 404');
  const reviewPageR1 = await call('/review', { session: r1 });
  eq(reviewPageR1.status, 200, '审核员打开 /review 返回 200');
  const adminPage = await call('/admin', { session: admin });
  eq(adminPage.status, 200, 'admin 打开 /admin 返回 200');

  const noCsrf = await call('/api/auth/logout', { method: 'POST', omitCsrf: true });
  eq(noCsrf.status, 403, '缺少 X-Requested-With 的写请求被拒（CSRF）');

  const otpThrowaway = `dev.ratelimit+${RUN}@stu.xmu.edu.cn`;
  const first = await call('/api/auth/request-code', { method: 'POST', body: { email: otpThrowaway } });
  const second = await call('/api/auth/request-code', { method: 'POST', body: { email: otpThrowaway } });
  eq(first.status, 200, '验证码第一次发送成功');
  eq(second.status, 429, '同邮箱 1 分钟内第二次发送被限流');

  const badEmail = await call('/api/auth/request-code', { method: 'POST', body: { email: 'someone@example.com' } });
  eq(badEmail.status, 400, '非校园邮箱被拒');

  const lockEmail = `dev.lock+${RUN}@stu.xmu.edu.cn`;
  await call('/api/auth/request-code', { method: 'POST', body: { email: lockEmail } });
  let lastWrong = null;
  for (let i = 0; i < 5; i += 1) {
    lastWrong = await call('/api/auth/verify', { method: 'POST', body: { email: lockEmail, code: '000000' } });
  }
  eq(lastWrong.status, 429, '连续 5 次错误验证码后锁定 30 分钟');

  section('密码登录：首次必须验证码，之后可自设密码');
  const pwEmail = `dev.password+${RUN}@stu.xmu.edu.cn`;
  const pwSession = await login(pwEmail);
  const meNoPw = await call('/api/me', { session: pwSession });
  eq(meNoPw.data?.user?.has_password, false, '新账号默认没有密码');

  const anonSetPw = await call('/api/me/password', {
    method: 'POST',
    body: { new_password: 'lampada-2026' },
  });
  eq(anonSetPw.status, 401, '未登录不能设置密码');

  const earlyPw = await call('/api/auth/password', {
    method: 'POST',
    body: { email: pwEmail, password: 'lampada-2026' },
  });
  eq(earlyPw.status, 401, '没有密码时密码登录失败（首次必须走验证码）');

  const setPw = await call('/api/me/password', {
    method: 'POST',
    session: pwSession,
    body: { new_password: 'lampada-2026' },
  });
  eq(setPw.status, 200, '验证码登录的会话可以直接设置密码');
  const mePw = await call('/api/me', { session: pwSession });
  eq(mePw.data?.user?.has_password, true, '/api/me 返回 has_password');

  const pwJar = jar();
  const pwLogin = await call('/api/auth/password', {
    method: 'POST',
    session: pwJar,
    body: { email: pwEmail, password: 'lampada-2026' },
  });
  eq(pwLogin.status, 200, '设置后可以用密码登录');
  const pwMe = await call('/api/me', { session: pwJar });
  eq(pwMe.data?.user?.has_password, true, '密码登录的会话 /api/me 正常');

  const wrongChange = await call('/api/me/password', {
    method: 'POST',
    session: pwJar,
    body: { current_password: 'not-my-password', new_password: 'lampada-2027' },
  });
  eq(wrongChange.status, 400, '密码会话改密码必须给对当前密码');

  const changed = await call('/api/me/password', {
    method: 'POST',
    session: pwJar,
    body: { current_password: 'lampada-2026', new_password: 'lampada-2027' },
  });
  eq(changed.status, 200, '密码会话可以用当前密码改密码');

  const oldPwLogin = await call('/api/auth/password', {
    method: 'POST',
    body: { email: pwEmail, password: 'lampada-2026' },
  });
  eq(oldPwLogin.status, 401, '旧密码改完立即失效');
  const newPwLogin = await call('/api/auth/password', {
    method: 'POST',
    body: { email: pwEmail, password: 'lampada-2027' },
  });
  eq(newPwLogin.status, 200, '新密码可以登录');

  section('新身份组：临时身份 + 答题转正');
  const quizEmail = `dev.quiz+${RUN}@stu.xmu.edu.cn`;
  const quizUser = await login(quizEmail);
  const meProbation = await call('/api/me', { session: quizUser });
  eq(meProbation.data?.user?.probation, true, '新注册用户默认是临时身份');
  const blockedSubmit = await call('/api/submissions/naming', {
    method: 'POST',
    session: quizUser,
    body: {
      course_code: 'math101',
      term: '2024f',
      material_type: 'lecture_notes',
      title: '临时身份测试',
      extension: 'pdf',
    },
  });
  eq(blockedSubmit.status, 403, '临时身份不能提交资料');
  eq(blockedSubmit.data?.error?.code, 'QUIZ_REQUIRED', '返回 QUIZ_REQUIRED');

  for (let i = 0; i < 2; i += 1) {
    const created = await call('/api/owner/quiz/questions', {
      method: 'POST',
      session: admin,
      body: {
        question: `E2E 规则题 ${RUN}-${i}：以下哪一项符合本站收录范围？`,
        options: ['本人原创的课程笔记', '整本教材扫描件', '正在售卖的付费题库'],
        correct_index: 0,
        position: 100 + i,
      },
    });
    eq(created.status, 201, `站点所有者可以录入题目 ${i + 1}`);
  }
  const ownerQuestions = await call('/api/owner/quiz/questions', { session: admin });
  const correctById = new Map((ownerQuestions.data?.items ?? []).map((q) => [q.id, q.correct_index]));
  const quizSheet = await call('/api/quiz', { session: quizUser });
  ok((quizSheet.data?.questions ?? []).length >= 2, '临时身份能取到题目');
  ok(!JSON.stringify(quizSheet.data).includes('correct_index'), '答题接口不下发正确答案');
  const wrongAnswers = (quizSheet.data?.questions ?? []).map(
    (q) => ((correctById.get(q.id) ?? 0) + 1) % q.options.length,
  );
  const wrongTry = await call('/api/quiz/submit', {
    method: 'POST',
    session: quizUser,
    body: { answers: wrongAnswers },
  });
  eq(wrongTry.data?.passed, false, '答错不通过');
  const rightAnswers = (quizSheet.data?.questions ?? []).map((q) => correctById.get(q.id) ?? 0);
  const rightTry = await call('/api/quiz/submit', {
    method: 'POST',
    session: quizUser,
    body: { answers: rightAnswers },
  });
  eq(rightTry.data?.passed, true, '全部答对后通过');
  const mePromoted = await call('/api/me', { session: quizUser });
  eq(mePromoted.data?.user?.probation, false, '答题通过后转为正式身份');
  const attemptsList = await call('/api/owner/quiz/attempts', { session: admin });
  ok((attemptsList.data?.items ?? []).some((a) => a.edu_email === '***@stu.xmu.edu.cn'), '所有者能看到答题记录（邮箱已脱敏）');
  const nonOwnerQuiz = await call('/api/owner/quiz/questions', { session: student });
  eq(nonOwnerQuiz.status, 404, '非所有者不能访问题库接口');
  const nonOwnerQuizPage = await call('/admin/quiz', { session: student });
  eq(nonOwnerQuizPage.status, 404, '非所有者打不开题库管理页');
  const ownerQuizPage = await call('/admin/quiz', { session: admin });
  eq(ownerQuizPage.status, 200, '所有者可以打开题库管理页');

  section('M6 浏览与搜索');
  const pub = await call('/api/public/summary');
  eq(pub.status, 200, '游客能拿到聚合摘要（方案 B）');
  ok((pub.data?.total ?? 0) >= 6, '摘要里有收录总数');
  ok((pub.data?.courses ?? []).length > 0, '摘要里有课程维度');
  ok((pub.data?.types ?? []).length > 0, '摘要里有类型维度');
  ok(!JSON.stringify(pub.data).includes('"title"'), '聚合摘要不含条目标题');
  ok(!JSON.stringify(pub.data).includes('download_url'), '聚合摘要不含下载链接');
  const pubPage = await call('/search');
  eq(pubPage.status, 200, '游客可以打开搜索页（只看到摘要）');

  const list = await call('/api/materials?size=50', { session: student });
  eq(list.status, 200, '登录后能拿到列表');
  ok((list.data?.total ?? 0) >= 6, '列表里有种子数据');
  const firstItem = list.data?.items?.[0];
  ok(Boolean(firstItem?.id && firstItem?.course_code && firstItem?.sha256 === undefined), '列表项字段齐全且不暴露哈希');
  const search = await call('/api/materials?q=math101', { session: student });
  ok(
    (search.data?.items ?? []).length > 0 && search.data.items[0].course_code === 'math101',
    '课程代码精确匹配优先',
  );
  const detail = await call(`/api/materials/${search.data?.items?.[0]?.id}`, { session: student });
  eq(detail.status, 200, '能打开资料详情');
  ok(typeof detail.data?.item?.download_url === 'string', '详情里有 GitHub 跳转链接');
  const courses = await call('/api/courses?q=math', { session: student });
  ok((courses.data?.items ?? []).length > 0, '课程联想可用');

  section('M3 + M4 提交向导与 GitHub 校验');
  const metaX = {
    title: `E2E 高数笔记 ${RUN}`,
    course_code: 'math101',
    course_name: '高等数学 A',
    term: '2024f',
    material_type: 'lecture_notes',
  };
  const subX = await submit(student, metaX);
  eq(subX.namingRes.status, 200, '命名接口可用');
  eq(subX.naming?.tag, 'math101-2024f-notes-v1', 'tag 规范化正确');
  eq(subX.verifyRes.status, 200, '校验接口可用');
  eq(subX.verifyRes.data?.result?.ok, true, '开发模式校验通过');
  eq(subX.verifyRes.data?.result?.mocked, true, '开发模式明确标注 mocked');
  eq(subX.createRes.status, 201, '提交成功写入待审');
  eq(subX.createRes.data?.status, 'pending', '新提交状态为 pending');
  const subId = subX.createRes.data?.id;

  const beforeReview = await call(`/api/materials/${subId}`, { session: observer });
  eq(beforeReview.status, 404, '未发布的条目对他人不可见');

  const dup = await submit(student, { ...metaX, title: `E2E 重复文件 ${RUN}` }, { sha: subX.sha256 });
  ok(dup.verifyRes.data?.duplicate?.id === subId, 'verify 能识别重复文件');
  eq(dup.createRes.status, 409, '重复文件提交返回 409');
  eq(dup.createRes.data?.error?.code, 'DUPLICATE', '重复文件错误码为 DUPLICATE');

  const badTag = await call('/api/submissions/verify', {
    method: 'POST',
    session: qa,
    body: {
      repo_owner: 'chuandeng-demo',
      repo_name: 'xmu-materials',
      tag: 'BAD TAG',
      asset_name: 'math101-2024f-notes-x.pdf',
      asset_size: 100,
      sha256: hex64(),
    },
  });
  eq(badTag.data?.result?.code, 'NAME_INVALID', '写错 tag 返回 NAME_INVALID');

  const noSource = await submit(qa, { ...metaX, title: `E2E 缺来源 ${RUN}`, source_type: undefined }, { size: 111 });
  eq(noSource.createRes.data?.error?.code, 'BAD_REQUEST', '缺来源类型直接拒绝（INV-5）');

  const noTeacherAuth = await submit(
    qa,
    {
      title: `E2E 未授权课件 ${RUN}`,
      course_code: 'cs101',
      term: '2024f',
      material_type: 'teacher_slides',
      teacher: `未授权老师${RUN}`,
    },
    { size: 222, extension: 'pptx' },
  );
  eq(noTeacherAuth.createRes.data?.error?.code, 'NO_TEACHER_AUTH', '未授权课件被拒（INV-11）');

  section('M5 双人盲审与自动发布');
  const q1 = await call('/api/review/queue', { session: r1 });
  ok((q1.data?.items ?? []).some((x) => x.id === subId), '审核队列里能看到待审条目');
  const selfReview = await call(`/api/review/${subId}`, { session: student });
  eq(selfReview.status, 404, '普通学生访问审核详情返回 404');
  const r1approve = await approve(r1, subId);
  eq(r1approve.status, 200, '审核员 1 通过');
  eq(r1approve.data?.status, 'pending', '一票通过后仍未发布');
  const blind = await call(`/api/review/${subId}`, { session: r2 });
  eq(blind.data?.my_review, null, '第二位审核员看不到前一票内容');
  ok(blind.data?.item && !('declared_ip' in blind.data.item), '审核详情不再返回提交者 IP');
  ok(blind.data?.item?.review_count === 1, '只暴露进度，不暴露结论');
  const r2approve = await approve(r2, subId);
  eq(r2approve.data?.status, 'published', '两票通过后自动发布');
  const afterPublish = await call(`/api/materials/${subId}`, { session: observer });
  eq(afterPublish.status, 200, '发布后其他人可见');
  const searchPublished = await call(`/api/materials?q=${encodeURIComponent('E2E 高数笔记')}`, { session: observer });
  ok((searchPublished.data?.items ?? []).some((x) => x.id === subId), '发布后能被搜索到');

  section('M5 一过一拒 → 仲裁');
  const metaY = {
    title: `E2E 待仲裁条目 ${RUN}`,
    course_code: 'math101',
    course_name: '高等数学 A',
    term: '2024f',
    material_type: 'lecture_notes',
  };
  const subY = await submit(student, metaY, { size: 333 });
  const yId = subY.createRes.data?.id;
  await approve(r1, yId);
  const rejectRes = await reject(r2, yId);
  eq(rejectRes.data?.needs_arbitration, 1, '一过一拒进入待仲裁');
  const arbList = await call('/api/admin/arbitrations', { session: admin });
  ok((arbList.data?.items ?? []).some((x) => x.id === yId), '仲裁队列里能看到该条目');
  const arbDetail = await call(`/api/admin/arbitrations/${yId}`, { session: admin });
  ok((arbDetail.data?.reviews ?? []).length === 2, '管理员能看到双方结论');
  const arb = await call(`/api/admin/arbitrate/${yId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '复核后认为属于笔记，引用比例正常，发布。' },
  });
  eq(arb.status, 200, '管理员仲裁通过');
  eq(arb.data?.status, 'published', '仲裁后状态为 published');

  section('C 站点所有者一票通过 / 一票否决');
  const vetoMeta = {
    title: `E2E veto-publish ${RUN}`,
    course_code: 'math101',
    course_name: '高等数学 A',
    term: '2024f',
    material_type: 'lecture_notes',
  };
  const vetoSub = await submit(quizUser, vetoMeta, { size: 777 });
  const vetoId = vetoSub.createRes.data?.id;
  eq(vetoSub.createRes.status, 201, '提交一条待审条目');
  const notOwnerVeto = await call(`/api/owner/verdict/${vetoId}`, {
    method: 'POST',
    session: r1,
    body: { decision: 'publish', notes: '越权尝试' },
  });
  eq(notOwnerVeto.status, 404, '非所有者不能使用一票权');
  const vetoPublish = await call(`/api/owner/verdict/${vetoId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '我确认过内容，直接发布' },
  });
  eq(vetoPublish.status, 200, '所有者一票通过');
  eq(vetoPublish.data?.status, 'published', '一票通过后状态为已发布');
  const vetoVisible = await call(`/api/materials/${vetoId}`, { session: observer });
  eq(vetoVisible.status, 200, '一票通过后立即对他人可见');
  const vetoSub2 = await submit(quizUser, { ...vetoMeta, title: `E2E veto-reject ${RUN}` }, { size: 778 });
  const vetoReject = await call(`/api/owner/verdict/${vetoSub2.createRes.data?.id}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'reject', notes: '不符合收录范围' },
  });
  eq(vetoReject.data?.status, 'rejected', '所有者一票否决');
  const ownerAudit = await call('/api/admin/audit?action=owner_veto_publish', { session: admin });
  ok((ownerAudit.data?.total ?? 0) >= 1, '一票动作写进审计日志');

  // 用户明确要求：站点所有者可以一票处理自己的条目（最高权限的例外）
  const selfSub = await submit(
    admin,
    {
      title: `E2E owner-self ${RUN}`,
      course_code: 'math101',
      course_name: '高等数学 A',
      term: '2024f',
      material_type: 'lecture_notes',
    },
    { size: 779 },
  );
  const selfVeto = await call(`/api/owner/verdict/${selfSub.createRes.data?.id}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '自己的条目，我确认后直接发布' },
  });
  eq(selfVeto.status, 200, '所有者可以一票处理自己的条目');
  eq(selfVeto.data?.status, 'published', '自己的条目一票通过后也立即发布');

  section('M5 权利投诉：提交即下架');
  const claim = await call('/api/rights', {
    method: 'POST',
    body: {
      submission_id: subId,
      claim_type: 'copyright',
      contact_email: `rightsholder+${RUN}@example.com`,
      statement: '本人是该笔记中插图的作者，站内条目未经授权使用。',
      evidence_url: 'https://example.com/evidence',
    },
  });
  eq(claim.status, 201, '免登录提交投诉成功');
  ok(/^R-\d{4}-\d{4}$/.test(claim.data?.ticket ?? ''), '生成工单号');
  const ticket = claim.data?.ticket;
  const hidden = await call(`/api/materials/${subId}`, { session: observer });
  eq(hidden.status, 404, '投诉后条目立即从公开列表消失（INV-6）');
  const claims = await call('/api/admin/rights?status=open', { session: admin });
  ok((claims.data?.items ?? []).some((x) => x.id === ticket), '管理员能看到工单');
  const resolveReject = await call(`/api/admin/rights/${ticket}/resolve`, {
    method: 'POST',
    session: admin,
    body: { decision: 'rejected', resolution: '凭证无法证明权属，且内容为原创整理，恢复发布。' },
  });
  eq(resolveReject.status, 200, '投诉不成立可恢复');
  const restored = await call(`/api/materials/${subId}`, { session: observer });
  eq(restored.status, 200, '不成立后条目恢复公开');

  const claimY = await call('/api/rights', {
    method: 'POST',
    body: {
      submission_id: yId,
      claim_type: 'copyright',
      contact_email: `rightsholder2+${RUN}@example.com`,
      statement: '这份资料实为付费题库内容，请求下架。',
    },
  });
  const ticketY = claimY.data?.ticket;
  const upheld = await call(`/api/admin/rights/${ticketY}/resolve`, {
    method: 'POST',
    session: admin,
    body: { decision: 'upheld', resolution: '核实为付费题库内容，永久下架，提交者记一次。' },
  });
  eq(upheld.data?.submissionStatus, 'removed', '投诉成立后条目下架（终态）');
  const gone = await call(`/api/materials/${yId}`, { session: observer });
  eq(gone.status, 404, '下架后他人不可见');

  section('M5 教师授权白名单');
  const teacher = `李四${RUN.slice(-3)}`;
  const addWl = await call('/api/admin/whitelist', {
    method: 'POST',
    session: admin,
    body: { course_code: 'cs101', teacher_name: teacher, evidence_note: `E2E 测试：课程群内 ${teacher} 老师同意公开` },
  });
  eq(addWl.status, 201, '录入教师授权');
  const subZ = await submit(
    observer,
    {
      title: `E2E 已授权课件 ${RUN}`,
      course_code: 'cs101',
      term: '2024f',
      material_type: 'teacher_slides',
      teacher,
    },
    { size: 444, extension: 'pptx' },
  );
  eq(subZ.namingRes.data?.teacher_authorized, true, '命名接口显示已授权');
  eq(subZ.createRes.status, 201, '已授权课件可提交');
  const zId = subZ.createRes.data?.id;
  await approve(r1, zId);
  await approve(r2, zId);
  const zPub = await call(`/api/materials/${zId}`, { session: observer });
  eq(zPub.status, 200, '课件发布后可见');
  ok(zPub.data?.item?.teacher_authorized === true, '详情标注已获教师授权');
  const wlList = await call('/api/admin/whitelist?limit=100', { session: admin });
  const wlRow = (wlList.data?.items ?? []).find((x) => x.teacher_name === teacher);
  const revoke = await call(`/api/admin/whitelist/${wlRow?.id}/revoke`, {
    method: 'POST',
    session: admin,
    body: { reason: '老师撤回授权' },
  });
  eq(revoke.status, 200, '撤销教师授权');
  eq(revoke.data?.affected_submissions, 1, '撤销只下架该教师的课件');
  const zGone = await call(`/api/materials/${zId}`, { session: qa });
  eq(zGone.status, 404, '撤销授权后课件立即不可见（INV-11）');

  section('新功能：资料 / 链接上传 / 点赞下载');
  const pngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const prof = await call('/api/me/profile', {
    method: 'PATCH',
    session: qa,
    body: { display_name: `QA-${RUN.slice(-4)}` },
  });
  eq(prof.status, 200, '可以改昵称');
  eq(prof.data?.display_name, `QA-${RUN.slice(-4)}`, '昵称生效');
  const avatar = await call('/api/me/avatar', { method: 'POST', session: qa, body: { dataUrl: pngDataUrl } });
  ok(/^\/api\/images\/avatar_/.test(avatar.data?.avatar ?? ''), '可以上传头像');
  const avatarGet = await call(avatar.data.avatar);
  eq(avatarGet.status, 200, '头像可公开读取');
  const midAvatar = `data:image/png;base64,${Buffer.alloc(300 * 1024, 65).toString('base64')}`;
  const midAvatarRes = await call('/api/me/avatar', { method: 'POST', session: qa, body: { dataUrl: midAvatar } });
  eq(midAvatarRes.status, 200, '300KB 头像可以上传（上限已放宽到 800KB）');
  const bigAvatar = `data:image/png;base64,${Buffer.alloc(900 * 1024, 65).toString('base64')}`;
  const bigAvatarRes = await call('/api/me/avatar', { method: 'POST', session: qa, body: { dataUrl: bigAvatar } });
  eq(bigAvatarRes.status, 413, '超过 800KB 的头像被拒');
  const avatarRestore = await call('/api/me/avatar', { method: 'POST', session: qa, body: { dataUrl: pngDataUrl } });
  eq(avatarRestore.status, 200, '恢复小头像');
  const preview = await call('/api/previews', { method: 'POST', session: qa, body: { dataUrl: pngDataUrl } });
  ok(/^\/api\/images\/preview_/.test(preview.data?.url ?? ''), '可以上传预览图');

  const linkA = `https://example.com/${RUN}/a.pdf`;
  const linkB = `https://example.com/${RUN}/b.pdf`;
  const bulk = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 链接批次 ${RUN}`,
      course_name: '链接测试课',
      material_type: 'lecture_notes',
      college: '信息学院',
      department: '计算机系',
      description: '批量上传测试',
      links: [
        { url: linkA, title: `E2E 链接 A ${RUN}` },
        { url: linkB, title: `E2E 链接 B ${RUN}` },
        { url: 'http://127.0.0.1/evil.pdf' },
      ],
      preview_url: preview.data.url,
      commitments: [true, true, true],
    },
  });
  eq(bulk.status, 201, '批量链接提交成功');
  eq(bulk.data?.created?.length, 2, '一次创建 2 条');
  eq(bulk.data?.skipped?.length, 1, '内网链接被跳过');
  const linkId = bulk.data?.created?.[0]?.id;
  ok(Boolean(linkId), '拿到链接条目 ID');

  const linkVerdict = await call(`/api/owner/verdict/${linkId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '链接可下载，发布' },
  });
  eq(linkVerdict.data?.status, 'published', '链接条目可发布');
  const linkDetail = await call(`/api/materials/${linkId}`, { session: student });
  eq(linkDetail.data?.item?.content_kind, 'link', '详情标明是链接上传');
  eq(linkDetail.data?.item?.college, '信息学院', '详情带学院');
  eq(linkDetail.data?.item?.course_name, '链接测试课', '详情带课程名');
  eq(linkDetail.data?.item?.material_type, 'lecture_notes', '详情带新类型');
  ok(Boolean(linkDetail.data?.item?.preview_url), '详情带预览图');
  eq(linkDetail.data?.item?.link_form, 'direct', '普通外链标记为其他链接');
  const linkCourseCode = linkDetail.data?.item?.course_code;

  // 每条链接可以带自己的类型 / 课程 / 学院 / 系别 / 标签 / 简介 / 预览图
  const perLinkA = `https://example.com/${RUN}/per-link-a.pdf`;
  const perLinkB = `https://example.com/${RUN}/per-link-b.pdf`;
  const perLink = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 分链接兜底 ${RUN}`,
      material_type: 'lecture_notes',
      links: [
        {
          url: perLinkA,
          title: `E2E 分链接 A ${RUN}`,
          material_type: 'textbook',
          course_name: '分链接课程 A',
          college: '信息学院',
          department: '计算机系',
          tags: ['分链接', 'A'],
          description: 'A 的独立简介',
          preview_url: preview.data.url,
        },
        {
          url: perLinkB,
          title: `E2E 分链接 B ${RUN}`,
          material_type: 'exam_notes',
          course_name: '分链接课程 B',
          college: '数学科学学院',
        },
      ],
      commitments: [true],
    },
  });
  eq(perLink.status, 201, '每条链接可单独提交资料信息');
  eq(perLink.data?.created?.length, 2, '分链接生成两条不同资料');
  const perLinkAId = perLink.data?.created?.[0]?.id;
  const perLinkBId = perLink.data?.created?.[1]?.id;
  for (const id of [perLinkAId, perLinkBId]) {
    await call(`/api/owner/verdict/${id}`, {
      method: 'POST',
      session: admin,
      body: { decision: 'publish', notes: '分链接资料测试' },
    });
  }
  const perLinkADetail = await call(`/api/materials/${perLinkAId}`, { session: student });
  eq(perLinkADetail.data?.item?.material_type, 'textbook', '分链接 A 使用教材类型');
  eq(perLinkADetail.data?.item?.course_name, '分链接课程 A', '分链接 A 使用自己的课程');
  eq(perLinkADetail.data?.item?.college, '信息学院', '分链接 A 使用自己的学院');
  eq(perLinkADetail.data?.item?.department, '计算机系', '分链接 A 使用自己的系别');
  ok(perLinkADetail.data?.item?.tags?.includes('分链接'), '分链接 A 使用自己的标签');
  eq(perLinkADetail.data?.item?.description, 'A 的独立简介', '分链接 A 使用自己的简介');
  ok(Boolean(perLinkADetail.data?.item?.preview_url), '分链接 A 使用自己的预览图');

  const perLinkBDetail = await call(`/api/materials/${perLinkBId}`, { session: student });
  eq(perLinkBDetail.data?.item?.material_type, 'exam_notes', '分链接 B 使用试卷类型');
  eq(perLinkBDetail.data?.item?.course_name, '分链接课程 B', '分链接 B 使用自己的课程');
  eq(perLinkBDetail.data?.item?.college, '数学科学学院', '分链接 B 使用自己的学院');

  // 后台批量一票通过：只处理 pending
  const bulkA = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 批量通过 A ${RUN}`,
      material_type: 'lecture_notes',
      links: [{ url: `https://example.com/${RUN}/bulk-a.pdf`, title: `E2E 批量通过 A ${RUN}` }],
      commitments: [true],
    },
  });
  const bulkB = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 批量通过 B ${RUN}`,
      material_type: 'exam_notes',
      links: [{ url: `https://example.com/${RUN}/bulk-b.pdf`, title: `E2E 批量通过 B ${RUN}` }],
      commitments: [true],
    },
  });
  const bulkAId = bulkA.data?.created?.[0]?.id;
  const bulkBId = bulkB.data?.created?.[0]?.id;
  const bulkApprove = await call('/api/owner/bulk-verdict', {
    method: 'POST',
    session: admin,
    body: { ids: [bulkAId, bulkBId], notes: '批量通过测试' },
  });
  eq(bulkApprove.status, 200, '批量一票通过接口可用');
  eq(bulkApprove.data?.approved?.length, 2, '批量通过两条待审资料');
  const bulkADetail = await call(`/api/materials/${bulkAId}`, { session: student });
  eq(bulkADetail.data?.item?.status, 'published', '批量通过后 A 已发布');
  const bulkAgain = await call('/api/owner/bulk-verdict', {
    method: 'POST',
    session: admin,
    body: { ids: [bulkAId, bulkBId], notes: '重复批量通过测试' },
  });
  eq(bulkAgain.data?.approved?.length, 0, '非待审资料不会重复发布');
  eq(bulkAgain.data?.skipped?.length, 2, '非待审资料被跳过');

  // 仓库首页 / Release 资产分别识别为 repo / release
  const repoSubmit = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 仓库形式 ${RUN}`,
      material_type: 'collection',
      links: [{ url: `https://github.com/octocat/demo-${RUN}`, title: `E2E 仓库形式 ${RUN}` }],
      commitments: [true],
    },
  });
  const repoId = repoSubmit.data?.created?.[0]?.id;
  await call(`/api/owner/verdict/${repoId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '仓库链接测试' },
  });
  const repoDetail = await call(`/api/materials/${repoId}`, { session: student });
  eq(repoDetail.data?.item?.link_form, 'repo', 'GitHub 仓库首页标记为 repo');

  const releaseSubmit = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E Release 形式 ${RUN}`,
      material_type: 'collection',
      links: [
        {
          url: `https://github.com/octocat/Hello-World/releases/download/v1/${RUN}.zip`,
          title: `E2E Release 形式 ${RUN}`,
        },
      ],
      commitments: [true],
    },
  });
  const releaseId = releaseSubmit.data?.created?.[0]?.id;
  await call(`/api/owner/verdict/${releaseId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: 'Release 链接测试' },
  });
  const releaseDetail = await call(`/api/materials/${releaseId}`, { session: student });
  eq(releaseDetail.data?.item?.link_form, 'release', 'Release 链接标记为 release');

  const repoFiltered = await call('/api/materials?size=50&form=repo', { session: student });
  ok(
    (repoFiltered.data?.items ?? []).length > 0 &&
      (repoFiltered.data?.items ?? []).every((x) => x.link_form === 'repo'),
    '链接形式筛选：仓库',
  );

  // 新增「教材」类型：DB CHECK 重建后应能正常写入与筛选
  const textbookSubmit = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 教材类型 ${RUN}`,
      material_type: 'textbook',
      college: '信息学院',
      links: [{ url: `https://example.com/${RUN}/textbook.pdf`, title: `E2E 教材类型 ${RUN}` }],
      commitments: [true],
    },
  });
  eq(textbookSubmit.status, 201, '教材类型可以提交');
  const textbookId = textbookSubmit.data?.created?.[0]?.id;
  await call(`/api/owner/verdict/${textbookId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '教材类型测试' },
  });
  const textbookDetail = await call(`/api/materials/${textbookId}`, { session: student });
  eq(textbookDetail.data?.item?.material_type, 'textbook', '详情返回教材类型');
  const textbookFiltered = await call('/api/materials?size=50&type=textbook', { session: student });
  ok(
    (textbookFiltered.data?.items ?? []).length > 0 &&
      (textbookFiltered.data?.items ?? []).every((x) => x.material_type === 'textbook'),
    '教材类型筛选只返回教材',
  );

  const otherSubmit = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 其他类型 ${RUN}`,
      material_type: 'other',
      college: '信息学院',
      links: [{ url: `https://example.com/${RUN}/other.pdf`, title: `E2E 其他类型 ${RUN}` }],
      commitments: [true],
    },
  });
  eq(otherSubmit.status, 201, '其他类型可以提交');
  const otherId = otherSubmit.data?.created?.[0]?.id;
  await call(`/api/owner/verdict/${otherId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '其他类型测试' },
  });
  const otherDetail = await call(`/api/materials/${otherId}`, { session: student });
  eq(otherDetail.data?.item?.material_type, 'other', '详情返回其他类型');
  const otherFiltered = await call('/api/materials?size=50&type=other', { session: student });
  ok(
    (otherFiltered.data?.items ?? []).length > 0 &&
      (otherFiltered.data?.items ?? []).every((x) => x.material_type === 'other'),
    '其他类型筛选只返回其他',
  );

  // 未填写学院：后端默认归到「其他」；顺便覆盖单条承诺（新前端格式）
  const noCollege = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 默认学院 ${RUN}`,
      material_type: 'lecture_notes',
      links: [{ url: `https://example.com/${RUN}/no-college.pdf`, title: `E2E 默认学院 ${RUN}` }],
      commitments: [true],
    },
  });
  eq(noCollege.status, 201, '单条承诺的链接可以提交');
  const noCollegeId = noCollege.data?.created?.[0]?.id;
  await call(`/api/owner/verdict/${noCollegeId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '默认学院测试' },
  });
  const noCollegeDetail = await call(`/api/materials/${noCollegeId}`, { session: student });
  eq(noCollegeDetail.data?.item?.college, '其他', '未填学院默认为「其他」');

  const collegeFiltered = await call(
    `/api/materials?size=50&college=${encodeURIComponent('信息学院')}`,
    { session: student },
  );
  ok(
    (collegeFiltered.data?.items ?? []).length > 0 &&
      (collegeFiltered.data?.items ?? []).every((x) => x.college === '信息学院'),
    '学院筛选只返回该学院',
  );

  const collegePartial = await call(
    `/api/materials?size=50&college=${encodeURIComponent('信息')}`,
    { session: student },
  );
  ok(
    (collegePartial.data?.items ?? []).length > 0 &&
      (collegePartial.data?.items ?? []).every((x) => (x.college ?? '').includes('信息')),
    '学院支持部分匹配（输入「信息」）',
  );

  const searchByCollege = await call(
    `/api/materials?size=50&q=${encodeURIComponent('信息学院')}`,
    { session: student },
  );
  ok(
    (searchByCollege.data?.items ?? []).some((x) => x.id === linkId),
    '关键词可以匹配学院名',
  );
  const searchByTitle = await call(
    `/api/materials?size=50&q=${encodeURIComponent('E2E 链接 A')}`,
    { session: student },
  );
  ok(
    (searchByTitle.data?.items ?? []).some((x) => x.id === linkId),
    '关键词可以匹配资料名',
  );
  const sortDownloads = await call('/api/materials?size=50&sort=downloads', { session: student });
  const downloadCounts = (sortDownloads.data?.items ?? []).map((x) => x.download_count);
  ok(
    downloadCounts.every((value, index) => index === 0 || downloadCounts[index - 1] >= value),
    '按下载量排序',
  );
  const sortLikes = await call('/api/materials?size=50&sort=likes', { session: student });
  const likeCounts = (sortLikes.data?.items ?? []).map((x) => x.like_count);
  ok(
    likeCounts.every((value, index) => index === 0 || likeCounts[index - 1] >= value),
    '按点赞量排序',
  );

  const collectionSub = await call('/api/submissions/links', {
    method: 'POST',
    session: qa,
    body: {
      title: `E2E 合集资料 ${RUN}`,
      material_type: 'collection',
      college: '信息学院',
      links: [{ url: `https://example.com/${RUN}/collection-sample.pdf` }],
      commitments: [true, true, true],
    },
  });
  const collectionId = collectionSub.data?.created?.[0]?.id;
  ok(Boolean(collectionId), '创建合集条目');
  await call(`/api/owner/verdict/${collectionId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '合集测试发布' },
  });

  const coursePage = await call(`/api/courses/${encodeURIComponent(linkCourseCode)}`);
  eq(coursePage.status, 200, '课程页可公开访问');
  ok((coursePage.data?.items ?? []).some((x) => x.id === linkId), '课程页聚合到这份资料');
  ok((coursePage.data?.stats?.count ?? 0) >= 1, '课程页有统计');
  const linkBId = bulk.data?.created?.[1]?.id;
  ok(Boolean(linkBId), '拿到第二条链接 ID');

  // 审核员修改条目信息，上传者收到定向站内信息
  const reviewerEdit = await call(`/api/review/${linkBId}/meta`, {
    method: 'PATCH',
    session: r1,
    body: {
      title: `审核修改标题 ${RUN}`,
      material_type: 'exam_notes',
      course_name: '编辑测试课',
      college: '信息学院',
      department: '计算机系',
      tags: ['修改', '测试'],
      description: '审核员修改后的简介',
    },
  });
  eq(reviewerEdit.status, 200, '审核员可以修改条目信息');
  ok((reviewerEdit.data?.changed ?? []).includes('title'), '返回改动字段');
  const editedReview = await call(`/api/review/${linkBId}`, { session: r1 });
  eq(editedReview.data?.item?.title, `审核修改标题 ${RUN}`, '审核详情看到新标题');
  eq(editedReview.data?.item?.material_type, 'exam_notes', '类型已修改');
  eq(editedReview.data?.item?.course_name, '编辑测试课', '课程已修改');
  const qaInboxAfterReviewer = await call('/api/messages', { session: qa });
  ok(
    (qaInboxAfterReviewer.data?.items ?? []).some((x) => x.title.includes('审核员调整')),
    '上传者收到审核员修改通知',
  );
  const studentInboxAfterReviewer = await call('/api/messages', { session: student });
  ok(
    !(studentInboxAfterReviewer.data?.items ?? []).some((x) => x.title.includes('审核员调整')),
    '定向通知不会发给其他用户',
  );

  const publishEdited = await call(`/api/owner/verdict/${linkBId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '修改后发布' },
  });
  eq(publishEdited.data?.status, 'published', '审核员修改后的条目可发布');

  const adminEdit = await call(`/api/admin/submissions/${linkBId}/meta`, {
    method: 'PATCH',
    session: admin,
    body: {
      title: `管理员修改标题 ${RUN}`,
      material_type: 'teacher_slides',
      course_name: '管理员课程',
      college: '经济学院',
      department: '统计系',
      tags: ['后台'],
      description: '管理员修改后的简介',
    },
  });
  eq(adminEdit.status, 200, '管理员可以修改已发布条目');
  const adminEditedDetail = await call(`/api/materials/${linkBId}`, { session: admin });
  eq(adminEditedDetail.data?.item?.title, `管理员修改标题 ${RUN}`, '后台修改标题生效');
  eq(adminEditedDetail.data?.item?.material_type, 'teacher_slides', '后台修改类型生效');
  eq(adminEditedDetail.data?.item?.course_name, '管理员课程', '后台修改课程生效');
  const qaInboxAfterAdmin = await call('/api/messages', { session: qa });
  ok(
    (qaInboxAfterAdmin.data?.items ?? []).some((x) => x.title.includes('管理员调整')),
    '上传者收到管理员修改通知',
  );

  // v3：所有者自己上传的条目也要出现在审核页，并能用一票权处理
  const ownLink = `https://example.com/${RUN}/owner-own.pdf`;
  const ownBulk = await call('/api/submissions/links', {
    method: 'POST',
    session: admin,
    body: {
      title: `E2E 所有者自传 ${RUN}`,
      material_type: 'lecture_notes',
      links: [{ url: ownLink }],
      commitments: [true, true, true],
    },
  });
  eq(ownBulk.status, 201, '所有者可以提交链接');
  const ownId = ownBulk.data?.created?.[0]?.id;
  ok(Boolean(ownId), '拿到所有者自己的条目 ID');
  const ownerQueue = await call('/api/review/queue?limit=50', { session: admin });
  ok(
    (ownerQueue.data?.items ?? []).some((x) => x.id === ownId),
    '所有者在审核队列能看到自己的提交',
  );
  const ownDetail = await call(`/api/review/${ownId}`, { session: admin });
  eq(ownDetail.status, 200, '所有者能打开自己条目的审核详情');
  eq(ownDetail.data?.item?.is_mine, true, '详情标明这是自己的条目');
  const ownVerdict = await call(`/api/owner/verdict/${ownId}`, {
    method: 'POST',
    session: admin,
    body: { decision: 'publish', notes: '自己的链接，核对后发布' },
  });
  eq(ownVerdict.data?.status, 'published', '所有者一票发布自己的条目');

  const dw1 = await call(`/api/materials/${linkId}/download`, { session: student });
  eq(dw1.status, 302, '下载跳转');
  eq(dw1.headers.get('location'), linkA, '下载跳转到源链接');
  const after1 = await call(`/api/materials/${linkId}`, { session: student });
  eq(after1.data?.item?.download_count, 1, '下载计数 +1');
  await call(`/api/materials/${linkId}/download`, { session: student });
  const after2 = await call(`/api/materials/${linkId}`, { session: student });
  eq(after2.data?.item?.download_count, 1, '同一用户重复下载不重复计数');

  // 提交者本人下载也应计入一次（此前被错误排除）
  const ownDl = await call(`/api/materials/${linkId}/download`, { session: qa });
  eq(ownDl.status, 302, '提交者本人也可以下载');
  const afterOwn = await call(`/api/materials/${linkId}`, { session: qa });
  eq(afterOwn.data?.item?.download_count, 2, '提交者本人下载也计数一次');
  eq(afterOwn.data?.item?.downloaded_by_me, true, '详情标记本人已下载');

  // v6：下载额度（默认停用；启用后基础 16/150）
  const dqOff = await call('/api/download-quota');
  eq(dqOff.data?.enabled, false, '下载额度默认停用');
  const qOff = await call('/api/me/quota', { session: qa });
  eq(qOff.data?.quota?.enabled, false, '停用时额度接口标记 enabled=false');
  const dqOn = await call('/api/owner/download-quota', {
    method: 'POST',
    session: admin,
    body: { enabled: true },
  });
  eq(dqOn.data?.enabled, true, '所有者可以一键启用下载额度');
  const qaQuota = await call('/api/me/quota', { session: qa });
  eq(qaQuota.data?.quota?.enabled, true, '启用后额度接口标记 enabled=true');
  const qaPublished = qaQuota.data?.quota?.published_count ?? 0;
  eq(
    qaQuota.data?.quota?.daily_limit,
    16 + Math.min(qaPublished * 2, 20),
    '每日额度 = 基础 + 已发布奖励',
  );
  eq(
    qaQuota.data?.quota?.monthly_limit,
    150 + Math.min(qaPublished * 5, 50),
    '每月额度 = 基础 + 已发布奖励',
  );
  ok(qaQuota.data?.quota?.daily_bonus > 0, '已发布资料带来每日上传奖励');

  const quotaUser = await login(`quota+${RUN}@stu.xmu.edu.cn`);
  const quotaMe = await call('/api/me', { session: quotaUser });
  const quotaUserId = quotaMe.data?.user?.id;
  ok(Boolean(quotaUserId), '拿到额度测试用户 ID');
  const q0 = await call('/api/me/quota', { session: quotaUser });
  eq(q0.data?.quota?.daily_limit, 16, '新用户每日基础额度 16');
  eq(q0.data?.quota?.monthly_limit, 150, '新用户每月基础额度 150');
  for (let i = 0; i < 16; i += 1) {
    const r = await call(`/api/materials/${linkId}/download?format=json`, { session: quotaUser });
    eq(r.status, 200, `第 ${i + 1} 次下载在额度内`);
  }
  const quotaFull = await call('/api/me/quota', { session: quotaUser });
  eq(quotaFull.data?.quota?.daily_used, 16, '额度用满 16 次');
  eq(quotaFull.data?.quota?.daily_remaining, 0, '今日剩余 0');
  const blocked = await call(`/api/materials/${linkId}/download?format=json`, { session: quotaUser });
  eq(blocked.status, 429, '第 17 次被每日额度拦住');
  eq(blocked.data?.error?.code, 'DOWNLOAD_LIMIT', '返回 DOWNLOAD_LIMIT');

  const override = await call(`/api/admin/users/${quotaUserId}/quota`, {
    method: 'POST',
    session: admin,
    body: { daily_limit: 100, monthly_limit: 100 },
  });
  eq(override.data?.quota?.daily_limit, 100, '管理员可以把每日额度改为 100');
  eq(override.data?.quota?.monthly_limit, 100, '管理员可以把每月额度改为 100');
  const afterOverride = await call(`/api/materials/${linkId}/download?format=json`, { session: quotaUser });
  eq(afterOverride.status, 200, '提高额度后可以继续下载');

  await call(`/api/admin/users/${quotaUserId}/quota`, {
    method: 'POST',
    session: admin,
    body: { daily_limit: 100, monthly_limit: 1 },
  });
  const monthlyBlocked = await call(`/api/materials/${linkId}/download?format=json`, { session: quotaUser });
  eq(monthlyBlocked.status, 429, '每月额度用完后也会被拦住');
  await call(`/api/admin/users/${quotaUserId}/quota`, {
    method: 'POST',
    session: admin,
    body: { daily_limit: null, monthly_limit: null },
  });
  const quotaRestored = await call('/api/me/quota', { session: quotaUser });
  eq(quotaRestored.data?.quota?.daily_limit, 16, '清空覆盖后恢复自动额度');
  const dqBackOff = await call('/api/owner/download-quota', {
    method: 'POST',
    session: admin,
    body: { enabled: false },
  });
  eq(dqBackOff.data?.enabled, false, '所有者可以一键停用下载额度');

  const likeOn = await call(`/api/materials/${linkId}/like`, { method: 'POST', session: student });
  eq(likeOn.data?.liked, true, '可以点赞');
  eq(likeOn.data?.like_count, 1, '点赞计数 +1');
  const likeOff = await call(`/api/materials/${linkId}/like`, { method: 'POST', session: student });
  eq(likeOff.data?.liked, false, '可以取消点赞');
  eq(likeOff.data?.like_count, 0, '取消后计数回 0');

  const msg = await call('/api/owner/messages', {
    method: 'POST',
    session: admin,
    body: { title: `E2E 通知 ${RUN}`, body: '这是一条端到端测试通知。' },
  });
  eq(msg.status, 201, '所有者可以发站内信息');
  const inbox = await call('/api/messages', { session: student });
  ok(
    (inbox.data?.items ?? []).some((x) => x.title === `E2E 通知 ${RUN}` && !x.read),
    '用户收到未读信息',
  );
  const unread = await call('/api/messages/unread', { session: student });
  ok((unread.data?.unread ?? 0) >= 1, '未读计数');
  await call(`/api/messages/${msg.data.id}/read`, { method: 'POST', session: student });
  const inbox2 = await call('/api/messages', { session: student });
  ok(
    (inbox2.data?.items ?? []).some((x) => x.title === `E2E 通知 ${RUN}` && x.read),
    '已读状态写回',
  );
  const nonOwnerMsg = await call('/api/owner/messages', {
    method: 'POST',
    session: student,
    body: { title: 'x', body: 'y' },
  });
  eq([403, 404].includes(nonOwnerMsg.status), true, '非所有者不能发信息');

  // v5：意见建议（右下角入口的后端）
  const sug = await call('/api/suggestions', {
    method: 'POST',
    session: student,
    body: { content: `E2E 建议：希望增加夜间模式快捷键 ${RUN}`, contact: 'e2e@example.com' },
  });
  eq(sug.status, 201, '登录用户可以提交建议');
  const sugList = await call('/api/admin/suggestions', { session: admin });
  const sugRow = (sugList.data?.items ?? []).find((x) => x.content.includes(RUN));
  ok(Boolean(sugRow), '管理员能看到建议');
  eq(sugRow?.contact, 'e2e@example.com', '建议联系方式保留');
  eq(sugRow?.edu_email, '***@stu.xmu.edu.cn', '建议列表不显示学号');
  const sugRead = await call(`/api/admin/suggestions/${sugRow?.id}/status`, {
    method: 'POST',
    session: admin,
    body: { status: 'read' },
  });
  eq(sugRead.data?.status, 'read', '建议可以标为已读');

  const stats = await call('/api/me/stats', { session: qa });
  eq(stats.status, 200, '可以读贡献统计');
  const expectedBadge =
    (stats.data?.uploads ?? 0) >= 50 || (stats.data?.likes ?? 0) >= 300
      ? '无尽灯'
      : (stats.data?.uploads ?? 0) >= 20 || (stats.data?.likes ?? 0) >= 100
        ? '掌灯'
        : (stats.data?.uploads ?? 0) >= 5 || (stats.data?.likes ?? 0) >= 20
          ? '传灯人'
          : '新灯';
  eq(stats.data?.badge?.name, expectedBadge, '贡献徽章按上传/获赞计算');

  const broken1 = await call(`/api/materials/${linkId}/broken`, { method: 'POST', session: student });
  const broken2 = await call(`/api/materials/${linkId}/broken`, { method: 'POST', session: admin });
  eq(broken1.data?.suspended, false, '两个人报告不自动下架');
  eq(broken2.data?.reports, 2, '报告计数到 2');
  const broken3 = await call(`/api/materials/${linkId}/broken`, { method: 'POST', session: r1 });
  eq(broken3.data?.suspended, true, '第三个人报告自动下架');
  const afterBroken = await call(`/api/materials/${linkId}`, { session: admin });
  eq(afterBroken.data?.item?.status, 'suspended', '条目已挂起');

  section('M5 管理后台其它动作');
  const force = await call(`/api/admin/submissions/${zId}/status`, {
    method: 'POST',
    session: admin,
    body: { status: 'removed', reason: 'E2E：授权已撤回，正式下架' },
  });
  eq(force.status, 200, '管理员可强制改状态');
  const auditPublish = await call('/api/admin/audit?action=publish', { session: admin });
  ok((auditPublish.data?.total ?? 0) >= 1, '审计日志记录了自动发布（INV-9）');
  const auditSusp = await call('/api/admin/audit?action=rights_claim_auto_suspend', { session: admin });
  ok((auditSusp.data?.total ?? 0) >= 2, '审计日志记录了投诉自动下架');
  const auditArb = await call('/api/admin/audit?action=arbitrate_publish', { session: admin });
  ok((auditArb.data?.total ?? 0) >= 1, '审计日志记录了仲裁');
  const auditForce = await call('/api/admin/audit?action=force_status', { session: admin });
  ok((auditForce.data?.total ?? 0) >= 1, '审计日志记录了强制改状态');
  const users = await call('/api/admin/users?q=dev', { session: admin });
  ok((users.data?.items ?? []).length >= 1, '用户列表可按关键字搜索');
  ok(
    (users.data?.items ?? []).every((u) => !('github_login' in u)),
    '用户列表不再返回 GitHub 字段',
  );
  ok(
    (users.data?.items ?? []).some((u) => typeof u.edu_email === 'string' && u.edu_email.includes('@')),
    '用户列表返回完整邮箱',
  );
  ok(
    (users.data?.items ?? []).every((u) => 'display_name' in u),
    '用户列表返回用户名',
  );
  const manyUsers = await call('/api/admin/users?limit=100', { session: admin });
  eq(manyUsers.status, 200, '后台用户列表一次取 100 条不报错');
  const overview = await call('/api/admin/overview', { session: admin });
  ok(typeof overview.data?.stats?.pending === 'number', '后台总览返回计数');
  const detailPage = await call(`/m/${subId}`, { session: observer });
  eq(detailPage.status, 200, '资料详情页可直达');
  const inAuditForce = await call(`/api/admin/audit?target_id=${zId}`, { session: admin });
  ok((inAuditForce.data?.items ?? []).length >= 1, '可按目标查审计日志');

  // v5：首页公告由后台直接编辑，访客可读
  const annSet = await call('/api/owner/announcement', {
    method: 'POST',
    session: admin,
    body: { title: `E2E 公告 ${RUN}`, body: '公告第一行\n公告第二行' },
  });
  eq(annSet.status, 200, '所有者可以保存首页公告');
  const annGet = await call('/api/announcement');
  eq(annGet.data?.announcement?.title, `E2E 公告 ${RUN}`, '访客能看到新公告');
  eq(annGet.data?.announcement?.body, '公告第一行\n公告第二行', '公告换行保留');
  const annClear = await call('/api/owner/announcement', { method: 'DELETE', session: admin });
  eq(annClear.status, 200, '所有者可以清空公告');
  const annEmpty = await call('/api/announcement');
  eq(annEmpty.data?.announcement, null, '清空后公告为空');

  // v5：上传助手下载链接由后台管理
  const up0 = await call('/api/uploader');
  eq(up0.data?.url, '/downloads/chuandeng-uploader.zip', '默认上传助手下载地址');
  const upSet = await call('/api/owner/uploader', {
    method: 'POST',
    session: admin,
    body: { url: 'https://example.com/chuandeng-uploader.zip' },
  });
  eq(upSet.data?.url, 'https://example.com/chuandeng-uploader.zip', '所有者可以改上传助手链接');
  eq(upSet.data?.custom, true, '标记为自定义链接');
  const upGet = await call('/api/uploader');
  eq(upGet.data?.url, 'https://example.com/chuandeng-uploader.zip', '公开接口返回新链接');
  const upReset = await call('/api/owner/uploader', { method: 'DELETE', session: admin });
  eq(upReset.data?.url, '/downloads/chuandeng-uploader.zip', '可以恢复默认上传助手链接');

  // v5：每日链接提交额度默认 100，可在后台修改
  const limitDefault = await call('/api/link-limit');
  eq(limitDefault.data?.limit, 100, '每日链接额度默认 100');
  const quota0 = await call('/api/me/link-quota', { session: student });
  eq(quota0.data?.limit, 100, '用户额度接口返回 100');
  const limitSet = await call('/api/owner/link-limit', {
    method: 'POST',
    session: admin,
    body: { limit: 2 },
  });
  eq(limitSet.data?.limit, 2, '所有者可以把每日额度改为 2');
  const tooManyLinks = await call('/api/submissions/links', {
    method: 'POST',
    session: student,
    body: {
      title: `额度拦截测试 ${RUN}`,
      material_type: 'lecture_notes',
      links: [
        { url: `https://example.com/limit-${RUN}-1.pdf` },
        { url: `https://example.com/limit-${RUN}-2.pdf` },
        { url: `https://example.com/limit-${RUN}-3.pdf` },
      ],
      commitments: [true, true, true],
    },
  });
  eq(tooManyLinks.status, 429, '超过每日链接额度被拦截');
  eq(tooManyLinks.data?.error?.code, 'LINK_LIMIT', '返回 LINK_LIMIT');
  const limitReset = await call('/api/owner/link-limit', { method: 'DELETE', session: admin });
  eq(limitReset.data?.limit, 100, '可以恢复默认每日链接额度');

  section('题库为空时自动转正（免答）');
  const allQuestions = await call('/api/owner/quiz/questions', { session: admin });
  for (const q of allQuestions.data?.items ?? []) {
    if (!q.active) continue;
    await call(`/api/owner/quiz/questions/${q.id}`, {
      method: 'PATCH',
      session: admin,
      body: {
        question: q.question,
        options: q.options,
        correct_index: q.correct_index,
        explanation: q.explanation,
        position: q.position,
        active: false,
      },
    });
  }
  const autoEmail = `dev.quiz.auto+${RUN}@stu.xmu.edu.cn`;
  const autoUser = await login(autoEmail);
  const autoSheet = await call('/api/quiz', { session: autoUser });
  eq(autoSheet.data?.auto_promoted, true, '题库为空时打开答题页自动转正');
  eq(autoSheet.data?.required, false, '自动转正后不再要求答题');
  const autoMe = await call('/api/me', { session: autoUser });
  eq(autoMe.data?.user?.probation, false, '自动转正后身份为正式');
  const autoAudit = await call('/api/admin/audit?action=quiz_auto_promoted', { session: admin });
  ok((autoAudit.data?.total ?? 0) >= 1, '自动转正写入审计日志（INV-9）');
  const auditSearch = await call('/api/admin/audit?q=quiz_auto_promoted', { session: admin });
  ok(
    (auditSearch.data?.items ?? []).some((a) => a.action === 'quiz_auto_promoted'),
    '审计日志支持关键词搜索',
  );
  ok(
    (auditSearch.data?.items ?? []).every((a) => 'actor_label' in a && 'target_label' in a),
    '审计日志返回操作人与目标名称',
  );

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  if (fail > 0) {
    console.log('失败项：');
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('E2E 中断：', err);
  process.exit(1);
});
