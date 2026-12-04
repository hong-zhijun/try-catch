import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import type { StressDelivery } from '../src/core/delivery';
import { createRng } from '../src/core/rng';
import { addCaught, newSave, type SaveV10 } from '../src/core/save';
import { skillFieldsOf } from '../src/core/stats';
import { creatures } from '../src/data/creatures';
import { dispatchTemplates } from '../src/data/dispatch';
import { stressConfig, stressPointsFor } from '../src/data/stress-config';
import {
  isStressDelivery,
  type StressFightResponse,
  type StressLeaveResponse,
  type StressResponse,
} from '../src/shared/api';
import { registerAccountRoutes } from './accounts';
import { migrateDb, openDb, schemaMigrations } from './db';
import { createRouter, type ApiRequest, type ApiResponse, type Router } from './http';
import { registerSaveRoutes } from './saves';
import { registerStressRoutes, stressSummary } from './stress';
import { registerTradeRoutes } from './trades';

/** 2026-12-02（周三）09:00 UTC（北京时间 17:00，UTC 与 UTC+8 均落在早起型窗口内）。 */
const NOW = Date.UTC(2026, 11, 2, 9, 0);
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
  const rng = createRng(1);
  const router: Router = createRouter();
  const deps = { db, clock, rng };
  registerAccountRoutes(router, deps);
  registerSaveRoutes(router, deps);
  registerTradeRoutes(router, deps);
  registerStressRoutes(router, deps);
  return { db, clock, router };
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

async function account(router: Router, name: string): Promise<Account> {
  const res = await router.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  const body = res.body as { token: string; user: { id: number } };
  return { token: body.token, id: body.user.id };
}

async function upload(router: Router, token: string, save: SaveV10): Promise<void> {
  const res = await router.handle(
    request('PUT', '/api/save', {
      token,
      body: { baseRev: 0, save: JSON.parse(JSON.stringify(save)) },
    }),
  );
  expect(res.status).toBe(200);
}

const LINEUP = ['stress-1', 'stress-2', 'stress-3'];

