#!/usr/bin/env node
/**
 * 授予角色（主要用于第一个管理员 / 审核员）。
 *
 * 站内没有自助申请入口，角色只能由管理员授予；但"第一个管理员"没有来源，
 * 所以上线时用这个脚本直接在 D1 上改一次，并留一条审计记录。
 *
 * 用法：
 *   node scripts/grant-role.mjs --email you@stu.xmu.edu.cn --role admin
 *   node scripts/grant-role.mjs --email TA@stu.xmu.edu.cn --role reviewer --remote
 *
 * 前提：该邮箱已经用校园邮箱登录过一次（users 表里有记录）。
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}

const email = (arg('--email') ?? '').toLowerCase().trim();
const role = arg('--role') ?? 'reviewer';
const remote = args.includes('--remote');
const owner = args.includes('--owner');

if (!email || !/@stu\.xmu\.edu\.cn$/.test(email)) {
  console.error(
    '用法: node scripts/grant-role.mjs --email <校园邮箱> --role <student|reviewer|admin> [--owner] [--remote]',
  );
  process.exit(1);
}
if (!['student', 'reviewer', 'admin'].includes(role)) {
  console.error('角色只能是 student / reviewer / admin');
  process.exit(1);
}
if (owner && role !== 'admin') {
  console.error('--owner 必须配合 --role admin 使用');
  process.exit(1);
}

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sql = [
  `UPDATE users SET role = ${q(role)}, probation = 0${owner ? ', is_owner = 1' : ''} WHERE edu_email = ${q(email)};`,
  `INSERT INTO audit_log (actor_id, action, target_type, target_id, payload, created_at)
   SELECT NULL, ${owner ? "'grant_owner_bootstrap'" : "'grant_role_bootstrap'"}, 'user', id, ${q(
     JSON.stringify({ role, email, is_owner: owner, via: 'scripts/grant-role.mjs' }),
   )}, CAST(strftime('%s','now') AS INTEGER)
   FROM users WHERE edu_email = ${q(email)};`,
  `SELECT edu_email, role, is_owner, probation FROM users WHERE edu_email = ${q(email)};`,
].join('\n');

const wranglerBin = resolve('node_modules/wrangler/bin/wrangler.js');
execFileSync(
  process.execPath,
  [
    wranglerBin,
    'd1',
    'execute',
    'chuandeng-db',
    remote ? '--remote' : '--local',
    `--command=${sql}`,
    '--yes',
  ],
  { stdio: 'inherit' },
);
console.log(`已完成：${email} → ${role}。如果上面没有回显该邮箱，说明这个邮箱还没登录过，先让对方登录一次再来。`);
