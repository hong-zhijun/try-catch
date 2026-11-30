import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import { addCaught, newSave, type Individual, type SaveV10 } from '../src/core/save';
import { createRng } from '../src/core/rng';
import { defaultLoadout, skillsKnownAt } from '../src/core/stats';
import type { TradeView } from '../src/shared/api';
import { createApp, type App } from './app';
import { serverConfig } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

const NOW = Date.UTC(2026, 10, 28, 12, 0);
const DAY = 24 * 60 * 60 * 1000;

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

/** 一只收藏里的个体（技能按等级算出来）。 */
function individual(uid: string, creatureId: string, level: number): Individual {
  return {
    uid,
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    learned: skillsKnownAt(creatureId, level),
    loadout: defaultLoadout(creatureId, level),
  };
}

/** 新存档（开局那只蛋）加上这些个体。 */
function saveWith(...items: Individual[]): SaveV10 {
  return items.reduce((save, item) => addCaught(save, item), newSave(NOW, createRng(2)));
}

/** 按当前的 rev 上传整份存档（第一次传 rev 为 0）。 */
async function upload(app: App, token: string, save: SaveV10): Promise<void> {
  const current = await app.handle(request('GET', '/api/save', { token }));
  const rev = (current.body as { rev: number }).rev;
  const res = await app.handle(
    request('PUT', '/api/save', {
      token,
      body: { baseRev: rev, save: JSON.parse(JSON.stringify(save)) },
    }),
  );
  expect(res.status).toBe(200);
}

async function trade(
  app: App,
  token: string,
  toId: number,
  giveUid: string,
  wantUid: string,
): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/trades', { token, body: { toId, giveUid, wantUid } }));
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

function tradeOf(res: ApiResponse): TradeView {
  return (res.body as { trade: TradeView }).trade;
}

async function sync(app: App, token: string) {
  const res = await app.handle(request('GET', '/api/sync', { token }));
  return res.body as { pendingTrades: number; deliveries: number; locked: string[] };
}

/** 甲有一只 Lv.40 的锈甲蟹（aaa…），乙有一只警告虫（bbb…）。 */
async function twoPlayers(app: App) {
  const a = await account(app, '甲');
  const b = await account(app, '乙');
  await upload(app, a.token, saveWith(individual('aaaaaaaaaaaa', '013', 40)));
  await upload(app, b.token, saveWith(individual('bbbbbbbbbbbb', '001', 5)));
  return { a, b };
}

