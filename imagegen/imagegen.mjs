#!/usr/bin/env node
// imagegen：调用 OpenAI 标准图片接口（/images/generations、/images/edits）的独立命令行工具。
// 只用 Node 22 内置模块，无需安装依赖。用法见 README.md，或运行 `node imagegen.mjs --help`。

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));

const HELP = `
imagegen —— OpenAI 标准图片接口命令行工具

用法:
  node imagegen.mjs generate --prompt "..." [选项]
  node imagegen.mjs edit --image a.png [--image b.png ...] --prompt "..." [选项]

提示词:
  --prompt <文本>          提示词
  --prompt-file <路径>     从文件读取提示词（UTF-8），与 --prompt 二选一

接口参数（不传则不发送，由服务端用默认值）:
  --model <名称>           覆盖配置里的模型
  --n <数量>               每次请求生成几张
  --size <宽x高>           例如 1024x1024、1536x1024、auto
  --quality <值>           例如 low / medium / high / auto
  --background <值>        例如 transparent / opaque / auto
  --format <值>            output_format：png / jpeg / webp
  --param key=value        追加任意参数，可重复；值会尝试按 JSON 解析

edit 专用:
  --image <路径>           参考图，可重复传多张
  --mask <路径>            遮罩图（局部重绘）

输出:
  --out <目录>             保存目录，默认为工具目录下的 output/
  --name <前缀>            文件名前缀，默认 img
  --repeat <次数>          重复请求几次（服务端忽略 n 时用它凑数量），默认 1

其他:
  --config <路径>          配置文件，默认为工具目录下的 config.json
  --timeout <秒>           单次请求超时，默认取配置里的 timeout_sec，再默认 600
  --help                   显示本帮助
`;

// ---------- 参数解析 ----------

const REPEATABLE = new Set(['image', 'param']);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { image: [], param: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) throw new Error(`无法识别的参数：${arg}`);
    const key = arg.slice(2);
    if (key === 'help') {
      opts.help = true;
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`参数 --${key} 缺少值`);
    i++;
    if (REPEATABLE.has(key)) opts[key].push(value);
    else opts[key] = value;
  }
  return { command, opts };
}

function loadConfig(configPath) {
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `找不到配置文件：${configPath}\n请把 config.example.json 复制为 config.json，并填入 base_url、api_key、model。`,
    );
  }
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  for (const k of ['base_url', 'api_key', 'model']) {
    if (!cfg[k]) throw new Error(`配置文件缺少 ${k}：${configPath}`);
  }
  if (!/^https?:\/\//.test(cfg.base_url)) {
    throw new Error(`base_url 必须以 http:// 或 https:// 开头，现在是：${cfg.base_url}`);
  }
  return cfg;
}

function buildParams(opts, model) {
  const params = { model };
  const map = { n: 'n', size: 'size', quality: 'quality', background: 'background', format: 'output_format' };
  for (const [opt, field] of Object.entries(map)) {
    if (opts[opt] !== undefined) params[field] = opt === 'n' ? Number(opts[opt]) : opts[opt];
  }
  for (const kv of opts.param) {
    const idx = kv.indexOf('=');
    if (idx <= 0) throw new Error(`--param 格式应为 key=value：${kv}`);
    const k = kv.slice(0, idx);
    const raw = kv.slice(idx + 1);
    try {
      params[k] = JSON.parse(raw);
    } catch {
      params[k] = raw;
    }
  }
  return params;
}

// ---------- HTTP ----------

