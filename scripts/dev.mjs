#!/usr/bin/env node
/**
 * 本地开发启动器。
 *
 * 线上配置的 `routes`（custom_domain）会让 `wrangler dev` 把请求 URL 改写成
 * chuandeng.xyz，导致「只允许 localhost 开开发模式」的闸门失效。
 * 这里生成一份去掉 routes 的临时配置给本地用，线上配置保持原样。
 *
 * 用法：node scripts/dev.mjs [wrangler dev 的其它参数]
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const srcPath = resolve('wrangler.jsonc');
const outPath = resolve('wrangler.dev.jsonc');
const src = readFileSync(srcPath, 'utf8');

/** 找顶层 "routes": [ ... ] 并整段删掉（含前导逗号），字符串感知的括号匹配 */
function stripRoutes(text) {
  const keyIdx = text.indexOf('"routes"');
  if (keyIdx < 0) return text;
  const arrStart = text.indexOf('[', keyIdx);
  if (arrStart < 0) return text;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = arrStart; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        let start = keyIdx;
        let k = start - 1;
        while (k >= 0 && /\s/.test(text[k])) k -= 1;
        if (text[k] === ',') start = k;
        const end = i + 1;
        return text.slice(0, start) + text.slice(end);
      }
    }
  }
  return text;
}

writeFileSync(outPath, stripRoutes(src), 'utf8');
console.log(`[dev] 已生成 ${outPath}（移除 custom_domain routes，保留其它配置）`);

const wranglerBin = resolve('node_modules/wrangler/bin/wrangler.js');
const child = spawn(process.execPath, [wranglerBin, 'dev', '-c', outPath, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
});
child.on('exit', (code) => process.exit(code ?? 0));
