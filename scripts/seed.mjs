#!/usr/bin/env node
/**
 * 种子数据导入脚本（M7）。
 *
 * 只做一件事：把**人工整理、已经走完审核**的数据写进 D1。
 * 不做任何抓取、发现、自动收录（INV-3）。导入的每条记录都必须带 source_note，
 * 说明数据来源，否则脚本直接拒绝执行。
 *
 * 用法：
 *   node scripts/seed.mjs --local --file fixtures/dev-seed.json
 *   node scripts/seed.mjs --remote --file seed/prod-seed.json
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const local = args.includes('--local');
const remote = args.includes('--remote');
const fileArg = args.indexOf('--file');
const file = fileArg >= 0 ? args[fileArg + 1] : null;
const dryRun = args.includes('--dry-run');

if ((!local && !remote) || !file) {
  console.error('用法: node scripts/seed.mjs --local|--remote --file <json> [--dry-run]');
  process.exit(1);
}
if (local && remote) {
  console.error('--local 与 --remote 只能选一个');
  process.exit(1);
}

const data = JSON.parse(readFileSync(resolve(file), 'utf8'));
const errors = [];

function uuidFrom(seed) {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const n = (v) => (v === null || v === undefined ? 'NULL' : String(Number(v)));
const j = (v) => (v === null || v === undefined ? 'NULL' : q(JSON.stringify(v)));

const now = Math.floor(Date.now() / 1000);
const lines = [];
lines.push('PRAGMA foreign_keys = ON;');

const users = data.users ?? [];
for (const u of users) {
  if (!u.email || !/@stu\.xmu\.edu\.cn$/.test(u.email)) {
    errors.push(`用户邮箱不合法或不是校园邮箱: ${u.email}`);
    continue;
  }
  const id = u.id ?? uuidFrom(`user:${u.email}`);
  const studentId = u.student_id ?? u.email.split('@')[0];
  const enroll = /^\d{4}/.test(studentId) ? Number(studentId.slice(0, 4)) : null;
  lines.push(
    `INSERT OR IGNORE INTO users (id, edu_email, student_id, github_login, display_name, avatar, enroll_year, college_code, role, status, is_owner, probation, created_at, last_login_at) VALUES (${q(id)}, ${q(u.email.toLowerCase())}, ${q(studentId)}, ${q(u.github_login ?? null)}, ${q(u.display_name ?? null)}, NULL, ${n(enroll)}, NULL, ${q(u.role ?? 'student')}, 'active', ${u.is_owner === true ? 1 : 0}, ${u.probation === true ? 1 : 0}, ${n(u.created_at ?? now)}, NULL);`,
  );
}

const courses = data.courses ?? [];
for (const c of courses) {
  if (!c.code || !c.name) {
    errors.push(`课程缺少 code 或 name: ${JSON.stringify(c)}`);
    continue;
  }
  lines.push(
    `INSERT OR IGNORE INTO courses (code, name, college, aliases, created_at) VALUES (${q(c.code)}, ${q(c.name)}, ${q(c.college ?? null)}, ${j(c.aliases ?? null)}, ${n(now)});`,
  );
}

const whitelist = data.teacher_whitelist ?? [];
for (const w of whitelist) {
  if (!w.course_code || !w.teacher_name) {
    errors.push(`教师授权缺少 course_code/teacher_name: ${JSON.stringify(w)}`);
    continue;
  }
  if (!w.evidence_url && !w.evidence_note) {
    errors.push(`教师授权缺少凭证（链接或口头记录）: ${w.course_code} ${w.teacher_name}`);
    continue;
  }
  const id = w.id ?? uuidFrom(`wl:${w.course_code}:${w.teacher_name}`);
  lines.push(
    `INSERT OR IGNORE INTO teacher_whitelist (id, course_code, teacher_name, evidence_url, evidence_note, granted_by, created_at, status) VALUES (${q(id)}, ${q(w.course_code)}, ${q(w.teacher_name)}, ${q(w.evidence_url ?? null)}, ${q(w.evidence_note ?? null)}, ${q(w.granted_by ?? null)}, ${n(now)}, 'active');`,
  );
}

const quizQuestions = data.quiz_questions ?? [];
for (const item of quizQuestions) {
  if (!item.question || typeof item.question !== 'string') {
    errors.push('题目缺少 question');
    continue;
  }
  if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 6) {
    errors.push(`题目选项需为 2–6 个：${item.question}`);
    continue;
  }
  if (
    typeof item.correct_index !== 'number' ||
    !Number.isInteger(item.correct_index) ||
    item.correct_index < 0 ||
    item.correct_index >= item.options.length
  ) {
    errors.push(`题目 correct_index 越界：${item.question}`);
    continue;
  }
  const id = item.id ?? uuidFrom(`quiz:${item.question}`);
  lines.push(
    `INSERT OR IGNORE INTO quiz_questions (id, question, options, correct_index, explanation, position, active, created_at, updated_at)
     VALUES (${q(id)}, ${q(item.question)}, ${q(JSON.stringify(item.options))}, ${n(item.correct_index)}, ${q(item.explanation ?? null)}, ${n(item.position ?? 0)}, 1, ${n(now)}, ${n(now)});`,
  );
}

const submissions = data.submissions ?? [];for (const s of submissions) {
  const problems = [];
  if (!s.title) problems.push('缺少 title');
  if (!s.course_code) problems.push('缺少 course_code');
  if (!s.submitter_email) problems.push('缺少 submitter_email');
  if (!s.sha256 || !/^[0-9a-f]{64}$/.test(s.sha256)) problems.push('sha256 需为 64 位小写十六进制');
  if (!s.tag || !/^[a-z0-9][a-z0-9-]{0,62}-v\d+$/.test(s.tag)) problems.push(`tag 不符合规范: ${s.tag}`);
  if (!s.asset_name || !/^[a-z0-9][a-z0-9.-]{0,198}\.[a-z0-9]{1,10}$/.test(s.asset_name)) {
    problems.push(`资产名不符合规范: ${s.asset_name}`);
  }
  if (!['lecture_notes', 'textbook_notes', 'exam_notes', 'teacher_slides', 'textbook', 'other'].includes(s.material_type)) {
    problems.push('material_type 必须是六类之一');
  }
  if (!['self_authored', 'public_license', 'teacher_authorized', 'third_party_permission'].includes(s.source_type)) {
    problems.push('source_type 必须显式给出');
  }
  if (!s.source_note) problems.push('缺少 source_note（数据来源说明，M7 验收要求可追溯）');
  if (!s.asset_size || s.asset_size <= 0) problems.push('asset_size 不合法');
  if (!s.repo_owner || !s.repo_name) problems.push('缺少 repo_owner / repo_name');
  if (problems.length) {
    errors.push(`${s.title ?? '(无标题)'}: ${problems.join('；')}`);
    continue;
  }
  const submitterId = uuidFrom(`user:${s.submitter_email.toLowerCase()}`);
  const id = s.id ?? uuidFrom(`sub:${s.sha256}`);
  const publishedAt = s.status === 'published' ? Math.floor(new Date(s.published_at ?? Date.now()).getTime() / 1000) : null;
  const download = `https://github.com/${s.repo_owner}/${s.repo_name}/releases/tag/${s.tag}`;
  lines.push(
    `INSERT OR IGNORE INTO submissions (
      id, submitter_id, status, repo_owner, repo_name, tag, asset_id, asset_name, asset_size, sha256, download_url,
      title, description, course_code, course_name, teacher, term, material_type, quoted_sources, tags,
      source_type, evidence_url, license_declared, declared_at, declared_ip, review_deadline, needs_arbitration,
      verify_warnings, verify_mocked, verified_at, content_kind, source_url, college, department, preview_url,
      download_count, like_count, batch_id, created_at, updated_at, published_at
    ) VALUES (
      ${q(id)}, ${q(submitterId)}, ${q(s.status ?? 'published')}, ${q(s.repo_owner)}, ${q(s.repo_name)}, ${q(s.tag)}, NULL, ${q(s.asset_name)}, ${n(s.asset_size)}, ${q(s.sha256)}, ${q(download)},
      ${q(s.title)}, ${q(s.description ?? null)}, ${q(s.course_code)}, ${q(s.course_name ?? null)}, ${q(s.teacher ?? null)}, ${q(s.term)}, ${q(s.material_type)}, ${j(s.quoted_sources ?? null)}, ${j(s.tags ?? null)},
      ${q(s.source_type)}, ${q(s.evidence_url ?? null)}, 1, ${n(now)}, '0.0.0.0', NULL, 0,
      ${q(JSON.stringify(['SEED_IMPORT']))}, 0, ${n(now)}, 'github', ${q(download)}, ${q(s.college ?? null)}, ${q(s.department ?? null)}, ${q(s.preview_url ?? null)},
      ${n(s.download_count ?? 0)}, ${n(s.like_count ?? 0)}, NULL, ${n(now)}, ${n(now)}, ${n(publishedAt)}
    );`,
  );
  lines.push(
    `INSERT INTO audit_log (actor_id, action, target_type, target_id, payload, created_at) VALUES (NULL, 'seed_import', 'submission', ${q(id)}, ${q(JSON.stringify({ source_note: s.source_note, source_file: file, title: s.title }))}, ${n(now)});`,
  );
}

if (errors.length) {
  console.error('种子数据校验失败，未写入任何内容：');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

mkdirSync('.tmp', { recursive: true });
const out = resolve('.tmp/seed.sql');
writeFileSync(out, lines.join('\n'), 'utf8');
console.log(
  `已生成 SQL：${out}（${users.length} 用户 / ${courses.length} 课程 / ${submissions.length} 条目 / ${whitelist.length} 授权 / ${quizQuestions.length} 题目）`,
);

if (dryRun) {
  console.log('--dry-run：只生成 SQL，不写数据库。');
  process.exit(0);
}

const target = local ? '--local' : '--remote';
const wranglerBin = resolve('node_modules/wrangler/bin/wrangler.js');
execFileSync(
  process.execPath,
  [wranglerBin, 'd1', 'execute', 'chuandeng', target, `--file=${out}`, '--yes'],
  { stdio: 'inherit' },
);
console.log('种子数据已写入。所有条目都带 seed_import 审计记录。');
