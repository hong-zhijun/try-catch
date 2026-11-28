import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { createApp, type App } from './app';
import { deleteUser, listUsers, resetPassword } from './accounts';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

const NOW = 1_764_300_000_000;
const MIN = 60_000;

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup() {
  const db = openDb(':memory:');
  opened.push(db);
  migrateDb(db, schemaMigrations, NOW);
  const clock = createManualClock(NOW);
  const app: App = createApp({ db, clock, rng: createRng(1) });
  return { db, clock, app };
}

function request(
  method: string,
  path: string,
  options: { body?: unknown; token?: string; authorization?: string } = {},
): ApiRequest {
  const authorization =
    options.authorization ?? (options.token === undefined ? undefined : `Bearer ${options.token}`);
  return {
    method,
    path,
    query: new URLSearchParams(),
    headers: authorization === undefined ? {} : { authorization },
    body: options.body,
  };
}

/** 从响应体里取令牌；没有就抛错（收窄类型，不用 as）。 */
function tokenOf(res: ApiResponse): string {
  if (typeof res.body === 'object' && res.body !== null && 'token' in res.body) {
    if (typeof res.body.token === 'string') return res.body.token;
  }
  throw new Error(`响应里没有令牌：${JSON.stringify(res)}`);
}

function errorCodeOf(res: ApiResponse): string | undefined {
  if (typeof res.body === 'object' && res.body !== null && 'error' in res.body) {
    const error = res.body.error;
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return typeof error.code === 'string' ? error.code : undefined;
    }
  }
  return undefined;
}

function register(app: App, name: string, password = '123456'): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/register', { body: { name, password } }));
}

function login(app: App, name: string, password: string): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/login', { body: { name, password } }));
}

describe('注册', () => {
  it('成功返回令牌和用户信息（201）', async () => {
    const { app } = setup();
    const res = await register(app, '测试甲');
    expect(res.status).toBe(201);
    expect(tokenOf(res).length).toBeGreaterThan(20);
    expect(res.body).toMatchObject({ user: { name: '测试甲' } });
  });

  it('用户名先 trim 再存', async () => {
    const { app } = setup();
    const res = await register(app, '  小明  ');
    expect(res.body).toMatchObject({ user: { name: '小明' } });
  });

  it('用户名重复（大小写不同、首尾空格不同也算重复）返回 409 name_taken', async () => {
    const { app } = setup();
    expect((await register(app, 'Alice')).status).toBe(201);
    for (const name of ['alice', 'ALICE', ' Alice ']) {
      const res = await register(app, name);
      expect(res.status, name).toBe(409);
      expect(errorCodeOf(res)).toBe('name_taken');
    }
  });

  it('非法用户名和密码返回 400', async () => {
    const { app } = setup();
    expect(errorCodeOf(await register(app, ''))).toBe('bad_name');
    expect(errorCodeOf(await register(app, '一二三四五六七八九'))).toBe('bad_name');
    expect(errorCodeOf(await register(app, 'a b'))).toBe('bad_name');
    expect(errorCodeOf(await register(app, 'ok', '12345'))).toBe('bad_password');
  });

  it('请求体字段不是字符串返回 400 bad_request', async () => {
    const { app } = setup();
    const res = await app.handle(request('POST', '/api/register', { body: { name: 1 } }));
    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('bad_request');
  });
});

describe('登录', () => {
  it('成功返回令牌；大小写不同的用户名也能登录', async () => {
    const { app } = setup();
    await register(app, 'Bob', 'secret1');
    const res = await login(app, 'bob', 'secret1');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ user: { name: 'Bob' } });
  });

  it('密码错误和用户不存在返回同一个 401 错误', async () => {
    const { app } = setup();
    await register(app, 'Carol', 'secret1');
    const wrong = await login(app, 'Carol', 'nope-nope');
    const missing = await login(app, 'nobody', 'secret1');
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
    expect(errorCodeOf(wrong)).toBe('bad_credentials');
  });
});

describe('令牌和当前用户', () => {
  it('/api/me 带令牌返回用户，不带或令牌无效返回 401', async () => {
    const { app } = setup();
    const token = tokenOf(await register(app, 'Dan'));

    const me = await app.handle(request('GET', '/api/me', { token }));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ user: { name: 'Dan' } });

    const anonymous = await app.handle(request('GET', '/api/me'));
    expect(anonymous.status).toBe(401);
    expect(errorCodeOf(anonymous)).toBe('unauthorized');

    const forged = await app.handle(request('GET', '/api/me', { token: 'not-a-real-token' }));
    expect(forged.status).toBe(401);

    const notBearer = await app.handle(
      request('GET', '/api/me', { authorization: `Basic ${token}` }),
    );
    expect(notBearer.status).toBe(401);
  });

  it('退出后令牌失效', async () => {
    const { app } = setup();
    const token = tokenOf(await register(app, 'Eve'));
    const out = await app.handle(request('POST', '/api/logout', { token }));
    expect(out).toEqual({ status: 200, body: { ok: true } });
    expect((await app.handle(request('GET', '/api/me', { token }))).status).toBe(401);
  });

  it('最后在线时间：距上次写入不到 10 分钟不写，超过才写', async () => {
    const { app, db, clock } = setup();
    const token = tokenOf(await register(app, 'Fay'));
    const lastSeen = (): number | undefined =>
      db.prepare<[], { t: number }>("SELECT last_seen_at AS t FROM users WHERE name = 'Fay'").get()
        ?.t;

    clock.advance(5 * MIN);
    await app.handle(request('GET', '/api/me', { token }));
    expect(lastSeen()).toBe(NOW);

    clock.advance(6 * MIN);
    await app.handle(request('GET', '/api/me', { token }));
    expect(lastSeen()).toBe(NOW + 11 * MIN);
  });
});

describe('运维函数', () => {
  it('resetPassword 后旧令牌失效，新密码能登录，旧密码不行', async () => {
    const { app, db } = setup();
    const token = tokenOf(await register(app, 'Gina', 'old-pass'));

    resetPassword(db, 'gina', 'new-pass');

    expect((await app.handle(request('GET', '/api/me', { token }))).status).toBe(401);
    expect((await login(app, 'Gina', 'new-pass')).status).toBe(200);
    expect((await login(app, 'Gina', 'old-pass')).status).toBe(401);
  });

  it('resetPassword 的新密码不到 6 位、用户不存在时抛错', () => {
    const { db } = setup();
    expect(() => resetPassword(db, 'nobody', 'long-enough')).toThrow('找不到用户');
    expect(() => resetPassword(db, 'nobody', '123')).toThrow('至少 6 位');
  });

  it('deleteUser 后账号、令牌和存档都没了', async () => {
    const { app, db } = setup();
    const token = tokenOf(await register(app, 'Hank'));
    await app.handle(
      request('PUT', '/api/save', {
        token,
        body: { baseRev: 0, save: { version: 4 } },
      }),
    );
    deleteUser(db, 'Hank');

    expect((await app.handle(request('GET', '/api/me', { token }))).status).toBe(401);
    expect((await login(app, 'Hank', '123456')).status).toBe(401);
    expect(listUsers(db)).toEqual([]);
    expect(db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM saves').get()).toEqual({
      n: 0,
    });
    expect(() => deleteUser(db, 'Hank')).toThrow('找不到用户');
  });

  it('listUsers：没有存档时版本和收藏数量为 null', async () => {
    const { app, db } = setup();
    await register(app, 'Ivy');
    const users = listUsers(db);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ name: 'Ivy', rev: null, collectionSize: null });
    expect(users[0].createdAt).toBe(NOW);
  });
});
