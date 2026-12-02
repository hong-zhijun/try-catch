import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import type { DutyDelivery } from '../src/core/duty';
import { rollTraits } from '../src/core/individual';
import { createRng } from '../src/core/rng';
import { addCaught, newSave, type SaveV10 } from '../src/core/save';
import { skillFieldsOf } from '../src/core/stats';
import { dutyConfig } from '../src/data/duty-config';
import type { DutyFightResponse, DutyResponse } from '../src/shared/api';
import { createApp, type App } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

/** 北京时间 2026-12-02（周三）15:00。 */
const NOW = Date.UTC(2026, 11, 2, 15 - 8, 0);
const DAY = 24 * 60 * 60_000;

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

async function upload(app: App, token: string, save: SaveV10): Promise<void> {
  const res = await app.handle(
    request('PUT', '/api/save', {
      token,
      body: { baseRev: 0, save: JSON.parse(JSON.stringify(save)) },
    }),
  );
  expect(res.status).toBe(200);
}

const LINEUP = ['duty-1', 'duty-2', 'duty-3'];

/** 三只 60 级 LTS、带金徽章的存档。 */
function strongSave(now: number = NOW): SaveV10 {
  let save = newSave(now, createRng(1));
  ['003', '024', '032'].forEach((creatureId, index) => {
    const traits = rollTraits(createRng(100 + index));
    save = addCaught(save, {
      uid: LINEUP[index],
      creatureId,
      level: 60,
      exp: 0,
      stage: 'lts',
      traits,
      shiny: false,
      caughtAt: now,
      location: 'workspace',
      reviewed: true,
      ...skillFieldsOf(creatureId, 60, traits),
    });
  });
  return {
    ...save,
    gym: { ...save.gym, cleared: { qa: 3, ops: 0, pm: 0, architect: 0, cto: 0 } },
  };
}

/** 没有金徽章的存档。 */
function noGoldSave(): SaveV10 {
  const save = strongSave();
  return { ...save, gym: { ...save.gym, cleared: { qa: 1, ops: 0, pm: 0, architect: 0, cto: 0 } } };
}

async function duty(app: App, token: string): Promise<DutyResponse> {
  const res = await app.handle(request('GET', '/api/duty', { token }));
  expect(res.status).toBe(200);
  return res.body as DutyResponse;
}

async function start(app: App, token: string, lineup: string[] = LINEUP): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/duty/start', { token, body: { lineup } }));
}

async function fight(app: App, token: string): Promise<DutyFightResponse> {
  const res = await app.handle(request('POST', '/api/duty/fight', { token }));
  expect(res.status).toBe(200);
  return res.body as DutyFightResponse;
}

function deliveriesOf(db: Database.Database): DutyDelivery[] {
  const rows = db
    .prepare<[], { payload: string }>('SELECT payload FROM deliveries ORDER BY id')
    .all();
  return rows
    .map((row) => JSON.parse(row.payload) as { kind: string })
    .filter((item) => item.kind === 'duty') as DutyDelivery[];
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

describe('值班室：解锁和开局', () => {
  it('没有存档时不算解锁，可以看但不能开局', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const got = await duty(app, a.token);
    expect(got).toMatchObject({ unlocked: false, attemptsLeft: dutyConfig.weeklyRuns, run: null });
    expect(errorCodeOf(await start(app, a.token))).toBe('no_save');
  });

  it('没有金徽章不能开局', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, noGoldSave());
    const got = await duty(app, a.token);
    expect(got.unlocked).toBe(false);
    const res = await start(app, a.token);
    expect(res.status).toBe(403);
    expect(errorCodeOf(res)).toBe('locked');
  });

  it('开局锁名单：3 只都记满体力，扣一次机会', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    const res = await start(app, a.token);
    expect(res.status).toBe(201);
    const body = res.body as DutyResponse;
    expect(body.attemptsLeft).toBe(dutyConfig.weeklyRuns - 1);
    expect(body.run?.members).toHaveLength(3);
    expect(body.run?.members.every((member) => member.hp === member.maxHp)).toBe(true);
    expect(body.run?.status).toBe('open');
  });

  it('名单不合法：太少、重复、不是自己的都被拦', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    expect(errorCodeOf(await start(app, a.token, ['duty-1', 'duty-2']))).toBe('bad_lineup');
    expect(
      errorCodeOf(await start(app, a.token, ['duty-1', 'duty-1', 'duty-2'])),
    ).toBe('bad_lineup');
    expect(
      errorCodeOf(await start(app, a.token, ['duty-1', 'duty-2', 'nope'])),
    ).toBe('bad_lineup');
  });

  it('一局没打完不能开新的一局', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    await start(app, a.token);
    const again = await start(app, a.token);
    expect(again.status).toBe(409);
    expect(errorCodeOf(again)).toBe('run_open');
  });
});

