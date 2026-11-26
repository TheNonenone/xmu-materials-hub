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
      commitments: [true, true, true, true],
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

  section('M6 浏览与搜索');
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
  const users = await call('/api/admin/users?q=e2e', { session: admin });
  ok((users.data?.items ?? []).length >= 1, '用户列表可按关键字搜索');
  const overview = await call('/api/admin/overview', { session: admin });
  ok(typeof overview.data?.stats?.pending === 'number', '后台总览返回计数');
  const detailPage = await call(`/m/${subId}`, { session: observer });
  eq(detailPage.status, 200, '资料详情页可直达');
  const inAuditForce = await call(`/api/admin/audit?target_id=${zId}`, { session: admin });
  ok((inAuditForce.data?.items ?? []).length >= 1, '可按目标查审计日志');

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
