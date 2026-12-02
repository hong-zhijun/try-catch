import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import type { IterationDelivery } from '../src/core/iteration';
import type { IterationResponse, SyncResponse } from '../src/shared/api';
import { createApp, type App } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

/** 北京时间 2026-11-30（周一）10:30。 */
const NOW = Date.UTC(2026, 10, 30, 10 - 8, 30);
/** 本周周期起点 2026-11-30 10:00、结算时刻 2026-12-04 18:00（都是北京时间）。 */
const WEEK_START = Date.UTC(2026, 10, 30, 10 - 8, 0);
const FRIDAY_18 = Date.UTC(2026, 11, 4, 18 - 8, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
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

async function iteration(app: App, token: string): Promise<IterationResponse> {
  const res = await app.handle(request('GET', '/api/iteration', { token }));
  expect(res.status).toBe(200);
  return res.body as IterationResponse;
}

/** 直接往服务器自己的表里塞一条抓到记录（贡献回填只认这三张表）。 */
function addCatch(db: Database.Database, userId: number, at: number): void {
  db.prepare(
    `INSERT INTO catches (user_id, creature_id, shiny, location, at, received_at, broadcast)
     VALUES (?, '001', 0, 'workspace', ?, ?, 0)`,
  ).run(userId, at, at);
}

function addBattle(db: Database.Database, attackerId: number, at: number, win: boolean): void {
  db.prepare(
    `INSERT INTO battles (attacker_id, defender_id, created_at, result, record, defender_seen)
     VALUES (?, ?, ?, ?, '{}', 0)`,
  ).run(attackerId, attackerId, at, win ? 'attacker' : 'defender');
}

function addIncidentAttack(db: Database.Database, userId: number, at: number): void {
  const existing = db.prepare<[], { id: number }>('SELECT id FROM incidents LIMIT 1').get();
  let incidentId = existing?.id;
  if (incidentId === undefined) {
    const inserted = db
      .prepare(
        `INSERT INTO incidents (boss_id, traits, max_hp, started_at, ends_at, resolved_at)
         VALUES ('prod-fire', '{"indent":"space","schedule":"early","editor":"vim"}', 1000, ?, ?, NULL)`,
      )
      .run(NOW, NOW + 3 * DAY);
    incidentId = Number(inserted.lastInsertRowid);
  }
  db.prepare(
    `INSERT INTO incident_attacks (incident_id, user_id, created_at, damage, record)
     VALUES (?, ?, ?, 100, '{}')`,
  ).run(incidentId, userId, at);
}

function deliveriesOf(db: Database.Database): IterationDelivery[] {
  const rows = db
    .prepare<[], { payload: string }>('SELECT payload FROM deliveries ORDER BY id')
    .all();
  return rows.map((row) => JSON.parse(row.payload) as IterationDelivery);
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

describe('迭代周期：开周期和目标', () => {
  it('第一次访问就开本周的周期：周一 10:00 起、周五 18:00 结算，目标按活跃人数算', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const got = await iteration(app, a.token);
    expect(got.iteration).toMatchObject({
      label: 'v2026.W49',
      startsAt: WEEK_START,
      endsAt: FRIDAY_18,
      // 1 个活跃玩家：12 × 5 × 0.75 = 45
      target: 45,
      commits: 0,
      participants: 0,
      status: 'open',
      achieved: null,
      board: [],
      mine: { commits: 0, rank: null, catch: 0, pvpWin: 0, incident: 0, duty: 0 },
      reward: null,
    });
    // 再问还是同一个周期
    expect((await iteration(app, a.token)).iteration?.id).toBe(got.iteration?.id);
  });

  it('没登录不能看', async () => {
    const { app } = setup();
    const res = await app.handle(request('GET', '/api/iteration'));
    expect(res.status).toBe(401);
    expect(errorCodeOf(res)).toBe('unauthorized');
  });
});

describe('迭代周期：贡献回填', () => {
  it('抓到、PvP 胜场、事故出战都折算成提交，PvP 输了不算', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    addCatch(db, a.id, WEEK_START + HOUR);
    addCatch(db, a.id, WEEK_START + DAY);
    addBattle(db, a.id, WEEK_START + 2 * HOUR, true);
    addBattle(db, a.id, WEEK_START + 3 * HOUR, false);
    addIncidentAttack(db, a.id, WEEK_START + 4 * HOUR);

    const got = await iteration(app, a.token);
    // 抓 2 只（2）+ 赢 1 场（3）+ 出战 1 次（2）= 7
    expect(got.iteration?.mine).toEqual({
      commits: 7,
      rank: 1,
      catch: 2,
      pvpWin: 1,
      incident: 1,
      duty: 0,
    });
    expect(got.iteration?.commits).toBe(7);
    expect(got.iteration?.participants).toBe(1);
    expect(got.iteration?.board).toEqual([{ rank: 1, userId: a.id, name: '甲', commits: 7 }]);
  });

  it('重复访问不会重复入账', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    addCatch(db, a.id, WEEK_START + HOUR);
    expect((await iteration(app, a.token)).iteration?.commits).toBe(1);
    expect((await iteration(app, a.token)).iteration?.commits).toBe(1);
    expect((await iteration(app, a.token)).iteration?.mine.catch).toBe(1);
  });

  it('只算周期内的：周一 10:00 之前和周五 18:00 之后都不算', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    addCatch(db, a.id, WEEK_START - MINUTE);
    addCatch(db, a.id, FRIDAY_18);
    addCatch(db, a.id, WEEK_START + HOUR);
    expect((await iteration(app, a.token)).iteration?.mine.catch).toBe(1);
  });

  it('值班通过的关数按每关 2 次提交折算', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    db.prepare(
      `INSERT INTO duty_runs (user_id, week_key, seed, lineup, hp, fallen, alert_index,
         pending_choice, buff, offer, choices, status, cleared, rounds, hp_percent, created_at, finished_at)
       VALUES (?, 0, 1, '[]', '{}', '[]', 2, 0, NULL, '[]', '[]', 'left', 2, 10, 50, ?, ?)`,
    ).run(a.id, WEEK_START + HOUR, WEEK_START + HOUR);
    const got = await iteration(app, a.token);
    expect(got.iteration?.mine.duty).toBe(2);
    expect(got.iteration?.mine.commits).toBe(4);
  });

  it('多条贡献按提交数排名，一样多时先达到的在前', async () => {
    const { db, app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    addCatch(db, a.id, WEEK_START + HOUR);
    addCatch(db, b.id, WEEK_START + 2 * HOUR);
    addCatch(db, b.id, WEEK_START + 3 * HOUR);
    const got = await iteration(app, a.token);
    expect(got.iteration?.board.map((entry) => entry.name)).toEqual(['乙', '甲']);
    expect(got.iteration?.mine.rank).toBe(2);
  });

  it('同步响应里带上迭代摘要', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const res = await app.handle(request('GET', '/api/sync', { token: a.token }));
    const body = res.body as SyncResponse;
    expect(body.iteration).toMatchObject({ label: 'v2026.W49', target: 45, status: 'open' });
  });
});

