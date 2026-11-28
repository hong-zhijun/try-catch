import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { newSave, type SaveEvent } from '../src/core/save';
import { isRecord } from '../src/core/world';
import { createApp, type App } from './app';
import { serverConfig } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';
import { weekStart } from './time';

const NOW = 1_764_300_000_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** 本周一 00:00（服务器时区）。 */
const SINCE = weekStart(NOW, serverConfig.utcOffsetMinutes);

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

/** 读响应体里的一个字段（测试里只做相等比较，不需要收窄类型）。 */
function pick(body: unknown, key: string): unknown {
  return isRecord(body) ? body[key] : undefined;
}

function numberOf(value: unknown): number {
  if (typeof value !== 'number') {
    throw new Error(`应为数字：${String(value)}`);
  }
  return value;
}

interface Account {
  token: string;
  id: number;
}

/** 注册一个账号，返回令牌和编号。 */
async function account(app: App, name: string): Promise<Account> {
  const res = await app.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  const user = pick(res.body, 'user');
  return { token: String(pick(res.body, 'token')), id: numberOf(pick(user, 'id')) };
}

function caught(creatureId: string, at: number, extra: Partial<SaveEvent> = {}): SaveEvent {
  return { at, type: 'caught', creatureId, location: 'server-room', uid: `u${at}`, ...extra };
}

/**
 * 上传存档的小工具：每个账号的 rev 记在同一个 uploader 里，连续上传不会 409。
 * 一个测试里只建一个 uploader。
 */
function uploader(app: App) {
  const revs = new Map<number, number>();
  return {
    async put(who: Account, events: SaveEvent[]): Promise<void> {
      const save = { ...newSave(NOW, createRng(1)), events };
      const baseRev = revs.get(who.id) ?? 0;
      const res = await app.handle(
        request('PUT', '/api/save', { token: who.token, body: { baseRev, save } }),
      );
      expect(res.status).toBe(200);
      revs.set(who.id, numberOf(pick(res.body, 'rev')));
    },
  };
}

function get(app: App, path: string, token: string, query = ''): Promise<ApiResponse> {
  return app.handle(request('GET', path, { token, query }));
}

describe('GET /api/leaderboard（C5，S29）', () => {
  it('没有登录返回 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/leaderboard'))).status).toBe(401);
  });

  it('本周和上周分开算；weekStart 是服务器时区本周一 00:00', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const bob = await account(app, 'bob');
    const up = uploader(app);
    await up.put(ann, [
      caught('019', SINCE - DAY),
      caught('019', SINCE + HOUR),
      caught('001', SINCE + 2 * HOUR),
    ]);
    await up.put(bob, [caught('019', SINCE - HOUR)]);

    const res = await get(app, '/api/leaderboard', ann.token);
    expect(res.status).toBe(200);
    expect(pick(res.body, 'weekStart')).toBe(SINCE);
    expect(pick(res.body, 'catches')).toMatchObject([
      { name: 'ann', count: 2, rank: 1 },
      { name: 'bob', count: 0, rank: 2 },
    ]);
  });

  it('所有用户都列出（没有记录的为 0）；并列同名次 1、1、3、4，并列时按用户名排', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const bob = await account(app, 'bob');
    const cat = await account(app, 'cat');
    await account(app, 'dan');
    const up = uploader(app);
    await up.put(ann, [caught('019', SINCE + 1), caught('001', SINCE + 2)]);
    await up.put(bob, [caught('019', SINCE + 3), caught('010', SINCE + 4)]);
    await up.put(cat, [caught('003', SINCE + 5)]);

    const res = await get(app, '/api/leaderboard', ann.token);
    expect(pick(res.body, 'catches')).toMatchObject([
      { name: 'ann', count: 2, rank: 1 },
      { name: 'bob', count: 2, rank: 1 },
      { name: 'cat', count: 1, rank: 3 },
      { name: 'dan', count: 0, rank: 4 },
    ]);
  });

  it('PvP 胜场：挑战方赢和防守方赢都算，平局不算，上周的不算', async () => {
    const { app, db } = setup();
    const ann = await account(app, 'ann');
    const bob = await account(app, 'bob');
    const cat = await account(app, 'cat');
    await account(app, 'dan');
    const insertBattle = (attacker: number, defender: number, at: number, result: string) => {
      db.prepare(
        `INSERT INTO battles (attacker_id, defender_id, created_at, result, record, defender_seen)
         VALUES (?, ?, ?, ?, '{}', 0)`,
      ).run(attacker, defender, at, result);
    };
    insertBattle(ann.id, bob.id, SINCE + HOUR, 'attacker'); // ann 挑战 bob，挑战方赢 → ann +1
    insertBattle(ann.id, bob.id, SINCE + 2 * HOUR, 'defender'); // ann 挑战 bob，防守方赢 → bob +1
    insertBattle(bob.id, cat.id, SINCE + 3 * HOUR, 'draw'); // 平局不算
    insertBattle(ann.id, cat.id, SINCE - HOUR, 'attacker'); // 上周的不算
    insertBattle(cat.id, ann.id, SINCE + 4 * HOUR, 'attacker'); // cat 挑战 ann 赢 → cat +1

    const res = await get(app, '/api/leaderboard', ann.token);
    expect(pick(res.body, 'pvpWins')).toMatchObject([
      { name: 'ann', count: 1, rank: 1 },
      { name: 'bob', count: 1, rank: 1 },
      { name: 'cat', count: 1, rank: 1 },
      { name: 'dan', count: 0, rank: 4 },
    ]);
  });
});

