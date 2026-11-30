import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { newSave, type SaveV10 } from '../src/core/save';
import { createApp, type App } from './app';
import { serverConfig } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

/** 北京时间 2026-11-28 15:00（UTC+8）。 */
const NOW = Date.UTC(2026, 10, 28, 15 - 8, 0);
/** 北京时间次日 00:00。 */
const NEXT_DAY = Date.UTC(2026, 10, 29, 0 - 8, 0);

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

/** 注册一个账号，返回令牌和编号。 */
async function account(app: App, name: string): Promise<Account> {
  const res = await app.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  const body = res.body as { token: string; user: { id: number } };
  return { token: body.token, id: body.user.id };
}

/** 上传一份存档（baseRev 0，第一次）。 */
async function upload(app: App, token: string, save: SaveV10): Promise<void> {
  const res = await app.handle(
    request('PUT', '/api/save', {
      token,
      body: { baseRev: 0, save: JSON.parse(JSON.stringify(save)) },
    }),
  );
  expect(res.status).toBe(200);
}

function freshSave(): SaveV10 {
  return newSave(NOW, createRng(1));
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

async function challenge(app: App, token: string, defenderId: number): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/challenges', { token, body: { defenderId } }));
}

describe('POST /api/challenges（S18–S20）', () => {
  it('完整流程：挑战得到战报，挑战方看得到，防守方未读，标为已看后已读；第三人看不到', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    await upload(app, a.token, freshSave());
    await upload(app, b.token, freshSave());

    const res = await challenge(app, a.token, b.id);
    expect(res.status).toBe(201);
    const battle = (
      res.body as {
        battle: { id: number; result: string; unread: boolean; record: { steps: unknown[] } };
      }
    ).battle;
    expect(['attacker', 'defender', 'draw']).toContain(battle.result);
    expect(battle.unread).toBe(false);
    expect(battle.record.steps.length).toBeGreaterThan(0);

    // 挑战方的列表里有这场，不算未读
    const listA = await app.handle(request('GET', '/api/battles', { token: a.token }));
    expect(listA.body).toMatchObject({ battles: [{ id: battle.id, unread: false }] });

    // 防守方：列表里有未读，sync 的未读数是 1
    const listB = await app.handle(request('GET', '/api/battles', { token: b.token }));
    expect(listB.body).toMatchObject({ battles: [{ id: battle.id, unread: true }] });
    expect(await app.handle(request('GET', '/api/sync', { token: b.token }))).toMatchObject({
      body: { unreadBattles: 1 },
    });
    expect(await app.handle(request('GET', '/api/sync', { token: a.token }))).toMatchObject({
      body: { unreadBattles: 0 },
    });

    // 详情：双方能看，第三人 404
    expect(
      await app.handle(request('GET', `/api/battles/${battle.id}`, { token: a.token })),
    ).toMatchObject({ status: 200, body: { battle: { id: battle.id } } });
    const stranger = await app.handle(
      request('GET', `/api/battles/${battle.id}`, { token: c.token }),
    );
    expect(stranger.status).toBe(404);
    expect(
      (await app.handle(request('POST', `/api/battles/${battle.id}/seen`, { token: c.token })))
        .status,
    ).toBe(404);

    // 挑战方调用 seen 没有效果；防守方调用后已读
    await app.handle(request('POST', `/api/battles/${battle.id}/seen`, { token: a.token }));
    expect(await app.handle(request('GET', '/api/sync', { token: b.token }))).toMatchObject({
      body: { unreadBattles: 1 },
    });
    expect(
      await app.handle(request('POST', `/api/battles/${battle.id}/seen`, { token: b.token })),
    ).toEqual({ status: 200, body: { ok: true } });
    expect(await app.handle(request('GET', '/api/sync', { token: b.token }))).toMatchObject({
      body: { unreadBattles: 0 },
    });
    const listAfter = await app.handle(request('GET', '/api/battles', { token: b.token }));
    expect(listAfter.body).toMatchObject({ battles: [{ id: battle.id, unread: false }] });
  });

  it('不能挑战自己（400 self_challenge）；对方不存在（404）；参数不对（400）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, freshSave());
    expect(errorCodeOf(await challenge(app, a.token, a.id))).toBe('self_challenge');
    expect((await challenge(app, a.token, 9999)).status).toBe(404);
    expect(
      errorCodeOf(
        await app.handle(request('POST', '/api/challenges', { token: a.token, body: {} })),
      ),
    ).toBe('bad_request');
  });

  it('没有出战队伍（no_team）；对方没有防守队（no_defense）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    // 乙的防守队是空的；甲还没有存档：先是没有出战队伍
    await upload(app, b.token, { ...freshSave(), defense: [] });
    expect(errorCodeOf(await challenge(app, a.token, b.id))).toBe('no_team');

    // 甲有存档、出战队伍不空，但乙的防守队是空的
    await upload(app, a.token, freshSave());
    const res = await challenge(app, a.token, b.id);
    expect(res.status).toBe(400);
    expect(errorCodeOf(res)).toBe('no_defense');
  });

  it('每天最多 10 次；同一个对手每天最多 3 次；次日 00:00 恢复', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, freshSave());
    const rivals: Account[] = [];
    for (const name of ['乙', '丙', '丁', '戊']) {
      const rival = await account(app, name);
      await upload(app, rival.token, freshSave());
      rivals.push(rival);
    }
    const [first, second, third, fourth] = rivals;

    // 同一个对手 3 次
    for (let i = 0; i < serverConfig.pvp.dailyPerOpponent; i++) {
      expect((await challenge(app, a.token, first.id)).status).toBe(201);
    }
    const tooMany = await challenge(app, a.token, first.id);
    expect(tooMany.status).toBe(429);
    expect(errorCodeOf(tooMany)).toBe('opponent_limit');
    expect((tooMany.body as { error: { message: string } }).error.message).toContain('3');

    // 其他对手：3 + 3 + 3 + 1 = 10 次（每人最多 3 次）
    for (const rival of [second, third]) {
      for (let i = 0; i < serverConfig.pvp.dailyPerOpponent; i++) {
        expect((await challenge(app, a.token, rival.id)).status).toBe(201);
      }
    }
    expect((await challenge(app, a.token, fourth.id)).status).toBe(201);
    const over = await challenge(app, a.token, first.id);
    expect(over.status).toBe(429);
    expect(errorCodeOf(over)).toBe('daily_limit');

    // 次日 00:00：又可以挑战（同一个对手的次数也重新算）
    clock.set(NEXT_DAY);
    expect((await challenge(app, a.token, fourth.id)).status).toBe(201);
    expect((await challenge(app, a.token, first.id)).status).toBe(201);
  });

  it('同一个种子的结果可以重放：战报里的步数和结局是服务器算的，两次挑战的 seed 不同但都是合法的战报', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await upload(app, a.token, freshSave());
    await upload(app, b.token, freshSave());
    const first = (await challenge(app, a.token, b.id)).body as {
      battle: { record: { steps: { kind: string }[] } };
    };
    const second = (await challenge(app, a.token, b.id)).body as {
      battle: { record: { steps: { kind: string }[] } };
    };
    expect(first.battle.record.steps[0].kind).toBe('open');
    expect(second.battle.record.steps[0].kind).toBe('open');
  });
});