describe('交换：完整流程（C4，S4、S24）', () => {
  it('甲发请求，乙同意：双方各一张交付单，单里的个体是对方云端存档里的数据', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);

    const created = await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb');
    expect(created.status).toBe(201);
    const pending = tradeOf(created);
    expect(pending).toMatchObject({ status: 'pending', from: { id: a.id }, to: { id: b.id } });
    expect(pending.give?.uid).toBe('aaaaaaaaaaaa');
    expect(pending.want?.uid).toBe('bbbbbbbbbbbb');
    expect(pending.expiresAt).toBe(NOW + serverConfig.trade.expireMs);

    expect(await sync(app, b.token)).toMatchObject({ pendingTrades: 1, deliveries: 0, locked: [] });
    expect(await sync(app, a.token)).toMatchObject({ pendingTrades: 0, locked: ['aaaaaaaaaaaa'] });

    const accepted = await app.handle(
      request('POST', `/api/trades/${pending.id}/accept`, { token: b.token }),
    );
    expect(accepted.status).toBe(200);
    const body = accepted.body as { trade: TradeView; delivery: { remove: string; add: Individual; from: string } };
    expect(body.trade.status).toBe('accepted');
    expect(body.delivery).toMatchObject({ kind: 'trade', remove: 'bbbbbbbbbbbb', from: '甲' });
    expect(body.delivery.add).toMatchObject({ uid: 'aaaaaaaaaaaa', creatureId: '013', level: 40 });

    // 甲的收件箱：拿走自己的锈甲蟹，得到乙的警告虫
    const inboxA = await app.handle(request('GET', '/api/inbox', { token: a.token }));
    const deliveriesA = (inboxA.body as { deliveries: { remove: string; add: Individual; from: string }[] })
      .deliveries;
    expect(deliveriesA).toHaveLength(1);
    expect(deliveriesA[0]).toMatchObject({ remove: 'aaaaaaaaaaaa', from: '乙' });
    expect(deliveriesA[0].add).toMatchObject({ uid: 'bbbbbbbbbbbb', creatureId: '001' });

    // 乙的收件箱：和接口返回的那张一样
    const inboxB = await app.handle(request('GET', '/api/inbox', { token: b.token }));
    expect((inboxB.body as { deliveries: unknown[] }).deliveries).toEqual([body.delivery]);

    // 服务器不改存档：双方的收藏都没变
    const saveB = await app.handle(request('GET', '/api/save', { token: b.token }));
    const collectionB = (saveB.body as { save: { collection: { uid: string }[] } }).save.collection;
    expect(collectionB.map((item) => item.uid)).toContain('bbbbbbbbbbbb');
    expect(collectionB.map((item) => item.uid)).not.toContain('aaaaaaaaaaaa');

    // 锁定解除：请求已经结束
    expect(await sync(app, a.token)).toMatchObject({ locked: [] });
  });

  it('确认（ack）后交付单不再出现在收件箱，sync 的 deliveries 归零', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));

    const inbox = await app.handle(request('GET', '/api/inbox', { token: a.token }));
    const ids = (inbox.body as { deliveries: { id: string }[] }).deliveries.map((d) => d.id);
    expect(await sync(app, a.token)).toMatchObject({ deliveries: 1 });

    const ack = await app.handle(
      request('POST', '/api/inbox/ack', { token: a.token, body: { ids } }),
    );
    expect(ack.status).toBe(200);
    expect(await sync(app, a.token)).toMatchObject({ deliveries: 0 });
    const after = await app.handle(request('GET', '/api/inbox', { token: a.token }));
    expect((after.body as { deliveries: unknown[] }).deliveries).toEqual([]);
  });

  it('确认只影响自己的交付单：乙确认甲的单 id 没有效果', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));
    const inbox = await app.handle(request('GET', '/api/inbox', { token: a.token }));
    const idsOfA = (inbox.body as { deliveries: { id: string }[] }).deliveries.map((d) => d.id);
    await app.handle(request('POST', '/api/inbox/ack', { token: b.token, body: { ids: idsOfA } }));
    expect(await sync(app, a.token)).toMatchObject({ deliveries: 1 });
  });
});

describe('交换：拒绝、撤回、过期（S23、S24）', () => {
  it('乙拒绝 → declined；甲的锁定解除', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    const res = await app.handle(request('POST', `/api/trades/${created.id}/decline`, { token: b.token }));
    expect(tradeOf(res).status).toBe('declined');
    expect(await sync(app, a.token)).toMatchObject({ locked: [] });
    expect(await sync(app, b.token)).toMatchObject({ pendingTrades: 0, deliveries: 0 });
  });

  it('甲撤回 → cancelled；乙那边收不到交付单', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    const res = await app.handle(request('POST', `/api/trades/${created.id}/cancel`, { token: a.token }));
    expect(tradeOf(res).status).toBe('cancelled');
    expect(await sync(app, b.token)).toMatchObject({ pendingTrades: 0, deliveries: 0 });
  });

  it('过期：满 24 小时没回应自动 expired（差 1 毫秒还没过期），之后不能同意', async () => {
    const { app, clock } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));

    clock.advance(DAY - 1);
    const almost = await app.handle(request('GET', '/api/trades', { token: b.token }));
    expect((almost.body as { incoming: TradeView[] }).incoming[0].status).toBe('pending');

    clock.advance(1);
    const late = await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));
    expect(late.status).toBe(409);
    expect(errorCodeOf(late)).toBe('not_pending');

    const listed = await app.handle(request('GET', '/api/trades', { token: a.token }));
    const expired = (listed.body as { outgoing: TradeView[] }).outgoing.find(
      (item) => item.id === created.id,
    );
    expect(expired).toMatchObject({ status: 'expired', resolvedAt: NOW + DAY });
  });

  it('过期的请求不再锁定那只精灵', async () => {
    const { app, clock } = setup();
    const { a, b } = await twoPlayers(app);
    await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb');
    expect(await sync(app, a.token)).toMatchObject({ locked: ['aaaaaaaaaaaa'] });
    clock.advance(DAY);
    expect(await sync(app, a.token)).toMatchObject({ locked: [] });
  });
});