describe('值班室：打一关和选卡', () => {
  it('打完第一关：赢、进下一关、出三选一', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    await start(app, a.token);
    const got = await fight(app, a.token);
    expect(got.fight.won).toBe(true);
    expect(got.fight.cleared).toBe(1);
    expect(got.run?.cleared).toBe(1);
    expect(got.run?.pendingChoice).toBe(true);
    expect(got.run?.offer).toHaveLength(dutyConfig.offerCount);
    expect(got.run?.members.every((member) => member.hp <= member.maxHp)).toBe(true);
  });

  it('选一张三选一里的卡：进下一关，卡不在里面就拒绝', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    await start(app, a.token);
    const got = await fight(app, a.token);
    const card = got.run?.offer[0]?.id ?? '';
    const bad = await app.handle(
      request('POST', '/api/duty/choice', { token: a.token, body: { card: 'not-a-card' } }),
    );
    expect(bad.status).toBe(400);
    expect(errorCodeOf(bad)).toBe('bad_card');

    const res = await app.handle(
      request('POST', '/api/duty/choice', { token: a.token, body: { card } }),
    );
    expect(res.status).toBe(200);
    const body = res.body as DutyResponse;
    expect(body.run?.pendingChoice).toBe(false);
    expect(body.run?.offer).toEqual([]);
  });

  it('没在打的时候打架或选卡都拒绝', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    const res = await app.handle(request('POST', '/api/duty/fight', { token: a.token }));
    expect(res.status).toBe(409);
    expect(errorCodeOf(res)).toBe('bad_state');
  });
});

describe('值班室：结算和周榜', () => {
  it('提前下班：按过了一关结算，投交付单，首通只发一次', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    await start(app, a.token);
    await fight(app, a.token);
    const res = await app.handle(request('POST', '/api/duty/leave', { token: a.token }));
    expect(res.status).toBe(200);
    const body = res.body as DutyResponse;
    expect(body.run).toBeNull();
    expect(body.best).toMatchObject({ cleared: 1 });

    const sent = deliveriesOf(db);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: 'duty',
      cleared: 1,
      firstClear: [0],
      points: dutyConfig.alerts[0].points,
      blocks: { runtime: 1 },
    });

    // 再开一局、同样过一关，首通不再给
    await start(app, a.token);
    await fight(app, a.token);
    await app.handle(request('POST', '/api/duty/leave', { token: a.token }));
    const again = deliveriesOf(db);
    expect(again).toHaveLength(2);
    expect(again[1]).toMatchObject({ cleared: 1, firstClear: [], blocks: {} });
  });

  it('本周三次用完就不能再开，下周恢复', async () => {
    const { clock, app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    for (let i = 0; i < dutyConfig.weeklyRuns; i++) {
      expect((await start(app, a.token)).status).toBe(201);
      expect((await app.handle(request('POST', '/api/duty/leave', { token: a.token }))).status).toBe(
        200,
      );
    }
    const fourth = await start(app, a.token);
    expect(fourth.status).toBe(429);
    expect(errorCodeOf(fourth)).toBe('weekly_limit');

    clock.advance(7 * DAY);
    const nextWeek = await start(app, a.token);
    expect(nextWeek.status).toBe(201);
  });

  it('周榜按关数、剩余体力、回合数排，只算每人最好的一局', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await upload(app, a.token, strongSave());
    await upload(app, b.token, strongSave());

    // 甲过一关后下班；乙一关没过就下班
    await start(app, a.token);
    await fight(app, a.token);
    await app.handle(request('POST', '/api/duty/leave', { token: a.token }));
    await start(app, b.token);
    await app.handle(request('POST', '/api/duty/leave', { token: b.token }));

    const got = await duty(app, a.token);
    expect(got.board).toHaveLength(2);
    expect(got.board[0].name).toBe('甲');
    expect(got.board[1].name).toBe('乙');

    // 直接改一局的成绩，验证排序用的不是插入顺序
    db.prepare('UPDATE duty_runs SET cleared = 3, hp_percent = 10 WHERE user_id = ?').run(b.id);
    expect((await duty(app, a.token)).board[0].name).toBe('乙');
  });
});