/** 三只不同族群的满练度精灵、无任何道馆徽章（验证零徽章门槛且跨时区稳定）。 */
function strongNoBadgeSave(now: number = NOW): SaveV10 {
  let save = newSave(now, createRng(1));
  const seenFamilies = new Set<string>();
  const ids: string[] = [];
  for (const c of creatures) {
    if ((c.rarity === 'fatal' || c.rarity === 'error') && !seenFamilies.has(c.family)) {
      seenFamilies.add(c.family);
      ids.push(c.id);
      if (ids.length === 3) break;
    }
  }
  const traits = { indent: 'space' as const, schedule: 'early' as const, editor: 'VS Code' as const };
  ids.forEach((creatureId, index) => {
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
  return save;
}

function starterSave(now: number = NOW): SaveV10 {
  return newSave(now, createRng(7));
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

function stressDeliveriesOf(db: Database.Database): StressDelivery[] {
  const rows = db
    .prepare<[], { payload: string }>('SELECT payload FROM deliveries ORDER BY rowid ASC')
    .all();
  return rows
    .map((row) => JSON.parse(row.payload) as unknown)
    .filter(isStressDelivery);
}

describe('压测演练场服务端：零门槛、每日次数与编队校验', () => {
  it('没有任何道馆徽章且仅选 1 只空闲初始精灵即可开局', async () => {
    const { db, router, clock } = setup();
    const a = await account(router, '新人甲');
    const save = starterSave();
    await upload(router, a.token, save);

    const starterUid = save.collection[0].uid;
    const res = await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: [starterUid] } }),
    );
    expect(res.status).toBe(201);
    const body = res.body as StressResponse;
    expect(body.attemptsLeft).toBe(stressConfig.dailyRuns - 1);
    expect(body.run?.waves).toBe(0);
    expect(body.run?.qps).toBe(0);
    expect(body.run?.nextWave).toBe(1);
    expect(body.run?.nextQps).toBe(100);
    expect(body.run?.nextSpike).toBe(false);
    expect(body.run?.nextEnemies).toHaveLength(3);
    expect(body.run?.members).toHaveLength(1);

    expect(stressSummary(db, a.id, clock.now())).toEqual({
      attemptsLeft: stressConfig.dailyRuns - 1,
      run: { waves: 0, nextQps: 100 },
      bestQps: null,
    });
  });

  it('编队人数越界、重复、非本人精灵、打工或交换锁定中的精灵都被拦截', async () => {
    const { router } = setup();
    const a = await account(router, '甲');
    const b = await account(router, '乙');
    const baseSave = strongNoBadgeSave();
    const workingSave: SaveV10 = {
      ...baseSave,
      dispatch: {
        ...baseSave.dispatch,
        jobs: [
          {
            ticket: {
              id: 'job-1',
              templateId: dispatchTemplates[0].id,
              difficulty: 'easy',
              slots: 1,
              level: 1,
              reqs: [],
            },
            uids: [LINEUP[0]],
            startedAt: NOW,
            endsAt: NOW + DAY,
            chance: 0.9,
          },
        ],
      },
    };
    await upload(router, a.token, workingSave);
    const saveB = starterSave();
    await upload(router, b.token, saveB);

    // 发起交换锁定 LINEUP[1]
    const tradeRes = await router.handle(
      request('POST', '/api/trades', {
        token: a.token,
        body: { toId: b.id, giveUid: LINEUP[1], wantUid: saveB.collection[0].uid },
      }),
    );
    expect(tradeRes.status).toBe(201);

    // 0 只、超过 3 只、重复、不存在
    expect(
      errorCodeOf(
        await router.handle(request('POST', '/api/stress/start', { token: a.token, body: { lineup: [] } })),
      ),
    ).toBe('bad_lineup');
    expect(
      errorCodeOf(
        await router.handle(
          request('POST', '/api/stress/start', {
            token: a.token,
            body: { lineup: [LINEUP[2], LINEUP[2]] },
          }),
        ),
      ),
    ).toBe('bad_lineup');
    expect(
      errorCodeOf(
        await router.handle(
          request('POST', '/api/stress/start', { token: a.token, body: { lineup: ['missing'] } }),
        ),
      ),
    ).toBe('bad_lineup');
    // 打工中与交换锁定中
    expect(
      errorCodeOf(
        await router.handle(
          request('POST', '/api/stress/start', { token: a.token, body: { lineup: [LINEUP[0]] } }),
        ),
      ),
    ).toBe('bad_lineup');
    expect(
      errorCodeOf(
        await router.handle(
          request('POST', '/api/stress/start', { token: a.token, body: { lineup: [LINEUP[1]] } }),
        ),
      ),
    ).toBe('bad_lineup');

    // 空闲的 LINEUP[2] 可以正常开局
    const ok = await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: [LINEUP[2]] } }),
    );
    expect(ok.status).toBe(201);
  });

  it('每日最多 3 局；跨天未打完的旧局不阻挡新局，且次日恢复满次数', async () => {
    const { router, clock } = setup();
    const a = await account(router, '甲');
    await upload(router, a.token, strongNoBadgeSave());

    // 第 1、2 局主动熔断收工（0 波收工不投空交付单）
    for (let i = 0; i < 2; i++) {
      expect(
        (
          await router.handle(
            request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
          )
        ).status,
      ).toBe(201);
      const leaveRes = await router.handle(request('POST', '/api/stress/leave', { token: a.token }));
      expect(leaveRes.status).toBe(200);
      expect((leaveRes.body as StressLeaveResponse).delivery).toBeNull();
    }

    // 第 3 局开启后故意不收工
    expect(
      (
        await router.handle(
          request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
        )
      ).status,
    ).toBe(201);

    // 当天再开报 daily_limit
    const fourth = await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    expect(fourth.status).toBe(429);
    expect(errorCodeOf(fourth)).toBe('daily_limit');

    // 跨到第二天：昨日未结束的 open 局不再阻挡，今日可正常开新局
    clock.advance(DAY);
    const nextDayGet = await router.handle(request('GET', '/api/stress', { token: a.token }));
    expect((nextDayGet.body as StressResponse).attemptsLeft).toBe(stressConfig.dailyRuns);
    expect((nextDayGet.body as StressResponse).run).toBeNull();

    const nextDayStart = await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    expect(nextDayStart.status).toBe(201);
  });
});