describe('交换：只有对应的一方能操作（S23）', () => {
  it('甲不能同意自己的请求（403），乙不能撤回（403），丙看不到（404）', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const c = await account(app, '丙');
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));

    const selfAccept = await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: a.token }));
    expect(selfAccept.status).toBe(403);
    const otherCancel = await app.handle(request('POST', `/api/trades/${created.id}/cancel`, { token: b.token }));
    expect(otherCancel.status).toBe(403);
    const stranger = await app.handle(request('POST', `/api/trades/${created.id}/decline`, { token: c.token }));
    expect(stranger.status).toBe(404);
    expect(errorCodeOf(stranger)).toBe('not_found');
  });

  it('已经处理过的请求再操作返回 409 not_pending', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    await app.handle(request('POST', `/api/trades/${created.id}/decline`, { token: b.token }));
    const again = await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));
    expect(again.status).toBe(409);
    expect(errorCodeOf(again)).toBe('not_pending');
  });
});

describe('交换：锁定、数量上限和发起检查（S23）', () => {
  it('同一只精灵不能挂在两个请求里（409 locked）', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    expect((await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb')).status).toBe(201);
    const dup = await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb');
    expect(dup.status).toBe(409);
    expect(errorCodeOf(dup)).toBe('locked');
  });

  it('每人同时最多挂 5 个发出的请求（429 too_many）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const items = Array.from({ length: 6 }, (_, i) => individual(`a${i}aaaaaaaaaa`.slice(0, 12), '001', 5 + i));
    await upload(app, a.token, saveWith(...items));
    await upload(app, b.token, saveWith(individual('bbbbbbbbbbbb', '001', 5)));
    for (const item of items.slice(0, 5)) {
      expect((await trade(app, a.token, b.id, item.uid, 'bbbbbbbbbbbb')).status).toBe(201);
    }
    const sixth = await trade(app, a.token, b.id, items[5].uid, 'bbbbbbbbbbbb');
    expect(sixth.status).toBe(429);
    expect(errorCodeOf(sixth)).toBe('too_many');
  });

  it('不能和自己交换、对方不存在、给出的不在收藏里、想要的对方已经没有（400 / 404）', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    expect(errorCodeOf(await trade(app, a.token, a.id, 'aaaaaaaaaaaa', 'aaaaaaaaaaaa'))).toBe('self_trade');
    expect((await trade(app, a.token, 9999, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb')).status).toBe(404);
    expect(errorCodeOf(await trade(app, a.token, b.id, 'nnnnnnnnnnnn', 'bbbbbbbbbbbb'))).toBe('not_owned');
    expect(errorCodeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'nnnnnnnnnnnn'))).toBe(
      'not_found_target',
    );
  });

  it('对方在请求挂着期间把那只精灵合并或放走了：同意时交换失败（409 trade_failed），请求改成 failed', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    // 乙的收藏里换成别的（那只警告虫不见了）
    await upload(app, b.token, saveWith(individual('cccccccccccc', '002', 5)));

    const res = await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));
    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('trade_failed');
    const listed = await app.handle(request('GET', '/api/trades', { token: a.token }));
    expect((listed.body as { outgoing: TradeView[] }).outgoing[0].status).toBe('failed');
    expect(await sync(app, b.token)).toMatchObject({ deliveries: 0 });
  });

  it('打工中的精灵：不能发请求（409 working）；挂着的请求在对方派它去打工后同意不了，但请求保留', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const created = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    // 乙把那只派去打工（W15）
    const working = (save: SaveV10, uid: string): SaveV10 => ({
      ...save,
      dispatch: {
        ...save.dispatch,
        jobs: [
          {
            ticket: { id: 'tttttttttttt', templateId: 'hotfix', difficulty: 'easy', slots: 1, level: 1, reqs: [] },
            uids: [uid],
            startedAt: NOW,
            endsAt: NOW + 7_200_000,
            chance: 0.95,
          },
        ],
      },
    });
    await upload(app, b.token, working(saveWith(individual('bbbbbbbbbbbb', '001', 5)), 'bbbbbbbbbbbb'));

    const res = await app.handle(request('POST', `/api/trades/${created.id}/accept`, { token: b.token }));
    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('working');
    const listed = await app.handle(request('GET', '/api/trades', { token: a.token }));
    expect((listed.body as { outgoing: TradeView[] }).outgoing[0].status).toBe('pending');

    // 再发一个想要这只的请求：直接拒绝
    await upload(app, a.token, saveWith(individual('aaaaaaaaaaaa', '001', 5), individual('dddddddddddd', '001', 6)));
    expect(errorCodeOf(await trade(app, a.token, b.id, 'dddddddddddd', 'bbbbbbbbbbbb'))).toBe('working');
  });

  it('同意后，其他还在等的、涉及这两只精灵的请求都变成 failed', async () => {
    const { app } = setup();
    const { a, b } = await twoPlayers(app);
    const c = await account(app, '丙');
    await upload(app, c.token, saveWith(individual('cccccccccccc', '001', 5)));
    const first = tradeOf(await trade(app, a.token, b.id, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb'));
    // 丙也想要乙的警告虫
    const other = tradeOf(await trade(app, c.token, b.id, 'cccccccccccc', 'bbbbbbbbbbbb'));
    expect(other.status).toBe('pending');

    await app.handle(request('POST', `/api/trades/${first.id}/accept`, { token: b.token }));
    const listed = await app.handle(request('GET', '/api/trades', { token: c.token }));
    expect((listed.body as { outgoing: TradeView[] }).outgoing[0]).toMatchObject({
      id: other.id,
      status: 'failed',
    });
  });
});

