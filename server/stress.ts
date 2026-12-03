/**
 * 压测演练场（v0.6）服务端：开局锁编队、逐波抗压模拟、主动熔断收工、永久首通里程碑与本周峰值 QPS 榜。
 * 每日次数按 gameDay（6:00 换日）重置；跨天未打完的旧局不再阻挡新局。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { StressDelivery } from '../src/core/delivery';
import { workingUids } from '../src/core/dispatch';
import { gameWeek } from '../src/core/gym';
import { createRng, type Rng } from '../src/core/rng';
import type { SaveV10 } from '../src/core/save';
import {
  initialStressState,
  previewStressWaveEnemies,
  runStressWave,
  stressMaxHpOf,
  stressReward,
  stressScore,
  stressWaveSeed,
  type StressState,
  type StressStatus,
} from '../src/core/stress';
import { gameDay } from '../src/core/supply';
import { isRecord } from '../src/core/world';
import { creatures } from '../src/data/creatures';
import { isStressSpikeWave, stressConfig, stressQpsForWave } from '../src/data/stress-config';
import type {
  StressFightResponse,
  StressLeaveResponse,
  StressMemberView,
  StressRankEntry,
  StressResponse,
  StressRunView,
  StressSummary,
} from '../src/shared/api';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { loadUserSave } from './save-store';
import { insertDelivery, lockedUids } from './trades';

export interface StressDeps {
  db: Database.Database;
  clock: Clock;
  rng: Rng;
}

interface StressRow {
  id: number;
  userId: number;
  dayKey: number;
  weekKey: number;
  seed: number;
  lineup: string;
  hp: string;
  fallen: string;
  waves: number;
  qps: number;
  rounds: number;
  hpPercent: number;
  status: string;
  createdAt: number;
  finishedAt: number | null;
}

interface BestRow {
  waves: number;
  qps: number;
}

interface BoardQueryRow {
  userId: number;
  name: string;
  waves: number;
  qps: number;
  rounds: number;
}

const RUN_SELECT = `
  SELECT id, user_id AS userId, day_key AS dayKey, week_key AS weekKey, seed, lineup, hp, fallen,
         waves, qps, rounds, hp_percent AS hpPercent, status, created_at AS createdAt,
         finished_at AS finishedAt
  FROM stress_runs`;

export function registerStressRoutes(router: Router, deps: StressDeps): void {
  const { db, clock, rng } = deps;

  router.add('GET', '/api/stress', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = loadUserSave(db, me.id, now)?.save ?? null;
    return { status: 200, body: stressResponse(db, me.id, save, now) };
  });

  router.add('POST', '/api/stress/start', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const day = gameDay(now);
    const week = gameWeek(now);
    if (attemptsLeft(db, me.id, day) <= 0) {
      throw new HttpError(429, 'daily_limit', '今天的压测次数用完了');
    }
    if (openRun(db, me.id, day) !== null) {
      throw new HttpError(409, 'run_open', '当前压测还没结束，先继续冲击或熔断收工');
    }
    const lineup = readLineup(req.body, save, db, me.id);
    const state = initialStressState(save, lineup);
    const seed = rng.int(0, 2 ** 31 - 1);
    db.prepare(
      `INSERT INTO stress_runs (user_id, day_key, week_key, seed, lineup, hp, fallen,
         waves, qps, rounds, hp_percent, status, created_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 'open', ?, NULL)`,
    ).run(
      me.id,
      day,
      week,
      seed,
      JSON.stringify(lineup),
      JSON.stringify(state.hp),
      JSON.stringify(state.fallen),
      now,
    );
    return { status: 201, body: stressResponse(db, me.id, save, now) };
  });

  router.add('POST', '/api/stress/fight', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const run = requireOpenRun(db, me.id, now);
    const state = stateOf(run);
    if (state.status !== 'open' || state.waves >= stressConfig.maxWaves) {
      throw new HttpError(409, 'bad_state', '当前压测已结束');
    }
    const lineup = lineupOf(run);
    if (lineup.some((uid) => !save.collection.some((item) => item.uid === uid))) {
      throw new HttpError(409, 'bad_lineup', '编队里有精灵已经不在了，请先熔断收工');
    }
    const nextWave = state.waves + 1;
    const fightRng = createRng(stressWaveSeed(run.seed, nextWave));
    const fight = runStressWave(save, lineup, state, now, fightRng);
    persist(db, run.id, fight.state);
    const delivery =
      fight.state.status !== 'open' ? finish(db, run, save, fight.state, now) : null;
    const fainted = fight.state.fallen.filter((uid) => !state.fallen.includes(uid));
    const body: StressFightResponse = {
      ...stressResponse(db, me.id, save, now),
      fight: {
        won: fight.won,
        wave: fight.wave,
        qps: fight.qps,
        rounds: fight.record.turns,
        fainted,
        healed: fight.healed,
        delivery,
      },
    };
    return { status: 200, body };
  });

  router.add('POST', '/api/stress/leave', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const run = requireOpenRun(db, me.id, now);
    const state = stateOf(run);
    if (state.status !== 'open') {
      throw new HttpError(409, 'bad_state', '这一局压测已经结束了');
    }
    const left: StressState = { ...state, status: 'left' };
    persist(db, run.id, left);
    const delivery = finish(db, run, save, left, now);
    const body: StressLeaveResponse = {
      ...stressResponse(db, me.id, save, now),
      delivery,
    };
    return { status: 200, body };
  });
}

function requireSave(db: Database.Database, userId: number, now: number): SaveV10 {
  const mine = loadUserSave(db, userId, now);
  if (mine === null) {
    throw new HttpError(400, 'no_save', '还没有云端存档，先在游戏里打开一次');
  }
  return mine.save;
}

/** 今日剩余压测局数。 */
function attemptsLeft(db: Database.Database, userId: number, day: number): number {
  const used =
    db
      .prepare<[number, number], { n: number }>(
        'SELECT COUNT(*) AS n FROM stress_runs WHERE user_id = ? AND day_key = ?',
      )
      .get(userId, day)?.n ?? 0;
  return Math.max(0, stressConfig.dailyRuns - used);
}

