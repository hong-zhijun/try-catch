import { readFile, stat } from 'node:fs/promises';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { join } from 'node:path';
import type { App } from './app';
import { errorToResponse, HttpError, type ApiRequest, type ApiResponse } from './http';
import {
  cacheControlOf,
  contentTypeOf,
  etagOf,
  isNotModified,
  lastModifiedOf,
  resolveStaticPath,
} from './static';

export interface NodeServerOptions {
  staticDir: string | null; // null 时不提供静态文件（开发模式，页面由 Vite 提供）
  maxBodyBytes: number;
}

/** 把 app 和静态文件接到 node:http 上。 */
export function createNodeServer(app: App, options: NodeServerOptions): Server {
  return createServer((req, res) => {
    handleRequest(app, options, req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) {
        sendText(res, 500, '服务器出错了');
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });
}

async function handleRequest(
  app: App,
  options: NodeServerOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const method = (req.method ?? 'GET').toUpperCase();

  if (url.pathname.startsWith('/api/')) {
    sendJson(res, await handleApi(app, req, url, options.maxBodyBytes));
    return;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendText(res, 405, '请求方法不对');
    return;
  }
  await serveStatic(res, req.headers, method === 'HEAD', options.staticDir, url.pathname);
}

async function handleApi(
  app: App,
  req: IncomingMessage,
  url: URL,
  maxBodyBytes: number,
): Promise<ApiResponse> {
  try {
    const body = await readJsonBody(req, maxBodyBytes);
    const apiRequest: ApiRequest = {
      method: (req.method ?? 'GET').toUpperCase(),
      path: url.pathname,
      query: url.searchParams,
      headers: plainHeaders(req.headers),
      body,
    };
    return await app.handle(apiRequest);
  } catch (error) {
    return errorToResponse(error);
  }
}

/** 读完整个请求体；超过上限时返回 413，之后的数据直接丢弃。 */
function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        reject(new HttpError(413, 'too_large', '请求体太大'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

/** Content-Type 是 JSON 且有请求体时解析；否则 body 为 undefined。 */
async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const raw = await readBody(req, maxBytes);
  const contentType = req.headers['content-type'] ?? '';
  if (raw.length === 0 || !contentType.toLowerCase().startsWith('application/json')) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw.toString('utf8'));
    return parsed;
  } catch {
    throw new HttpError(400, 'bad_json', '请求体不是合法的 JSON');
  }
}

function plainHeaders(headers: IncomingHttpHeaders): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers)) {
    result[name] = Array.isArray(value) ? value.join(', ') : value;
  }
  return result;
}

function sendJson(res: ServerResponse, response: ApiResponse): void {
  const payload = JSON.stringify(response.body ?? null);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  };
  if (response.status === 413) {
    headers.Connection = 'close'; // 请求体没读完，回完就断开连接
  }
  res.writeHead(response.status, headers);
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

async function serveStatic(
  res: ServerResponse,
  reqHeaders: IncomingHttpHeaders,
  headOnly: boolean,
  staticDir: string | null,
  pathname: string,
): Promise<void> {
  if (staticDir === null) {
    sendText(res, 404, '未找到');
    return;
  }
  const requested = resolveStaticPath(staticDir, pathname);
  if (requested === null) {
    sendText(res, 404, '未找到');
    return;
  }

  let filePath = requested;
  let cache = cacheControlOf(pathname);
  let info = await statFileIfExists(requested);
  if (info === null) {
    // 文件不存在：回退到 index.html（单页应用）。index.html 永远不能长期缓存。
    filePath = join(staticDir, 'index.html');
    cache = cacheControlOf('/');
    info = await statFileIfExists(filePath);
  }
  if (info === null) {
    sendText(res, 404, '未找到');
    return;
  }

  const etag = etagOf(info.size, info.mtimeMs);
  const headers = {
    'Cache-Control': cache,
    ETag: etag,
    'Last-Modified': lastModifiedOf(info.mtimeMs),
  };
  if (
    isNotModified(
      headerValue(reqHeaders['if-none-match']),
      headerValue(reqHeaders['if-modified-since']),
      etag,
      info.mtimeMs,
    )
  ) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  const data = await readFile(filePath);
  res.writeHead(200, {
    ...headers,
    'Content-Type': contentTypeOf(filePath),
    'Content-Length': data.length,
  });
  if (headOnly) {
    res.end();
  } else {
    res.end(data);
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value.join(', ') : value;
}

async function statFileIfExists(
  filePath: string,
): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const info = await stat(filePath);
    return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}