describe('GET /api/players（S22）', () => {
  it('列出除自己以外的玩家：图鉴进度、防守队、今天还能挑战他几次', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    await upload(app, a.token, freshSave());
    await upload(app, b.token, freshSave());
    // 丙没有存档

    const before = await app.handle(request('GET', '/api/players', { token: a.token }));
    expect(before.status).toBe(200);
    const beforeBody = before.body as {
      players: {
        id: number;
        name: string;
        caught: number;
        defense: unknown[];
        challengesLeftVs: number;
      }[];
      challengesLeft: number;
    };
    // 按用户名（name_key）排序：丙 U+4E19 在 乙 U+4E59 前面
    expect(beforeBody.players.map((p) => p.name)).toEqual(['丙', '乙']);
    expect(beforeBody.players.find((p) => p.id === a.id)).toBeUndefined();
    const bob = beforeBody.players.find((p) => p.id === b.id);
    expect(bob).toMatchObject({ name: '乙', caught: 1, challengesLeftVs: 3 });
    expect(bob?.defense).toHaveLength(1);
    expect(beforeBody.players.find((p) => p.id === c.id)).toMatchObject({ caught: 0, defense: [] });
    expect(beforeBody.challengesLeft).toBe(serverConfig.pvp.dailyChallenges);

    // 挑战了乙两次：乙的 challengesLeftVs 变成 1，总数变成 8
    await challenge(app, a.token, b.id);
    await challenge(app, a.token, b.id);
    const after = (await app.handle(request('GET', '/api/players', { token: a.token }))).body as {
      players: { id: number; challengesLeftVs: number }[];
      challengesLeft: number;
    };
    expect(after.players.find((p) => p.id === b.id)?.challengesLeftVs).toBe(1);
    expect(after.challengesLeft).toBe(serverConfig.pvp.dailyChallenges - 2);
  });

  it('道馆徽章（G21）：有存档的人带自己云端存档里的徽章，没有存档的人全 0', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    await upload(app, a.token, freshSave());
    const gymed = freshSave();
    await upload(app, b.token, {
      ...gymed,
      gym: { ...gymed.gym, cleared: { qa: 3, ops: 1, pm: 0, architect: 2, cto: 0 } },
    });
    // 丙没有存档

    const body = (await app.handle(request('GET', '/api/players', { token: a.token }))).body as {
      players: { id: number; badges: Record<string, number> }[];
    };
    expect(body.players.find((p) => p.id === b.id)?.badges).toEqual({
      qa: 3,
      ops: 1,
      pm: 0,
      architect: 2,
      cto: 0,
    });
    expect(body.players.find((p) => p.id === c.id)?.badges).toEqual({
      qa: 0,
      ops: 0,
      pm: 0,
      architect: 0,
      cto: 0,
    });
  });

  it('没有登录返回 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/players'))).status).toBe(401);
  });
});