/** 今日进行中的压测局；跨天旧局不再阻挡新局。 */
function openRun(db: Database.Database, userId: number, day: number): StressRow | null {
  return (
    db
      .prepare<[number, number], StressRow>(
        `${RUN_SELECT} WHERE user_id = ? AND day_key = ? AND status = 'open' ORDER BY id DESC LIMIT 1`,
      )
      .get(userId, day) ?? null
  );
}

function requireOpenRun(db: Database.Database, userId: number, now: number): StressRow {
  const run = openRun(db, userId, gameDay(now));
  if (run === null) {
    throw new HttpError(409, 'bad_state', '现在没有进行中的压测');
  }
  return run;
}

/** 校验编队：1–3 只、不重复、属于自己、且不在打工或交换锁定中。 */
function readLineup(
  body: unknown,
  save: SaveV10,
  db: Database.Database,
  userId: number,
): string[] {
  const raw = isRecord(body) && Array.isArray(body.lineup) ? body.lineup : null;
  if (raw === null || !raw.every((uid) => typeof uid === 'string')) {
    throw new HttpError(400, 'bad_lineup', '编队格式不对');
  }
  const lineup = raw as string[];
  if (lineup.length < stressConfig.lineupMin || lineup.length > stressConfig.lineupMax) {
    throw new HttpError(
      400,
      'bad_lineup',
      `编队要选 ${stressConfig.lineupMin}–${stressConfig.lineupMax} 只`,
    );
  }
  if (new Set(lineup).size !== lineup.length) {
    throw new HttpError(400, 'bad_lineup', '编队里不能有重复的精灵');
  }
  const owned = new Set(save.collection.map((item) => item.uid));
  if (lineup.some((uid) => !owned.has(uid))) {
    throw new HttpError(400, 'bad_lineup', '编队里有不属于你的精灵');
  }
  const busy = new Set([...workingUids(save), ...lockedUids(db, userId)]);
  if (lineup.some((uid) => busy.has(uid))) {
    throw new HttpError(400, 'bad_lineup', '打工中或交换中的精灵不能参加压测');
  }
  return lineup;
}

