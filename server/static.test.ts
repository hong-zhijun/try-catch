import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cacheControlOf,
  contentTypeOf,
  etagOf,
  isNotModified,
  lastModifiedOf,
  resolveStaticPath,
} from './static';

const DIR = 'dist';

describe('resolveStaticPath', () => {
  it('/ 映射到 index.html', () => {
    expect(resolveStaticPath(DIR, '/')).toBe(join(DIR, 'index.html'));
  });

  it('普通文件路径，去掉查询串', () => {
    expect(resolveStaticPath(DIR, '/assets/app.js')).toBe(join(DIR, 'assets', 'app.js'));
    expect(resolveStaticPath(DIR, '/assets/app.js?v=1')).toBe(join(DIR, 'assets', 'app.js'));
    expect(resolveStaticPath(DIR, '/index.html?from=share')).toBe(join(DIR, 'index.html'));
  });

  it('解码后的中文文件名', () => {
    expect(resolveStaticPath(DIR, '/assets/%E4%BD%A0.webp')).toBe(
      join(DIR, 'assets', '你.webp'),
    );
  });

  it('含 .. 跳出 staticDir 返回 null（包括编码后的 %2e%2e）', () => {
    expect(resolveStaticPath(DIR, '/../secret.txt')).toBeNull();
    expect(resolveStaticPath(DIR, '/%2e%2e/secret.txt')).toBeNull();
    expect(resolveStaticPath(DIR, '/%2E%2E/%2E%2E/secret.txt')).toBeNull();
    expect(resolveStaticPath(DIR, '/assets/../../secret.txt')).toBeNull();
  });

  it('跳出后又回来的路径仍然在 staticDir 内，可以正常映射', () => {
    expect(resolveStaticPath(DIR, '/assets/../index.html')).toBe(join(DIR, 'index.html'));
  });

  it('解码失败返回 null', () => {
    expect(resolveStaticPath(DIR, '/bad%ZZ.js')).toBeNull();
    expect(resolveStaticPath(DIR, '/%E4%A')).toBeNull();
  });

  it('含 \\0 返回 null（包括编码后的 %00）', () => {
    expect(resolveStaticPath(DIR, '/a%00b.js')).toBeNull();
    expect(resolveStaticPath(DIR, '/a\0b.js')).toBeNull();
  });
});

describe('contentTypeOf', () => {
  it('按扩展名给类型，大小写不敏感', () => {
    expect(contentTypeOf('index.html')).toBe('text/html; charset=utf-8');
    expect(contentTypeOf('app.JS')).toBe('text/javascript; charset=utf-8');
    expect(contentTypeOf('style.css')).toBe('text/css; charset=utf-8');
    expect(contentTypeOf('data.json')).toBe('application/json; charset=utf-8');
    expect(contentTypeOf('001.webp')).toBe('image/webp');
    expect(contentTypeOf('icon.png')).toBe('image/png');
    expect(contentTypeOf('logo.svg')).toBe('image/svg+xml');
    expect(contentTypeOf('favicon.ico')).toBe('image/x-icon');
    expect(contentTypeOf('font.woff2')).toBe('font/woff2');
    expect(contentTypeOf('notes.txt')).toBe('text/plain; charset=utf-8');
  });

  it('其他扩展名是 application/octet-stream', () => {
    expect(contentTypeOf('archive.zip')).toBe('application/octet-stream');
    expect(contentTypeOf('noext')).toBe('application/octet-stream');
  });
});

describe('cacheControlOf', () => {
  it('/assets/ 下带构建哈希的文件：长期缓存', () => {
    expect(cacheControlOf('/assets/index-DiwrgTda.js')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(cacheControlOf('/assets/index-DiwrgTda.js?v=2')).toBe(
      'public, max-age=31536000, immutable',
    );
  });

  it('不带哈希的精灵图片：no-cache', () => {
    expect(cacheControlOf('/assets/creatures/001.webp')).toBe('no-cache');
  });

  it('没有哈希或哈希太短：no-cache', () => {
    expect(cacheControlOf('/assets/index.js')).toBe('no-cache');
    expect(cacheControlOf('/assets/style-abc.css')).toBe('no-cache');
  });

  it('index.html 和 /assets/ 以外的路径：no-cache', () => {
    expect(cacheControlOf('/index.html')).toBe('no-cache');
    expect(cacheControlOf('/')).toBe('no-cache');
    expect(cacheControlOf('/other/index-DiwrgTda.js')).toBe('no-cache');
  });
});

describe('etagOf / lastModifiedOf', () => {
  it('ETag 由大小和修改时间组成，任一变化都会变', () => {
    const base = etagOf(1000, 1_700_000_000_123.4);
    expect(base).toBe('W/"3e8-18bcfe5687b"');
    expect(etagOf(1001, 1_700_000_000_123.4)).not.toBe(base);
    expect(etagOf(1000, 1_700_000_000_124)).not.toBe(base);
  });

  it('Last-Modified 是精确到秒的 HTTP 日期', () => {
    expect(lastModifiedOf(1_700_000_000_999)).toBe('Tue, 14 Nov 2023 22:13:20 GMT');
  });
});

describe('isNotModified', () => {
  const MTIME = 1_700_000_000_999;
  const ETAG = etagOf(1000, MTIME);
  const LAST_MODIFIED = lastModifiedOf(MTIME);

  it('没有条件请求头：不命中', () => {
    expect(isNotModified(undefined, undefined, ETAG, MTIME)).toBe(false);
  });

  it('If-None-Match 相同（弱比较，强弱写法都算）：命中', () => {
    expect(isNotModified(ETAG, undefined, ETAG, MTIME)).toBe(true);
    expect(isNotModified(ETAG.slice(2), undefined, ETAG, MTIME)).toBe(true);
  });

  it('If-None-Match 多个值、带空格、* ：只要有一个对上就命中', () => {
    expect(isNotModified(`W/"x-1", ${ETAG}`, undefined, ETAG, MTIME)).toBe(true);
    expect(isNotModified('*', undefined, ETAG, MTIME)).toBe(true);
  });

  it('If-None-Match 对不上：不命中，且不再看 If-Modified-Since', () => {
    expect(isNotModified('W/"x-1"', LAST_MODIFIED, ETAG, MTIME)).toBe(false);
  });

  it('只有 If-Modified-Since：文件没比它新就命中', () => {
    expect(isNotModified(undefined, LAST_MODIFIED, ETAG, MTIME)).toBe(true);
    expect(isNotModified(undefined, lastModifiedOf(MTIME + 5000), ETAG, MTIME)).toBe(true);
    expect(isNotModified(undefined, lastModifiedOf(MTIME - 5000), ETAG, MTIME)).toBe(false);
  });

  it('If-Modified-Since 格式不对：不命中', () => {
    expect(isNotModified(undefined, 'not a date', ETAG, MTIME)).toBe(false);
  });
});
