import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { newSave, SAVE_VERSION, type SaveV10 } from '../src/core/save';
import { CLIENT_VERSION } from '../src/shared/api';
import { createApp, type App } from './app';
import { APP_VERSION, serverConfig } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';
import { checkSave } from './saves';
import type { ApiRequest, ApiResponse } from './http';

const NOW = 1_764_300_000_000;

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
  options: { body?: unknown; token?: string } = {},
): ApiRequest {
  return {
    method,
    path,
    query: new URLSearchParams(),
    headers: options.token === undefined ? {} : { authorization: `Bearer ${options.token}` },
    body: options.body,
  };
}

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

/** 给每个测试一个新账号，返回令牌。 */
async function account(app: App, name: string): Promise<string> {
  const res = await app.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  return tokenOf(res);
}

function freshSave(): SaveV10 {
  return newSave(NOW, createRng(1));
}

/** 按 JSON 往返一次，和服务端存进去、读出来的样子一致。 */
function roundTrip(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function put(app: App, token: string, baseRev: number, save: unknown): Promise<ApiResponse> {
  return app.handle(request('PUT', '/api/save', { token, body: { baseRev, save } }));
}

function getSave(app: App, token: string): Promise<ApiResponse> {
  return app.handle(request('GET', '/api/save', { token }));
}

describe('GET /api/save', () => {
  it('没有存档时 rev 为 0、save 为 null', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    expect(await getSave(app, token)).toEqual({
      status: 200,
      body: { rev: 0, save: null },
    });
  });

  it('没有登录返回 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/save'))).status).toBe(401);
    expect((await app.handle(request('PUT', '/api/save', { body: {} }))).status).toBe(401);
  });
});

describe('PUT /api/save', () => {
  it('baseRev 为 0 时第一次上传成功，rev 变成 1，之后 GET 能读回', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const save = freshSave();

    expect(await put(app, token, 0, save)).toEqual({ status: 200, body: { rev: 1 } });
    expect(await getSave(app, token)).toEqual({
      status: 200,
      body: { rev: 1, save: roundTrip(save) },
    });
  });

  it('基于旧 rev 上传返回 409，响应里带云端当前的 rev 和存档', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const first = freshSave();
    await put(app, token, 0, first);

    const second = { ...first, updatedAt: NOW + 1 };
    const res = await put(app, token, 0, second);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: { code: 'conflict' },
      rev: 1,
      save: roundTrip(first),
    });
    // 冲突时云端没变
    expect(await getSave(app, token)).toMatchObject({ body: { rev: 1 } });
  });

  it('版本比服务器旧返回 426 outdated，比服务器新返回 400 server_outdated', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const save = freshSave();

    const older = await put(app, token, 0, { ...save, version: SAVE_VERSION - 1 });
    expect(older.status).toBe(426);
    expect(errorCodeOf(older)).toBe('outdated');

    const newer = await put(app, token, 0, { ...save, version: SAVE_VERSION + 1 });
    expect(newer.status).toBe(400);
    expect(errorCodeOf(newer)).toBe('server_outdated');
  });

  it('存档不是对象、没有数字 version、结构不对都返回 400 bad_save', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    expect(errorCodeOf(await put(app, token, 0, null))).toBe('bad_save');
    expect(errorCodeOf(await put(app, token, 0, 'text'))).toBe('bad_save');
    expect(errorCodeOf(await put(app, token, 0, { version: '4' }))).toBe('bad_save');
    expect(errorCodeOf(await put(app, token, 0, { version: SAVE_VERSION, foo: 1 }))).toBe(
      'bad_save',
    );
  });

  it('个体等级超出上限返回 400 bad_save（checkSave）', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const save = freshSave();
    const tooHigh = {
      ...save,
      collection: save.collection.map((item) => ({ ...item, level: 61 })),
    };
    const res = await put(app, token, 0, tooHigh);
    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('bad_save');
  });

  it('超过 2 MB 返回 413 too_large', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const save = freshSave();
    const big = {
      ...save,
      log: [{ at: NOW, text: 'x'.repeat(serverConfig.maxSaveBytes), tone: 'plain' }],
    };
    const res = await put(app, token, 0, big);
    expect(res.status).toBe(413);
    expect(errorCodeOf(res)).toBe('too_large');
  });

  it('baseRev 不是非负整数返回 400 bad_request', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    for (const baseRev of [-1, 1.5, 'x', undefined]) {
      const res = await app.handle(
        request('PUT', '/api/save', { token, body: { baseRev, save: freshSave() } }),
      );
      expect(res.status, String(baseRev)).toBe(400);
      expect(errorCodeOf(res)).toBe('bad_request');
    }
  });

  it('两个用户的存档互不影响', async () => {
    const { app } = setup();
    const tokenA = await account(app, '甲');
    const tokenB = await account(app, '乙');
    const saveA = freshSave();
    const saveB = { ...freshSave(), updatedAt: NOW + 5 };

    expect(await put(app, tokenA, 0, saveA)).toEqual({ status: 200, body: { rev: 1 } });
    expect(await getSave(app, tokenB)).toEqual({ status: 200, body: { rev: 0, save: null } });
    expect(await put(app, tokenB, 0, saveB)).toEqual({ status: 200, body: { rev: 1 } });

    expect(await getSave(app, tokenA)).toEqual({
      status: 200,
      body: { rev: 1, save: roundTrip(saveA) },
    });
    expect(await getSave(app, tokenB)).toEqual({
      status: 200,
      body: { rev: 1, save: roundTrip(saveB) },
    });
  });
});

describe('GET /api/sync', () => {
  it('返回云端 rev、服务端版本号和存档版本', async () => {
    const { app } = setup();
    const token = await account(app, '甲');
    const sync = (): Promise<ApiResponse> => app.handle(request('GET', '/api/sync', { token }));

    // C4 起 sync 多了交换相关的字段（pendingTrades、deliveries、locked），C5 起多了 latestBroadcast，C6 起多了 coopOpen，
    // 线上事故起多了 incident（从来没有过事故时，第一次问就开第一次），v0.4 起多了 iteration（第一次问就开本周的周期），这里一并核对
    expect(await sync()).toEqual({
      status: 200,
      body: {
        rev: 0,
        appVersion: APP_VERSION,
        saveVersion: SAVE_VERSION,
        unreadBattles: 0,
        pendingTrades: 0,
        deliveries: 0,
        locked: [],
        latestBroadcast: 0,
        coopOpen: 0,
        incident: { id: 1, bossId: expect.any(String), maxHp: expect.any(Number), damage: 0 },
        iteration: {
          id: 1,
          label: expect.any(String),
          startsAt: expect.any(Number),
          endsAt: expect.any(Number),
          target: expect.any(Number),
          commits: 0,
          participants: 0,
          status: 'open',
          achieved: null,
          endsInMs: expect.any(Number),
          nextInMs: 0,
        },
        duty: { attemptsLeft: 3, run: null, bestCleared: null },
        review: { pending: 3, passedToday: 0 },
        stress: { attemptsLeft: 3, run: null, bestQps: null },
      },
    });
    await put(app, token, 0, freshSave());
    expect(await sync()).toMatchObject({ body: { rev: 1 } });
  });

  it('前端的版本号常量和服务端一致', () => {
    expect(CLIENT_VERSION).toBe(APP_VERSION);
  });
});

describe('checkSave', () => {
  it('等级在 1 到上限之间才通过', () => {
    const save = freshSave();
    expect(checkSave(save)).toBeNull();
    const low = { ...save, collection: save.collection.map((item) => ({ ...item, level: 0 })) };
    expect(checkSave(low)).toContain('等级');
  });
});