function lineupOf(row: StressRow): string[] {
  return JSON.parse(row.lineup) as string[];
}

function stateOf(row: StressRow): StressState {
  return {
    waves: row.waves,
    qps: row.qps,
    hp: JSON.parse(row.hp) as Record<string, number>,
    fallen: JSON.parse(row.fallen) as string[],
    rounds: row.rounds,
    status: row.status as StressStatus,
  };
}

function persist(db: Database.Database, runId: number, state: StressState): void {
  db.prepare(
    `UPDATE stress_runs
     SET hp = ?, fallen = ?, waves = ?, qps = ?, rounds = ?, status = ?
     WHERE id = ?`,
  ).run(
    JSON.stringify(state.hp),
    JSON.stringify(state.fallen),
    state.waves,
    state.qps,
    state.rounds,
    state.status,
    runId,
  );
}

/**
 * 结算一局压测：记录新达成的永久里程碑，若至少扛过 1 波则投递收件箱交付单并返回该交付单。
 */
function finish(
  db: Database.Database,
  row: StressRow,
  save: SaveV10,
  state: StressState,
  now: number,
): StressDelivery | null {
  const lineup = lineupOf(row);
  const score = stressScore(save, lineup, state);
  return db.transaction((): StressDelivery | null => {
    const newlyClaimed: number[] = [];
    for (const milestone of stressConfig.milestones) {
      if (milestone.wave <= state.waves) {
        const inserted = db
          .prepare('INSERT OR IGNORE INTO stress_milestones (user_id, wave, at) VALUES (?, ?, ?)')
          .run(row.userId, milestone.wave, now);
        if (inserted.changes > 0) {
          newlyClaimed.push(milestone.wave);
        }
      }
    }
    let delivery: StressDelivery | null = null;
    if (state.waves > 0) {
      const reward = stressReward(state.waves, newlyClaimed);
      delivery = {
        id: `stress-${row.id}`,
        kind: 'stress',
        at: now,
        runId: row.id,
        waves: state.waves,
        qps: state.qps,
        milestones: newlyClaimed,
        blocks: reward.blocks,
        points: reward.points,
      };
      insertDelivery(db, row.userId, now, delivery);
    }
    db.prepare(
      `UPDATE stress_runs
       SET hp_percent = ?, waves = ?, qps = ?, rounds = ?, status = ?, finished_at = ?
       WHERE id = ?`,
    ).run(score.hpPercent, state.waves, state.qps, state.rounds, state.status, now, row.id);
    return delivery;
  })();
}

function runView(row: StressRow, save: SaveV10 | null): StressRunView {
  const state = stateOf(row);
  const fallbackCreatureId = creatures[0]?.id ?? '';
  const members: StressMemberView[] = lineupOf(row).map((uid) => {
    const item = save?.collection.find((ind) => ind.uid === uid);
    const maxHp =
      (save === null ? null : stressMaxHpOf(save, uid)) ?? Math.max(1, state.hp[uid] ?? 1);
    return {
      uid,
      creatureId: item?.creatureId ?? fallbackCreatureId,
      level: item?.level ?? 1,
      stage: item?.stage ?? ('alpha' as const),
      shiny: item?.shiny ?? false,
      hp: Math.max(0, state.hp[uid] ?? 0),
      maxHp,
      fallen: state.fallen.includes(uid),
    };
  });
  const nextWave = Math.min(state.waves + 1, stressConfig.maxWaves);
  const nextQps = stressQpsForWave(nextWave);
  const nextSpike = isStressSpikeWave(nextWave);
  const nextEnemies =
    state.status === 'open' && state.waves < stressConfig.maxWaves
      ? previewStressWaveEnemies(row.seed, nextWave)
      : [];
  return {
    id: row.id,
    status: state.status,
    waves: state.waves,
    qps: state.qps,
    nextWave,
    nextQps,
    nextSpike,
    nextEnemies,
    rounds: state.rounds,
    members,
  };
}