describe('压测演练场服务端：里程碑、封顶通关、熔断结算与周榜', () => {
  it('打过 3 波后主动熔断收工：发放首通里程碑与复用点，二刷同里程碑不重复发放', async () => {
    const { db, router } = setup();
    const a = await account(router, '甲');
    await upload(router, a.token, strongNoBadgeSave());

    await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    for (let w = 1; w <= 3; w++) {
      const fightRes = await router.handle(request('POST', '/api/stress/fight', { token: a.token }));
      expect(fightRes.status).toBe(200);
      const body = fightRes.body as StressFightResponse;
      expect(body.fight.won).toBe(true);
      expect(body.fight.wave).toBe(w);
      expect(body.fight.delivery).toBeNull();
    }

    const leaveRes = await router.handle(request('POST', '/api/stress/leave', { token: a.token }));
    expect(leaveRes.status).toBe(200);
    const leaveBody = leaveRes.body as StressLeaveResponse;
    expect(leaveBody.run).toBeNull();
    expect(leaveBody.bestWaves).toBe(3);
    expect(leaveBody.bestQps).toBe(500);
    expect(leaveBody.claimedMilestones).toEqual([3]);
    expect(leaveBody.delivery).toMatchObject({
      kind: 'stress',
      waves: 3,
      qps: 500,
      milestones: [3],
      blocks: { runtime: 2 },
      points: stressPointsFor(3),
    });

    // 再开一局同样打 3 波后收工，第 3 波里程碑不再重复给块
    await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    for (let w = 1; w <= 3; w++) {
      await router.handle(request('POST', '/api/stress/fight', { token: a.token }));
    }
    const leaveAgain = await router.handle(request('POST', '/api/stress/leave', { token: a.token }));
    const leaveAgainBody = leaveAgain.body as StressLeaveResponse;
    expect(leaveAgainBody.delivery).toMatchObject({
      waves: 3,
      qps: 500,
      milestones: [],
      blocks: {},
      points: stressPointsFor(3),
    });
    expect(stressDeliveriesOf(db)).toHaveLength(2);
  });

  it('一路打穿第 25 波封顶时自动 completed 并当场结算全里程碑奖励', async () => {
    const { db, router, clock } = setup();
    const a = await account(router, '满级大佬');
    await upload(router, a.token, strongNoBadgeSave());

    await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    let lastFight: StressFightResponse | null = null;
    for (let w = 1; w <= stressConfig.maxWaves; w++) {
      const res = await router.handle(request('POST', '/api/stress/fight', { token: a.token }));
      expect(res.status).toBe(200);
      lastFight = res.body as StressFightResponse;
      if (!lastFight.fight.won || lastFight.run === null) {
        break;
      }
      if (lastFight.run.nextWave % 5 === 0) {
        expect(lastFight.run.nextSpike).toBe(true);
      }
    }

    expect(lastFight).not.toBeNull();
    expect(lastFight?.fight.won).toBe(true);
    expect(lastFight?.fight.wave).toBe(stressConfig.maxWaves);
    expect(lastFight?.fight.qps).toBe(1_000_000);
    expect(lastFight?.run).toBeNull();
    expect(lastFight?.claimedMilestones).toEqual([3, 6, 10, 15]);
    expect(lastFight?.fight.delivery).toMatchObject({
      kind: 'stress',
      waves: 25,
      qps: 1_000_000,
      milestones: [3, 6, 10, 15],
      blocks: { runtime: 2, exception: 2, throwable: 2, 'catch-all': 1 },
      points: stressPointsFor(25),
    });
    expect(stressSummary(db, a.id, clock.now())).toEqual({
      attemptsLeft: stressConfig.dailyRuns - 1,
      run: null,
      bestQps: 1_000_000,
    });
  });

  it('周榜只统计 waves > 0 的完赛记录，严格按波数、剩余体力百分比、回合数、完赛时间排序', async () => {
    const { db, router, clock } = setup();
    const a = await account(router, '甲');
    const b = await account(router, '乙');
    const c = await account(router, '丙');
    await upload(router, a.token, strongNoBadgeSave());
    await upload(router, b.token, strongNoBadgeSave());
    await upload(router, c.token, strongNoBadgeSave());

    // 丙 0 波直接收工：不应上榜
    await router.handle(
      request('POST', '/api/stress/start', { token: c.token, body: { lineup: LINEUP } }),
    );
    await router.handle(request('POST', '/api/stress/leave', { token: c.token }));

    // 甲、乙各打 1 波后收工（甲先收工，乙晚 10 秒收工）
    await router.handle(
      request('POST', '/api/stress/start', { token: a.token, body: { lineup: LINEUP } }),
    );
    await router.handle(request('POST', '/api/stress/fight', { token: a.token }));
    await router.handle(request('POST', '/api/stress/leave', { token: a.token }));

    clock.advance(10_000);
    await router.handle(
      request('POST', '/api/stress/start', { token: b.token, body: { lineup: LINEUP } }),
    );
    await router.handle(request('POST', '/api/stress/fight', { token: b.token }));
    await router.handle(request('POST', '/api/stress/leave', { token: b.token }));

    // 统一成相同波数、体力、回合，验证先完赛的甲排前面
    db.prepare('UPDATE stress_runs SET waves = 5, qps = 2000, hp_percent = 80, rounds = 10 WHERE waves > 0').run();
    const tieTime = (await router.handle(request('GET', '/api/stress', { token: a.token })))
      .body as StressResponse;
    expect(tieTime.board.map((r) => r.name)).toEqual(['甲', '乙']);

    // 乙回合更少时反超
    db.prepare('UPDATE stress_runs SET rounds = 8 WHERE user_id = ?').run(b.id);
    const tieRounds = (await router.handle(request('GET', '/api/stress', { token: a.token })))
      .body as StressResponse;
    expect(tieRounds.board.map((r) => r.name)).toEqual(['乙', '甲']);

    // 甲剩余体力更高时反超
    db.prepare('UPDATE stress_runs SET hp_percent = 95 WHERE user_id = ?').run(a.id);
    const tieHp = (await router.handle(request('GET', '/api/stress', { token: a.token })))
      .body as StressResponse;
    expect(tieHp.board.map((r) => r.name)).toEqual(['甲', '乙']);

    // 乙波数更高时排第一
    db.prepare('UPDATE stress_runs SET waves = 8, qps = 10000 WHERE user_id = ?').run(b.id);
    const byWaves = (await router.handle(request('GET', '/api/stress', { token: a.token })))
      .body as StressResponse;
    expect(byWaves.board.map((r) => r.name)).toEqual(['乙', '甲']);
  });
});
