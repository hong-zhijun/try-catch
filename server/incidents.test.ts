import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import { bossForIndex, rewardForRank } from '../src/core/incident';
import { createRng } from '../src/core/rng';
import { newSave, type SaveV10 } from '../src/core/save';
import { incidentConfig } from '../src/data/incident-config';
import type {
  IncidentAttackResponse,
  IncidentResponse,
  InboxResponse,
  SyncResponse,
} from '../src/shared/api';
import { createApp, type App } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';
import { nextStartAfter } from './incidents';

/** 北京时间 2026-11-28 15:00（UTC+8）。 */
const NOW = Date.UTC(2026, 10, 28, 15 - 8, 0);
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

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

function freshSave(): SaveV10 {
  return newSave(NOW, createRng(1));
}

/** 出战队伍全部升到 60 级、stable 阶段：打 Boss 一定能打掉血。 */
function strongSave(): SaveV10 {
  const save = freshSave();
  return {
    ...save,
    collection: save.collection.map((item) => ({ ...item, level: 60, stage: 'stable' as const })),
  };
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

async function getIncident(app: App, token: string): Promise<IncidentResponse> {
  const res = await app.handle(request('GET', '/api/incident', { token }));
  expect(res.status).toBe(200);
  return res.body as IncidentResponse;
}

async function attack(app: App, token: string): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/incident/attack', { token }));
}

async function inbox(app: App, token: string): Promise<InboxResponse> {
  const res = await app.handle(request('GET', '/api/inbox', { token }));
  return res.body as InboxResponse;
}

describe('线上事故：开事故', () => {
  it('从来没有过事故时，第一次问就开第一次：名单第一只、进行中、三天后结束，今天能打 3 次', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const got = await getIncident(app, a.token);
    expect(got.nextInMs).toBeNull();
    expect(got.attacksLeft).toBe(incidentConfig.dailyAttacks);
    expect(got.incident).toMatchObject({
      id: 1,
      bossId: bossForIndex(0).id,
      status: 'open',
      damage: 0,
      startedAt: NOW,
      endsAt: NOW + incidentConfig.durationMs,
      endsInMs: incidentConfig.durationMs,
      board: [],
      mine: { damage: 0, attacks: 0, rank: null },
    });
    expect(got.incident?.maxHp).toBeGreaterThan(0);
    // Boss 的出战技能（攻略用）：至少一个
    expect(got.incident?.skills.length).toBeGreaterThan(0);
    // 再问还是同一次
    expect((await getIncident(app, a.token)).incident?.id).toBe(1);
  });

  it('同步时带上进行中事故的摘要', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const res = await app.handle(request('GET', '/api/sync', { token: a.token }));
    const body = res.body as SyncResponse;
    expect(body.incident).toMatchObject({ id: 1, bossId: bossForIndex(0).id, damage: 0 });
  });

  it('没登录 401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/incident'))).status).toBe(401);
    expect((await app.handle(request('POST', '/api/incident/attack'))).status).toBe(401);
  });

  it('下一次的开始时间：隔够一天之后的第一个 10 点（服务器时区）', () => {
    // 北京时间 11-28 15:00 结束：隔一天是 11-29 15:00，那天 10 点已经过了，所以是 11-30 10:00
    expect(nextStartAfter(NOW)).toBe(Date.UTC(2026, 10, 30, 10 - 8, 0));
    // 北京时间 11-28 08:00 结束：隔一天是 11-29 08:00，当天 10 点
    expect(nextStartAfter(Date.UTC(2026, 10, 28, 8 - 8, 0))).toBe(Date.UTC(2026, 10, 29, 10 - 8, 0));
  });
});

