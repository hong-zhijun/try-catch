import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheControlOf, contentTypeOf, resolveStaticPath } from './static';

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
