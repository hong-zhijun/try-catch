import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRouter, HttpError, type ApiRequest } from './http';

function request(method: string, path: string): ApiRequest {
  return { method, path, query: new URLSearchParams(), headers: {}, body: undefined };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createRouter', () => {
  it('静态段匹配，返回 handler 的结果', async () => {
    const router = createRouter();
    router.add('GET', '/api/health', () => ({ status: 200, body: { ok: true } }));
    await expect(router.handle(request('GET', '/api/health'))).resolves.toEqual({
      status: 200,
      body: { ok: true },
    });
  });

  it(':id 参数解码后放进 params', async () => {
    const router = createRouter();
    const seen: Record<string, string>[] = [];
    router.add('GET', '/api/battles/:id', (_req, params) => {
      seen.push(params);
      return { status: 200, body: null };
    });
    await router.handle(request('GET', '/api/battles/%E4%BD%A0%E5%A5%BD'));
    await router.handle(request('GET', '/api/battles/42'));
    expect(seen).toEqual([{ id: '你好' }, { id: '42' }]);
  });

  it(':id 不匹配空段，也不匹配含 / 的内容', async () => {
    const router = createRouter();
    router.add('GET', '/api/battles/:id', () => ({ status: 200, body: null }));
    expect((await router.handle(request('GET', '/api/battles/'))).status).toBe(404);
    expect((await router.handle(request('GET', '/api/battles/1/2'))).status).toBe(404);
  });

  it('解码失败的参数不匹配，返回 404', async () => {
    const router = createRouter();
    router.add('GET', '/api/x/:id', () => ({ status: 200, body: null }));
    expect((await router.handle(request('GET', '/api/x/%E4%A'))).status).toBe(404);
  });

  it('路径没有匹配返回 404 not_found', async () => {
    const router = createRouter();
    router.add('GET', '/api/health', () => ({ status: 200, body: null }));
    const res = await router.handle(request('GET', '/api/nothing'));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'not_found', message: '接口不存在' } });
  });

  it('路径匹配但方法不对返回 405 method_not_allowed', async () => {
    const router = createRouter();
    router.add('GET', '/api/health', () => ({ status: 200, body: null }));
    const res = await router.handle(request('POST', '/api/health'));
    expect(res.status).toBe(405);
    expect(res.body).toEqual({
      error: { code: 'method_not_allowed', message: '请求方法不对' },
    });
  });

  it('同一路径注册了多个方法时按方法分发', async () => {
    const router = createRouter();
    router.add('GET', '/api/item', () => ({ status: 200, body: 'get' }));
    router.add('POST', '/api/item', () => ({ status: 201, body: 'post' }));
    expect(await router.handle(request('GET', '/api/item'))).toEqual({ status: 200, body: 'get' });
    expect(await router.handle(request('POST', '/api/item'))).toEqual({
      status: 201,
      body: 'post',
    });
  });

  it('handler 抛 HttpError：按它的 status 和 code 返回', async () => {
    const router = createRouter();
    router.add('GET', '/api/forbidden', () => {
      throw new HttpError(403, 'forbidden', '不能这样做');
    });
    expect(await router.handle(request('GET', '/api/forbidden'))).toEqual({
      status: 403,
      body: { error: { code: 'forbidden', message: '不能这样做' } },
    });
  });

  it('handler 同步或异步抛普通异常：500，message 固定，不泄露真实错误', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const router = createRouter();
    router.add('GET', '/api/sync', () => {
      throw new Error('secret sync detail');
    });
    router.add('GET', '/api/async', () => Promise.reject(new Error('secret async detail')));

    for (const path of ['/api/sync', '/api/async']) {
      const res = await router.handle(request('GET', path));
      expect(res).toEqual({
        status: 500,
        body: { error: { code: 'internal', message: '服务器出错了' } },
      });
      expect(JSON.stringify(res)).not.toContain('secret');
    }
    // 真实错误只打在服务器日志里
    expect(consoleError).toHaveBeenCalledTimes(2);
  });
});
