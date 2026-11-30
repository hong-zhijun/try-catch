import { extname, join, resolve, sep } from 'node:path';

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webp', 'image/webp'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

/** 构建哈希文件名：'-' 后跟 8 位以上字母数字，再接扩展名，例如 index-DiwrgTda.js。 */
const HASHED_NAME = /-[A-Za-z0-9]{8,}\.[A-Za-z0-9]+$/;

/**
 * 把 URL 路径映射成 staticDir 里的文件路径。
 * '/' → index.html；去掉查询串；解码失败、含 '\0'、跳出 staticDir 时返回 null。
 */
export function resolveStaticPath(staticDir: string, urlPath: string): string | null {
  const pathname = urlPath.split('?')[0];
  if (pathname === '/') return join(staticDir, 'index.html');

  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const root = resolve(staticDir);
  const target = resolve(root, `.${decoded}`);
  if (target !== root && !target.startsWith(root + sep)) return null;
  return join(staticDir, decoded);
}

/** 按扩展名给 Content-Type；不认识的扩展名用 application/octet-stream。 */
export function contentTypeOf(filePath: string): string {
  return CONTENT_TYPES.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream';
}

/**
 * 缓存策略：/assets/ 下且文件名带构建哈希的 → 长期缓存；其他（包括不带哈希的精灵图片、index.html）→ no-cache。
 * 精灵图片来自 public/assets/，不带哈希，内容会变，所以不能长期缓存。
 * no-cache 不是「不存」，是「每次用之前问一下」：配合 ETag / Last-Modified，没变时只回 304，不重新下载。
 */
export function cacheControlOf(urlPath: string): string {
  const pathname = urlPath.split('?')[0];
  const fileName = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (pathname.startsWith('/assets/') && HASHED_NAME.test(fileName)) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
}

/**
 * 弱 ETag：文件大小 + 修改时间（毫秒取整），和 nginx 的做法一样，不用读文件内容算哈希。
 * 部署用 rsync 会保留修改时间，内容变了修改时间和大小也会变。
 */
export function etagOf(size: number, mtimeMs: number): string {
  return `W/"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
}

/** Last-Modified 头的值（HTTP 日期，精确到秒）。 */
export function lastModifiedOf(mtimeMs: number): string {
  return new Date(Math.floor(mtimeMs / 1000) * 1000).toUTCString();
}

/**
 * 浏览器 / CDN 带来的条件请求是否命中（命中就回 304）。
 * 有 If-None-Match 时只看它（按 RFC 9110，弱比较，支持逗号分隔的多个值和 *）；
 * 没有时再看 If-Modified-Since。
 */
export function isNotModified(
  ifNoneMatch: string | undefined,
  ifModifiedSince: string | undefined,
  etag: string,
  mtimeMs: number,
): boolean {
  if (ifNoneMatch !== undefined) {
    const wanted = stripWeak(etag);
    return ifNoneMatch
      .split(',')
      .map((tag) => tag.trim())
      .some((tag) => tag === '*' || stripWeak(tag) === wanted);
  }
  if (ifModifiedSince !== undefined) {
    const since = Date.parse(ifModifiedSince);
    if (Number.isNaN(since)) return false;
    return Math.floor(mtimeMs / 1000) * 1000 <= since;
  }
  return false;
}

function stripWeak(tag: string): string {
  return tag.startsWith('W/') ? tag.slice(2) : tag;
}
