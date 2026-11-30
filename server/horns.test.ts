import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import { findCreatureBySpecial } from '../src/core/spawn';
import { createRng } from '../src/core/rng';
import { specialConfig } from '../src/data/special-config';
import type { CreateHornResponse, HornsResponse, SyncResponse } from '../src/shared/api';
import { createApp, type App } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

const NOW = Date.UTC(2026, 10, 28, 12, 0);
const WINDOW = specialConfig.horn.windowMs;

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup() {
  const db = openDb(':memory:');
  opened.push(db);
  migrateDb(db, schemaMigrations, NOW);
  const clock: ManualClock = createManualClock(NOW);
  const app: App = createApp({ db, clock, rng: createRng(1) });
  return { db, clock, app };
}

function request(
  method: string,
  path: string,
  options: { body?: unknown; token?: string; query?: string } = {},
): ApiRequest {
  return {
    method,
    path,
    query: new URLSearchParams(options.query ?? ''),
    headers: options.token === undefined ? {} : { authorization: `Bearer ${options.token}` },
    body: options.body,
  };
}

interface Account {
  token: string;
  id: number;
}

async function account(app: App, name: string): Promise<Account> {
  const res = await app.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  const body = res.body as { token: string; user: { id: number } };
  return { token: body.token, id: body.user.id };
}

/** 发一条喇叭花：at 默认是现在。 */
async function send(app: App, token: string, at: number = NOW): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/horns', { token, body: { at } }));
}

async function listHorns(app: App, token: string, after?: number): Promise<HornsResponse> {
  const query = after === undefined ? undefined : `after=${after}`;
  const res = await app.handle(request('GET', '/api/horns', { token, query }));
  return res.body as HornsResponse;
}

async function syncOf(app: App, token: string): Promise<SyncResponse> {
  const res = await app.handle(request('GET', '/api/sync', { token }));
  return res.body as SyncResponse;
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

describe('广播喇叭花：发送（J3，12 文档 2.3）', () => {
  it('发一条：201、记下了；别人的列表里能看到（带用户名、地点来自精灵配置），自己的列表里看不到', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');

    const res = await send(app, a.token);
    expect(res.status).toBe(201);
    expect(res.body as CreateHornResponse).toEqual({ recorded: true });

    const expected = findCreatureBySpecial('horn')?.habitats[0]?.location;
    expect(expected).toBe('message-queue');
    const seenByB = await listHorns(app, b.token);
    expect(seenByB.horns).toEqual([
      { id: 1, userId: a.id, userName: '甲', location: expected, at: NOW },
    ]);
    expect((await listHorns(app, a.token)).horns).toEqual([]);
  });

  it('同一个人 windowMs 内再发：200、recorded 为 false，不新增', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    expect((await send(app, a.token)).status).toBe(201);

    clock.advance(WINDOW - 1);
    const again = await send(app, a.token, clock.now());
    expect(again.status).toBe(200);
    expect(again.body as CreateHornResponse).toEqual({ recorded: false });
    expect((await listHorns(app, b.token)).horns.map((item) => item.id)).toEqual([1]);
  });

  it('过了 windowMs 以后再发：又能记一条', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await send(app, a.token);

    clock.advance(WINDOW + 1);
    const later = await send(app, a.token, clock.now());
    expect(later.status).toBe(201);
    expect((await listHorns(app, b.token)).horns.map((item) => item.id)).toEqual([2]);
  });

  it('广播的时间太早或太晚（超过 windowMs）：400 horn_time，不记；刚好 windowMs 以内的算有效', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');

    const tooOld = await send(app, a.token, NOW - WINDOW - 1);
    expect(tooOld.status).toBe(400);
    expect(errorCodeOf(tooOld)).toBe('horn_time');
    const tooNew = await send(app, a.token, NOW + WINDOW + 1);
    expect(tooNew.status).toBe(400);
    expect(errorCodeOf(tooNew)).toBe('horn_time');
    expect((await listHorns(app, b.token)).horns).toEqual([]);

    expect((await send(app, a.token, NOW - WINDOW)).status).toBe(201);
  });

  it('请求体不对：400 bad_request；没登录：401', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const noAt = await app.handle(request('POST', '/api/horns', { token: a.token, body: {} }));
    expect(noAt.status).toBe(400);
    expect(errorCodeOf(noAt)).toBe('bad_request');

    const anon = await app.handle(request('POST', '/api/horns', { body: { at: NOW } }));
    expect(anon.status).toBe(401);
  });
});

describe('广播喇叭花：列表和同步（J3）', () => {
  it('after 过滤：只要编号比它大的，从小到大；after 不是整数时 400', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    const d = await account(app, '丁');
    await send(app, a.token);
    await send(app, b.token);
    await send(app, c.token);

    const all = await listHorns(app, d.token);
    expect(all.horns.map((item) => [item.id, item.userName])).toEqual([
      [1, '甲'],
      [2, '乙'],
      [3, '丙'],
    ]);
    expect((await listHorns(app, d.token, 1)).horns.map((item) => item.id)).toEqual([2, 3]);
    expect((await listHorns(app, d.token, 3)).horns).toEqual([]);

    const bad = await app.handle(
      request('GET', '/api/horns', { token: d.token, query: 'after=x' }),
    );
    expect(bad.status).toBe(400);
  });

  it('sync 的 latestHorn：只算别人发的最新一条；没有就不带这个字段', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');

    expect((await syncOf(app, a.token)).latestHorn).toBeUndefined();
    await send(app, a.token);
    // 自己发的不算：甲的 sync 里没有
    expect((await syncOf(app, a.token)).latestHorn).toBeUndefined();
    expect((await syncOf(app, b.token)).latestHorn).toBe(1);

    await send(app, b.token);
    expect((await syncOf(app, a.token)).latestHorn).toBe(2);
    // 乙自己的最新是 2，别人的最新是甲的 1：乙那边 latestHorn 是 1
    expect((await syncOf(app, b.token)).latestHorn).toBe(1);
  });

  it('有效期过了的不算：sync 不带、列表里也没有', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await send(app, a.token);
    expect((await syncOf(app, b.token)).latestHorn).toBe(1);

    clock.advance(WINDOW + 1);
    expect((await syncOf(app, b.token)).latestHorn).toBeUndefined();
    expect((await listHorns(app, b.token)).horns).toEqual([]);
  });
});