/**
 * 本周个人最佳已完赛记录（至少扛过 1 波，排序口径与周榜一致）。
 * TODO(规则待定): bestWaves / bestQps 按本周已完成且 waves > 0 的最好一局统计，与本周峰值榜一致。
 */
function bestOf(db: Database.Database, userId: number, week: number): BestRow | null {
  return (
    db
      .prepare<[number, number], BestRow>(
        `SELECT waves, qps
         FROM stress_runs
         WHERE user_id = ? AND week_key = ? AND finished_at IS NOT NULL AND waves > 0
         ORDER BY waves DESC, hp_percent DESC, rounds ASC, finished_at ASC, id ASC
         LIMIT 1`,
      )
      .get(userId, week) ?? null
  );
}

function claimedMilestonesOf(db: Database.Database, userId: number): number[] {
  return db
    .prepare<[number], { wave: number }>(
      'SELECT wave FROM stress_milestones WHERE user_id = ? ORDER BY wave ASC',
    )
    .all(userId)
    .map((row) => row.wave);
}

/** 周榜：本周每位玩家已完成且 waves > 0 的最好成绩，按波数、剩余体力百分比、回合数、完成时间排。 */
function boardOf(db: Database.Database, week: number): StressRankEntry[] {
  const rows = db
    .prepare<[number, number], BoardQueryRow>(
      `SELECT userId, name, waves, qps, rounds FROM (
         SELECT r.user_id AS userId, u.name AS name, r.waves AS waves, r.qps AS qps,
                r.hp_percent AS hpPercent, r.rounds AS rounds, r.finished_at AS finishedAt,
                ROW_NUMBER() OVER (
                  PARTITION BY r.user_id
                  ORDER BY r.waves DESC, r.hp_percent DESC, r.rounds ASC, r.finished_at ASC, r.id ASC
                ) AS rn
         FROM stress_runs r JOIN users u ON u.id = r.user_id
         WHERE r.week_key = ? AND r.finished_at IS NOT NULL AND r.waves > 0
       ) WHERE rn = 1
       ORDER BY waves DESC, hpPercent DESC, rounds ASC, finishedAt ASC, userId ASC
       LIMIT ?`,
    )
    .all(week, stressConfig.boardSize);
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: row.name,
    waves: row.waves,
    qps: row.qps,
    rounds: row.rounds,
  }));
}

function stressResponse(
  db: Database.Database,
  userId: number,
  save: SaveV10 | null,
  now: number,
): StressResponse {
  const day = gameDay(now);
  const week = gameWeek(now);
  const run = openRun(db, userId, day);
  const best = bestOf(db, userId, week);
  return {
    attemptsLeft: attemptsLeft(db, userId, day),
    run: run === null ? null : runView(run, save),
    bestWaves: best === null ? null : best.waves,
    bestQps: best === null ? null : best.qps,
    claimedMilestones: claimedMilestonesOf(db, userId),
    board: boardOf(db, week),
  };
}

/** 同步响应里的压测摘要（工作台区块用）：不读存档。 */
export function stressSummary(db: Database.Database, userId: number, now: number): StressSummary {
  const day = gameDay(now);
  const week = gameWeek(now);
  const run = openRun(db, userId, day);
  const best = bestOf(db, userId, week);
  return {
    attemptsLeft: attemptsLeft(db, userId, day),
    run: run === null ? null : { waves: run.waves, nextQps: stressQpsForWave(run.waves + 1) },
    bestQps: best === null ? null : best.qps,
  };
}