describe('迭代周期：结算', () => {
  it('周五 18:00 后第一次访问就结算：没达成只发参与奖，只发一次', async () => {
    const { db, clock, app } = setup();
    const a = await account(app, '甲');
    addCatch(db, a.id, WEEK_START + HOUR);
    clock.set(FRIDAY_18 + MINUTE);

    const got = await iteration(app, a.token);
    expect(got.iteration).toMatchObject({
      status: 'settled',
      achieved: false,
      commits: 1,
      reward: { blocks: { runtime: 2 }, points: 10 },
      rewarded: true,
      endsInMs: 0,
    });
    expect(got.iteration?.nextInMs).toBe(64 * HOUR - MINUTE);

    const sent = deliveriesOf(db);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      id: `iteration-${got.iteration?.id}-${a.id}`,
      kind: 'iteration',
      label: 'v2026.W49',
      achieved: false,
      rank: 1,
      commits: 1,
      points: 10,
    });

    // 再访问不会重复发
    await iteration(app, a.token);
    expect(deliveriesOf(db)).toHaveLength(1);
  });

  it('打满目标：参与奖之外，前三名各多拿一份，第四名没有', async () => {
    const { db, clock, app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    const d = await account(app, '丁');
    // 目标 4 人 × 12 × 5 × 0.75 = 180；给前三人各塞 180 只（起手时间错开一分钟，名次才唯一），第四人 1 只
    const starters = [a, b, c];
    starters.forEach((user, index) => {
      for (let i = 0; i < 180; i++) {
        addCatch(db, user.id, WEEK_START + HOUR + (index + i) * MINUTE);
      }
    });
    addCatch(db, d.id, WEEK_START + HOUR);

    clock.set(FRIDAY_18 + MINUTE);
    const got = await iteration(app, a.token);
    expect(got.iteration).toMatchObject({ status: 'settled', achieved: true, target: 180 });
    expect(got.iteration?.reward).toEqual({
      blocks: { runtime: 5, exception: 3 },
      points: 30 + 40,
    });

    const rewards = new Map(deliveriesOf(db).map((delivery) => [delivery.rank, delivery]));
    expect(rewards.get(1)?.points).toBe(70);
    expect(rewards.get(2)?.points).toBe(50);
    expect(rewards.get(3)?.points).toBe(40);
    expect(rewards.get(4)?.points).toBe(30);
    expect(rewards.get(4)?.blocks).toEqual({ runtime: 5, exception: 3 });
  });

  it('没参与的人没有奖励单，名次为空', async () => {
    const { db, clock, app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    addCatch(db, a.id, WEEK_START + HOUR);
    clock.set(FRIDAY_18 + MINUTE);

    const got = await iteration(app, b.token);
    expect(got.iteration?.mine.rank).toBeNull();
    expect(got.iteration?.reward).toBeNull();
    expect(got.iteration?.rewarded).toBe(false);
    expect(deliveriesOf(db).filter((delivery) => delivery.rank === 2)).toHaveLength(0);
    expect(deliveriesOf(db)).toHaveLength(1);
  });

  it('周末看还是这一周（已发版），下周一 10:00 开新的一周', async () => {
    const { clock, app } = setup();
    const a = await account(app, '甲');
    clock.set(FRIDAY_18 + DAY); // 周六
    const weekend = await iteration(app, a.token);
    expect(weekend.iteration?.status).toBe('settled');
    expect(weekend.iteration?.label).toBe('v2026.W49');

    clock.set(Date.UTC(2026, 11, 7, 10 - 8, 5)); // 下周一 10:05
    const next = await iteration(app, a.token);
    expect(next.iteration?.status).toBe('open');
    expect(next.iteration?.label).toBe('v2026.W50');
    expect(next.iteration?.id).not.toBe(weekend.iteration?.id);
  });
});