describe('线上事故：出战', () => {
  it('出战一次：返回回放和打掉的体力，次数减一，上贡献榜；一天最多 3 次，第二天恢复', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());

    const res = await attack(app, a.token);
    expect(res.status).toBe(201);
    const body = res.body as IncidentAttackResponse;
    expect(body.attack.record.steps.length).toBeGreaterThan(0);
    expect(body.attack.damage).toBeGreaterThan(0);
    expect(body.attack.finished).toBe(false);
    expect(body.attacksLeft).toBe(incidentConfig.dailyAttacks - 1);
    expect(body.incident?.damage).toBe(body.attack.damage);
    expect(body.incident?.board).toEqual([
      { rank: 1, userId: a.id, name: '甲', damage: body.attack.damage, attacks: 1 },
    ]);
    expect(body.incident?.mine).toEqual({ damage: body.attack.damage, attacks: 1, rank: 1 });

    for (let i = 1; i < incidentConfig.dailyAttacks; i++) {
      expect((await attack(app, a.token)).status).toBe(201);
    }
    const over = await attack(app, a.token);
    expect(over.status).toBe(429);
    expect(errorCodeOf(over)).toBe('daily_limit');

    clock.advance(DAY);
    expect((await getIncident(app, a.token)).attacksLeft).toBe(incidentConfig.dailyAttacks);
  });

  it('没有存档、或者出战队伍是空的：400 no_team，不扣次数', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const none = await attack(app, a.token);
    expect(none.status).toBe(400);
    expect(errorCodeOf(none)).toBe('no_team');

    await upload(app, a.token, { ...freshSave(), team: [] });
    expect(errorCodeOf(await attack(app, a.token))).toBe('no_team');
    expect((await getIncident(app, a.token)).attacksLeft).toBe(incidentConfig.dailyAttacks);
  });

  it('打空血条：事故解决，最后一击只算到打空为止；每个参与过的人收到按名次的奖励单', async () => {
    const { app, db } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    await upload(app, a.token, strongSave());
    await upload(app, b.token, freshSave());

    // 乙先打一次（打掉多少都算参与）
    expect((await attack(app, b.token)).status).toBe(201);
    const afterB = (await getIncident(app, b.token)).incident;
    // 把血条改短：只比乙打掉的多 1 点，甲下一击一定打空
    const maxHp = (afterB?.damage ?? 0) + 1;
    db.prepare('UPDATE incidents SET max_hp = ? WHERE id = 1').run(maxHp);

    const res = await attack(app, a.token);
    const body = res.body as IncidentAttackResponse;
    expect(body.attack.finished).toBe(true);
    expect(body.attack.damage).toBe(1);
    expect(body.incident?.status).toBe('resolved');
    expect(body.incident?.damage).toBe(maxHp);
    expect(body.nextInMs).toBeGreaterThan(0);

    const bRank = body.incident?.board.find((entry) => entry.userId === b.id)?.rank ?? 0;
    const aRank = body.incident?.board.find((entry) => entry.userId === a.id)?.rank ?? 0;
    expect([aRank, bRank].sort()).toEqual([1, 2]);

    const forA = (await inbox(app, a.token)).deliveries;
    expect(forA).toEqual([
      {
        id: `incident-1-${a.id}`,
        kind: 'incident',
        at: NOW,
        incidentId: 1,
        bossId: bossForIndex(0).id,
        rank: aRank,
        ...rewardForRank(aRank),
      },
    ]);
    const forB = (await inbox(app, b.token)).deliveries;
    expect(forB).toMatchObject([{ kind: 'incident', rank: bRank, ...rewardForRank(bRank) }]);

    // 解决以后不能再打
    const late = await attack(app, a.token);
    expect(late.status).toBe(409);
    expect(errorCodeOf(late)).toBe('no_incident');
  });

  it('解决以后到下一次开始的时间，开第二次（名单第二只）', async () => {
    const { app, db, clock } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, strongSave());
    await getIncident(app, a.token);
    db.prepare('UPDATE incidents SET max_hp = 1 WHERE id = 1').run();
    expect(((await attack(app, a.token)).body as IncidentAttackResponse).attack.finished).toBe(true);

    const waiting = await getIncident(app, a.token);
    expect(waiting.incident?.status).toBe('resolved');
    clock.advance(waiting.nextInMs ?? 0);
    const next = await getIncident(app, a.token);
    expect(next.incident).toMatchObject({ id: 2, bossId: bossForIndex(1).id, status: 'open' });
  });

  it('到期没打空：没修好，不发奖励，不能再打', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    await upload(app, a.token, freshSave());
    expect((await attack(app, a.token)).status).toBe(201);

    clock.advance(incidentConfig.durationMs);
    const got = await getIncident(app, a.token);
    expect(got.incident).toMatchObject({ id: 1, status: 'expired', endsInMs: 0 });
    expect(got.nextInMs).toBeGreaterThan(0);
    expect((await inbox(app, a.token)).deliveries).toEqual([]);
    expect(errorCodeOf(await attack(app, a.token))).toBe('no_incident');
  });
});