function request(urlStr, { method = 'GET', headers = {}, body, timeoutMs }) {
  const url = new URL(urlStr);
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`请求超时（${timeoutMs / 1000} 秒）`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

function multipart(fields, files) {
  const boundary = '----imagegen' + randomBytes(12).toString('hex');
  const parts = [];
  for (const [name, value] of Object.entries(fields)) {
    const v = typeof value === 'string' ? value : JSON.stringify(value);
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${v}\r\n`));
  }
  for (const f of files) {
    const type = MIME[path.extname(f.path).toLowerCase()] || 'application/octet-stream';
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${path.basename(f.path)}"\r\nContent-Type: ${type}\r\n\r\n`,
      ),
      fs.readFileSync(f.path),
      Buffer.from('\r\n'),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

// ---------- 结果保存 ----------

function sniffExt(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return 'bin';
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function saveResults(json, { outDir, name, meta, timeoutMs }) {
  const items = Array.isArray(json.data) ? json.data : [];
  if (items.length === 0) throw new Error(`响应里没有图片数据：${JSON.stringify(json).slice(0, 500)}`);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = timestamp();
  const saved = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let buf;
    if (item.b64_json) {
      buf = Buffer.from(item.b64_json, 'base64');
    } else if (item.url) {
      const res = await request(item.url, { timeoutMs });
      if (res.status !== 200) throw new Error(`下载图片失败（HTTP ${res.status}）：${item.url}`);
      buf = res.body;
    } else {
      throw new Error(`第 ${i + 1} 张既没有 b64_json 也没有 url`);
    }
    let base = `${name}-${stamp}-${i + 1}`;
    let n = 2;
    while (fs.existsSync(path.join(outDir, `${base}.${sniffExt(buf)}`))) base = `${name}-${stamp}-${i + 1}-${n++}`;
    const file = path.join(outDir, `${base}.${sniffExt(buf)}`);
    fs.writeFileSync(file, buf);
    const sidecar = { ...meta, file: path.basename(file), revised_prompt: item.revised_prompt, usage: json.usage };
    fs.writeFileSync(path.join(outDir, `${base}.json`), JSON.stringify(sidecar, null, 2));
    saved.push(file);
  }
  return saved;
}

// ---------- 主流程 ----------

async function callOnce(command, cfg, opts, prompt, timeoutMs) {
  const base = cfg.base_url.replace(/\/+$/, '');
  const auth = { Authorization: `Bearer ${cfg.api_key}` };
  const model = opts.model || (command === 'edit' ? cfg.edit_model || cfg.model : cfg.model);
  const params = buildParams(opts, model);
  const meta = { command, prompt, params, created_at: new Date().toISOString() };

  let res;
  if (command === 'generate') {
    const body = Buffer.from(JSON.stringify({ ...params, prompt }));
    res = await request(`${base}/images/generations`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'Content-Length': body.length },
      body,
      timeoutMs,
    });
  } else {
    const field = opts.image.length > 1 ? 'image[]' : 'image';
    const files = opts.image.map((p) => ({ field, path: p }));
    if (opts.mask) files.push({ field: 'mask', path: opts.mask });
    const { body, contentType } = multipart({ ...params, prompt }, files);
    meta.images = opts.image.map((p) => path.resolve(p));
    if (opts.mask) meta.mask = path.resolve(opts.mask);
    res = await request(`${base}/images/edits`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': contentType, 'Content-Length': body.length },
      body,
      timeoutMs,
    });
  }

  const text = res.body.toString('utf8');
  if (res.status < 200 || res.status >= 300) throw new Error(`接口返回 HTTP ${res.status}：${text.slice(0, 1000)}`);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`接口返回的不是 JSON：${text.slice(0, 500)}`);
  }
  return { json, meta };
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  if (!command || opts.help || command === '--help' || command === 'help') {
    console.log(HELP);
    return;
  }
  if (command !== 'generate' && command !== 'edit') throw new Error(`未知命令：${command}，只支持 generate / edit`);

  const cfg = loadConfig(path.resolve(opts.config || path.join(TOOL_DIR, 'config.json')));

  let prompt = opts.prompt;
  if (opts['prompt-file']) prompt = fs.readFileSync(opts['prompt-file'], 'utf8').trim();
  if (!prompt) throw new Error('缺少提示词：请用 --prompt 或 --prompt-file');
  if (command === 'edit') {
    if (opts.image.length === 0) throw new Error('edit 至少需要一张 --image');
    for (const p of [...opts.image, ...(opts.mask ? [opts.mask] : [])]) {
      if (!fs.existsSync(p)) throw new Error(`找不到图片：${p}`);
    }
  }

  const timeoutMs = Number(opts.timeout || cfg.timeout_sec || 600) * 1000;
  const outDir = path.resolve(opts.out || path.join(TOOL_DIR, 'output'));
  const name = opts.name || 'img';
  const repeat = Math.max(1, Number(opts.repeat || 1));

  let failed = 0;
  for (let r = 1; r <= repeat; r++) {
    const label = repeat > 1 ? `[${r}/${repeat}] ` : '';
    const started = Date.now();
    try {
      const { json, meta } = await callOnce(command, cfg, opts, prompt, timeoutMs);
      const saved = await saveResults(json, { outDir, name, meta, timeoutMs });
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      for (const f of saved) console.log(`${label}已保存 ${f}`);
      console.log(`${label}用时 ${secs} 秒，返回 ${saved.length} 张`);
    } catch (err) {
      failed++;
      console.error(`${label}失败：${err.message}`);
    }
  }
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`错误：${err.message}`);
  process.exitCode = 1;
});