describe('GET /api/broadcasts（C5，S30）', () => {
  it('没有登录返回 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/broadcasts'))).status).toBe(401);
  });

  it('只列广播的，新的在前，带上用户名、闪光和地点', async () => {
    const { app, clock } = setup();
    const me = await account(app, '甲');
    await uploader(app).put(me, [
      caught('019', clock.now(), { shiny: true, location: 'server-room' }),
      caught('001', clock.now()), // DEBUG，不广播
      caught('010', clock.now(), { location: 'rooftop' }),
    ]);

    const res = await get(app, '/api/broadcasts', me.token);
    expect(res.status).toBe(200);
    expect(pick(res.body, 'broadcasts')).toMatchObject([
      {
        creatureId: '010',
        userId: me.id,
        userName: '甲',
        shiny: false,
        location: 'rooftop',
        at: NOW,
      },
      {
        creatureId: '019',
        userId: me.id,
        userName: '甲',
        shiny: true,
        location: 'server-room',
        at: NOW,
      },
    ]);
  });

  it('after 只要编号更大的；最多 10 条', async () => {
    const { app, clock } = setup();
    const me = await account(app, '甲');
    const events = Array.from({ length: 12 }, (_, i) => caught('019', clock.now() + i));
    await uploader(app).put(me, events);

    const all = await get(app, '/api/broadcasts', me.token);
    expect(pick(all.body, 'broadcasts')).toMatchObject(
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((id) => ({ id })),
    );

    const after = await get(app, '/api/broadcasts', me.token, 'after=10');
    expect(pick(after.body, 'broadcasts')).toMatchObject([{ id: 12 }, { id: 11 }]);

    const none = await get(app, '/api/broadcasts', me.token, 'after=12');
    expect(pick(none.body, 'broadcasts')).toEqual([]);
  });

  it('after 不是非负整数返回 400', async () => {
    const { app } = setup();
    const me = await account(app, '甲');
    const res = await get(app, '/api/broadcasts', me.token, 'after=abc');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/first-catches（C5，S31）', () => {
  it('没有登录返回 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/first-catches'))).status).toBe(401);
  });

  it('每种精灵取捕捉时间最早的那条；后来的人上传更早的记录会改变首抓', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const bob = await account(app, 'bob');
    const up = uploader(app);
    await up.put(ann, [caught('019', NOW + 100)]);
    await up.put(bob, [caught('019', NOW + 50)]); // 后上传，但捕捉时间更早

    const res = await get(app, '/api/first-catches', ann.token);
    expect(res.status).toBe(200);
    expect(pick(res.body, 'entries')).toEqual([
      { creatureId: '019', userId: bob.id, userName: 'bob', at: NOW + 50 },
    ]);
  });

  it('捕捉时间相同时取先收到的（先上传的）', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const bob = await account(app, 'bob');
    const up = uploader(app);
    await up.put(ann, [caught('001', NOW + 10)]);
    await up.put(bob, [caught('001', NOW + 10)]);

    const res = await get(app, '/api/first-catches', bob.token);
    expect(pick(res.body, 'entries')).toEqual([
      { creatureId: '001', userId: ann.id, userName: 'ann', at: NOW + 10 },
    ]);
  });

  it('没人抓到的精灵不在列表里（开局赠送的 Hello World 蛋也不算）', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const res = await get(app, '/api/first-catches', ann.token);
    expect(pick(res.body, 'entries')).toEqual([]);
  });
});

describe('GET /api/sync 的 latestBroadcast（C5，S30）', () => {
  it('没有广播为 0；ERROR 抓到后是它的编号；DEBUG 抓到不变', async () => {
    const { app } = setup();
    const ann = await account(app, 'ann');
    const up = uploader(app);
    const latest = async (): Promise<unknown> =>
      pick((await get(app, '/api/sync', ann.token)).body, 'latestBroadcast');

    expect(await latest()).toBe(0);
    await up.put(ann, [caught('019', NOW)]);
    expect(await latest()).toBe(1);

    // 第二次上传只新收了 001（DEBUG），最新广播还是 1
    await up.put(ann, [caught('019', NOW), caught('001', NOW + 1)]);
    expect(await latest()).toBe(1);
  });
});