describe('收藏接口：GET /api/players/:id/collection（C4，S4）', () => {
  it('登录后能看到别人的收藏（去掉技能等存档细节），按编号、等级排', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await upload(app, b.token, saveWith(individual('bbbbbbbbbbbb', '013', 40), individual('cccccccccccc', '001', 9)));
    const res = await app.handle(request('GET', `/api/players/${b.id}/collection`, { token: a.token }));
    expect(res.status).toBe(200);
    const individuals = (res.body as { individuals: Record<string, unknown>[] }).individuals;
    const creatureIds = individuals.map((item) => item.creatureId);
    expect(creatureIds.slice(0, 2)).toEqual(['001', '013']);
    expect(individuals[0]).not.toHaveProperty('learned');
    expect(individuals[0]).not.toHaveProperty('exp');
    expect(individuals[1]).toMatchObject({ uid: 'bbbbbbbbbbbb', creatureId: '013', level: 40 });
  });

  it('没有存档的人是空列表；不存在的人 404；没登录 401', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const empty = await app.handle(request('GET', `/api/players/${b.id}/collection`, { token: a.token }));
    expect((empty.body as { individuals: unknown[] }).individuals).toEqual([]);
    expect((await app.handle(request('GET', '/api/players/9999/collection', { token: a.token }))).status).toBe(404);
    expect((await app.handle(request('GET', `/api/players/${b.id}/collection`))).status).toBe(401);
  });
});
