import type { Env } from '../env';
import { fail } from '../lib/http';

const EDU_RE = /^[a-z0-9][a-z0-9._%+-]{0,63}@(?:stu\.)?xmu\.edu\.cn$/;

/** 大小写与空格归一化；放行 @stu.xmu.edu.cn 与 @xmu.edu.cn */
export function normalizeEduEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.replace(/\s+/g, '').toLowerCase();
  if (!EDU_RE.test(email)) return null;
  return email;
}

export function isEduEmail(email: string): boolean {
  return EDU_RE.test(email);
}

async function sendMail(env: Env, args: { to: string; subject: string; html: string; text: string }): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const from = env.RESEND_FROM || '传灯 <no-reply@chuandeng.xyz>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [args.to],
        subject: args.subject,
        html: args.html,
        text: args.text,
        // 不设置 reply_to：默认回复会进 no-reply@，避免把任何个人邮箱暴露给收件人
        headers: {
          'X-Auto-Response-Suppress': 'All',
          'Auto-Submitted': 'auto-generated',
          'X-Entity-Ref-ID': crypto.randomUUID(),
        },
      }),
    });
    if (!res.ok) {
      console.error('resend failed', res.status, await res.text().catch(() => ''));
      return false;
    }
    return true;
  } catch (err) {
    console.error('resend network error', err);
    return false;
  }
}

export async function sendOtpEmail(env: Env, to: string, code: string): Promise<{ sent: boolean }> {
  const text = [
    '传灯 · 登录验证码',
    '',
    `你的验证码是：${code}`,
    '10 分钟内有效。如果不是你本人操作，忽略这封邮件即可。',
    '',
    '如果这封邮件进了垃圾箱，请点「不是垃圾邮件」，并把发件人加入白名单。',
    '',
    '传灯不存储任何资料文件，只保存索引信息。',
  ].join('\n');
  const html = `<div lang="zh-CN" style="font-family:system-ui,sans-serif;line-height:1.7;color:#1f2328">
    <p>你的登录验证码是：</p>
    <p style="font-size:28px;letter-spacing:6px;font-weight:700">${code}</p>
    <p style="color:#666">10 分钟内有效。如果不是你本人操作，忽略这封邮件即可。</p>
    <p style="color:#666">如果这封邮件进了垃圾箱，请点「不是垃圾邮件」，并把发件人加入白名单。</p>
    <hr style="border:none;border-top:1px solid #eee">
    <p style="color:#999;font-size:13px">传灯 · 厦大学生学习资料索引 · 不存储任何文件</p>
  </div>`;
  const ok = await sendMail(env, { to, subject: `传灯登录验证码 ${code}`, html, text });
  return { sent: ok };
}

export async function sendRightsReceipt(
  env: Env,
  to: string,
  ticket: string,
  submissionTitle: string,
): Promise<boolean> {
  const text = [
    `传灯已收到你的权利投诉，工单号：${ticket}`,
    '',
    `被投诉条目：${submissionTitle}`,
    '该条目已立即暂时下架。我们会在 24 小时内响应，48 小时内处置完毕。',
    '',
    `查询进度：https://chuandeng.xyz/rights?ticket=${ticket}`,
    '补充材料请通过 https://chuandeng.xyz/rights 重新提交，并注明原工单号。',
  ].join('\n');
  return sendMail(env, {
    to,
    subject: `【传灯】权利投诉已受理 ${ticket}`,
    text,
    html: `<div style="font-family:system-ui,sans-serif;line-height:1.7"><p>传灯已收到你的权利投诉，工单号：<b>${ticket}</b></p><p>被投诉条目：${submissionTitle}</p><p>该条目已<strong>立即暂时下架</strong>。我们会在 24 小时内响应，48 小时内处置完毕。</p><p>查询进度：<a href="https://chuandeng.xyz/rights?ticket=${ticket}">https://chuandeng.xyz/rights?ticket=${ticket}</a></p><p style="color:#888;font-size:13px">补充材料请通过 https://chuandeng.xyz/rights 重新提交，并注明原工单号。</p></div>`,
  });
}

export async function sendSubmitterNotice(
  env: Env,
  to: string,
  args: { title: string; ticket: string },
): Promise<boolean> {
  const text = [
    '传灯通知：你提交的资料被权利人投诉，条目已暂时下架。',
    '',
    `条目：${args.title}`,
    `工单号：${args.ticket}`,
    '',
    '请在 48 小时内说明来源并提供凭证。逾期按违规处理。',
    '说明方式：登录后在站内「提建议」提交，并注明工单号。',
  ].join('\n');
  return sendMail(env, {
    to,
    subject: '【传灯】你的条目被投诉并暂时下架',
    text,
    html: `<div style="font-family:system-ui,sans-serif;line-height:1.7"><p>你提交的资料被权利人投诉，条目已<strong>暂时下架</strong>。</p><p>条目：${args.title}<br>工单号：${args.ticket}</p><p>请在 48 小时内说明来源并提供凭证。逾期按违规处理。</p><p style="color:#666;font-size:13px">说明方式：登录后在站内「提建议」提交，并注明工单号。</p></div>`,
  });
}

export function requireMailConfig(env: Env): void {
  if (!env.RESEND_API_KEY) {
    fail(503, 'INTERNAL', '邮件服务未配置（RESEND_API_KEY 缺失），暂时无法发送验证码');
  }
}
