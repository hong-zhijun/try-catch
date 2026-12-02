/**
 * 值班室（v0.5，PvE 副本）的服务端：开局锁名单、逐关模拟、周榜和结算奖励。
 * 战斗和体力都在服务器算（用云端存档里的个体），客户端只发名单和选择。
 * 每周次数按 gameWeek（周一 6:00）重置；上周没打完的局不再挡新的一局，也不发奖。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import {
  applyDutyCard,
  dutyMaxHpOf,
  dutyReward,
  dutyScore,
  initialDutyState,
  runDutyAlert,
  type DutyDelivery,
  type DutyState,
  type DutyStatus,
} from '../src/core/duty';
import { workingUids } from '../src/core/dispatch';
import { gameWeek } from '../src/core/gym';
import { isRecord } from '../src/core/world';
import { createRng, type Rng } from '../src/core/rng';
import type { SaveV10 } from '../src/core/save';
import { dutyConfig, findDutyCard } from '../src/data/duty-config';
import type {
  DutyBestView,
  DutyCardView,
  DutyFightResponse,
  DutyRankEntry,
  DutyResponse,
  DutyRunView,
  DutySummary,
} from '../src/shared/api';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { loadUserSave } from './save-store';
import { insertDelivery, lockedUids } from './trades';

export interface DutyDeps {
  db: Database.Database;
  clock: Clock;
  rng: Rng;
}

interface DutyRow {
  id: number;
  userId: number;
  weekKey: number;
  seed: number;
  lineup: string;
  hp: string;
  fallen: string;
  alertIndex: number;
  pendingChoice: number;
  buff: string | null;
  offer: string;
  choices: string;
  status: string;
  cleared: number;
  rounds: number;
  hpPercent: number;
  createdAt: number;
  finishedAt: number | null;
}

const RUN_SELECT = `
  SELECT id, user_id AS userId, week_key AS weekKey, seed, lineup, hp, fallen,
         alert_index AS alertIndex, pending_choice AS pendingChoice, buff, offer, choices,
         status, cleared, rounds, hp_percent AS hpPercent, created_at AS createdAt,
         finished_at AS finishedAt
  FROM duty_runs`;

export function registerDutyRoutes(router: Router, deps: DutyDeps): void {
  const { db, clock, rng } = deps;

  router.add('GET', '/api/duty', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = loadUserSave(db, me.id, now)?.save ?? null;
    return { status: 200, body: dutyResponse(db, me.id, save, now) };
  });

  router.add('POST', '/api/duty/start', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    if (!hasGoldBadge(save)) {
      throw new HttpError(403, 'locked', '要先通过任意一座道馆的终面才能值班');
    }
    const week = gameWeek(now);
    if (attemptsLeft(db, me.id, week) <= 0) {
      throw new HttpError(429, 'weekly_limit', '本周的值班次数用完了');
    }
    if (openRun(db, me.id, week) !== null) {
      throw new HttpError(409, 'run_open', '上一局还没打完，先去处理');
    }
    const lineup = readLineup(req.body, save, db, me.id);
    const state = initialDutyState(save, lineup);
    const seed = rng.int(0, 2 ** 31 - 1);
    db.prepare(
      `INSERT INTO duty_runs (user_id, week_key, seed, lineup, hp, fallen, alert_index,
         pending_choice, buff, offer, choices, status, cleared, rounds, hp_percent, created_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, '[]', '[]', 'open', 0, 0, 0, ?, NULL)`,
    ).run(
      me.id,
      week,
      seed,
      JSON.stringify(lineup),
      JSON.stringify(state.hp),
      JSON.stringify(state.fallen),
      state.alertIndex,
      now,
    );
    return { status: 201, body: dutyResponse(db, me.id, save, now) };
  });

  router.add('POST', '/api/duty/fight', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const run = requireOpenRun(db, me.id, now);
    const state = stateOf(run);
    if (state.status !== 'open' || state.pendingChoice) {
      throw new HttpError(409, 'bad_state', '先选完处理方案再打下一关');
    }
    const alert = dutyConfig.alerts[state.alertIndex];
    if (alert === undefined) {
      throw new HttpError(409, 'bad_state', '没有下一关了');
    }
    const lineup = lineupOf(run);
    if (lineup.some((uid) => !save.collection.some((item) => item.uid === uid))) {
      throw new HttpError(409, 'bad_lineup', '名单里有精灵已经不在了，先提前下班');
    }
    // 同一局里每关的随机数固定：同一个种子重放结果一样
    const fightRng = createRng((run.seed + state.alertIndex * 7919) % 2 ** 31);
    const fight = runDutyAlert(save, lineup, state, alert, now, fightRng);
    persist(db, run.id, fight.state);
    if (fight.state.status !== 'open') {
      finish(db, run, save, fight.state, now);
    }
    const fainted = fight.state.fallen.filter((uid) => !state.fallen.includes(uid));
    const body: DutyFightResponse = {
      ...dutyResponse(db, me.id, save, now),
      fight: {
        won: fight.won,
        rounds: fight.record.turns,
        cleared: fight.state.cleared,
        fainted,
      },
    };
    return { status: 200, body };
  });

  router.add('POST', '/api/duty/choice', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const run = requireOpenRun(db, me.id, now);
    const state = stateOf(run);
    if (!state.pendingChoice) {
      throw new HttpError(409, 'bad_state', '现在没有要选的处理方案');
    }
    const card = readCard(req.body);
    if (!state.offer.includes(card)) {
      throw new HttpError(400, 'bad_card', '这张卡不在这次的三选一里');
    }
    const next = applyDutyCard(save, lineupOf(run), state, card);
    persist(db, run.id, next);
    return { status: 200, body: dutyResponse(db, me.id, save, now) };
  });

  router.add('POST', '/api/duty/leave', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const save = requireSave(db, me.id, now);
    const run = requireOpenRun(db, me.id, now);
    const state = stateOf(run);
    if (state.status !== 'open') {
      throw new HttpError(409, 'bad_state', '这一局已经结束了');
    }
    const left: DutyState = { ...state, status: 'left', pendingChoice: false, offer: [] };
    persist(db, run.id, left);
    finish(db, run, save, left, now);
    return { status: 200, body: dutyResponse(db, me.id, save, now) };
  });
}

function requireSave(db: Database.Database, userId: number, now: number): SaveV10 {
  const mine = loadUserSave(db, userId, now);
  if (mine === null) {
    throw new HttpError(400, 'no_save', '还没有云端存档，先在游戏里打开一次');
  }
  return mine.save;
}

/** 解锁条件：任意一座道馆通过终面（金徽章）。 */
export function hasGoldBadge(save: SaveV10): boolean {
  return Object.values(save.gym.cleared).some((clear) => clear >= 3);
}

/** 本周还能值班几次。 */
function attemptsLeft(db: Database.Database, userId: number, week: number): number {
  const used =
    db
      .prepare<[number, number], { n: number }>(
        'SELECT COUNT(*) AS n FROM duty_runs WHERE user_id = ? AND week_key = ?',
      )
      .get(userId, week)?.n ?? 0;
  return Math.max(0, dutyConfig.weeklyRuns - used);
}

/** 本周还没打完的一局；上周没打完的不算（不再挡新的一局）。 */
function openRun(db: Database.Database, userId: number, week: number): DutyRow | null {
  return (
    db
      .prepare<[number, number], DutyRow>(
        `${RUN_SELECT} WHERE user_id = ? AND week_key = ? AND status = 'open' ORDER BY id DESC LIMIT 1`,
      )
      .get(userId, week) ?? null
  );
}

function requireOpenRun(db: Database.Database, userId: number, now: number): DutyRow {
  const run = openRun(db, userId, gameWeek(now));
  if (run === null) {
    throw new HttpError(409, 'bad_state', '现在没有在打的值班');
  }
  return run;
}

/** 名单：3–6 只、不重复、都属于自己、不在打工/交换中。 */
function readLineup(
  body: unknown,
  save: SaveV10,
  db: Database.Database,
  userId: number,
): string[] {
  const raw = isRecord(body) && Array.isArray(body.lineup) ? body.lineup : null;
  if (raw === null || !raw.every((uid) => typeof uid === 'string')) {
    throw new HttpError(400, 'bad_lineup', '名单格式不对');
  }
  const lineup = raw as string[];
  if (lineup.length < dutyConfig.lineupMin || lineup.length > dutyConfig.lineupMax) {
    throw new HttpError(
      400,
      'bad_lineup',
      `名单要 ${dutyConfig.lineupMin}–${dutyConfig.lineupMax} 只`,
    );
  }
  if (new Set(lineup).size !== lineup.length) {
    throw new HttpError(400, 'bad_lineup', '名单里不能有重复的精灵');
  }
  const owned = new Set(save.collection.map((item) => item.uid));
  if (lineup.some((uid) => !owned.has(uid))) {
    throw new HttpError(400, 'bad_lineup', '名单里有不属于你的精灵');
  }
  const busy = new Set([...workingUids(save), ...lockedUids(db, userId)]);
  if (lineup.some((uid) => busy.has(uid))) {
    throw new HttpError(400, 'bad_lineup', '打工中或交换中的精灵不能值班');
  }
  return lineup;
}

function readCard(body: unknown): string {
  if (!isRecord(body) || typeof body.card !== 'string') {
    throw new HttpError(400, 'bad_card', '没有选处理方案');
  }
  return body.card;
}

function lineupOf(row: DutyRow): string[] {
  return JSON.parse(row.lineup) as string[];
}

function stateOf(row: DutyRow): DutyState {
  return {
    alertIndex: row.alertIndex,
    hp: JSON.parse(row.hp) as Record<string, number>,
    fallen: JSON.parse(row.fallen) as string[],
    buff: row.buff === null ? null : (JSON.parse(row.buff) as DutyState['buff']),
    pendingChoice: row.pendingChoice === 1,
    offer: JSON.parse(row.offer) as string[],
    choices: JSON.parse(row.choices) as string[],
    status: row.status as DutyStatus,
    cleared: row.cleared,
    rounds: row.rounds,
  };
}

function persist(db: Database.Database, runId: number, state: DutyState): void {
  db.prepare(
    `UPDATE duty_runs SET alert_index = ?, hp = ?, fallen = ?, pending_choice = ?, buff = ?,
       offer = ?, choices = ?, status = ?, cleared = ?, rounds = ? WHERE id = ?`,
  ).run(
    state.alertIndex,
    JSON.stringify(state.hp),
    JSON.stringify(state.fallen),
    state.pendingChoice ? 1 : 0,
    state.buff === null ? null : JSON.stringify(state.buff),
    JSON.stringify(state.offer),
    JSON.stringify(state.choices),
    state.status,
    state.cleared,
    state.rounds,
    runId,
  );
}

/**
 * 一局结束：记首通、按通过关数投交付单、写结算数据。
 * 一关都没过时不投单（没奖励可发），次数照样消耗。
 */
function finish(
  db: Database.Database,
  row: DutyRow,
  save: SaveV10,
  state: DutyState,
  now: number,
): void {
  const lineup = lineupOf(row);
  const score = dutyScore(save, lineup, state);
  db.transaction(() => {
    const firstClear: number[] = [];
    for (let tier = 0; tier < state.cleared; tier++) {
      const inserted = db
        .prepare('INSERT OR IGNORE INTO duty_clears (user_id, tier, at) VALUES (?, ?, ?)')
        .run(row.userId, tier, now);
      if (inserted.changes > 0) {
        firstClear.push(tier);
      }
    }
    if (state.cleared > 0) {
      const reward = dutyReward(state.cleared, firstClear);
      const delivery: DutyDelivery = {
        id: `duty-${row.id}`,
        kind: 'duty',
        at: now,
        runId: row.id,
        cleared: state.cleared,
        firstClear,
        blocks: reward.blocks,
        points: reward.points,
      };
      insertDelivery(db, row.userId, now, delivery);
    }
    db.prepare(
      'UPDATE duty_runs SET hp_percent = ?, cleared = ?, rounds = ?, finished_at = ? WHERE id = ?',
    ).run(score.hpPercent, state.cleared, state.rounds, now, row.id);
  })();
}

/** 一局的展示数据：名单每只的当前体力和上限。 */
function runView(row: DutyRow, save: SaveV10 | null): DutyRunView {
  const state = stateOf(row);
  const members = lineupOf(row).map((uid) => {
    const item = save?.collection.find((ind) => ind.uid === uid);
    const maxHp = (save === null ? null : dutyMaxHpOf(save, uid)) ?? Math.max(1, state.hp[uid] ?? 1);
    return {
      uid,
      creatureId: item?.creatureId ?? '001',
      level: item?.level ?? 1,
      stage: item?.stage ?? ('alpha' as const),
      shiny: item?.shiny ?? false,
      hp: Math.max(0, state.hp[uid] ?? 0),
      maxHp,
      fallen: state.fallen.includes(uid),
    };
  });
  const offer: DutyCardView[] = state.offer.flatMap((id) => {
    const card = findDutyCard(id);
    return card === undefined ? [] : [{ id: card.id, name: card.name, text: card.text }];
  });
  return {
    id: row.id,
    status: state.status,
    alertIndex: state.alertIndex,
    cleared: state.cleared,
    rounds: state.rounds,
    pendingChoice: state.pendingChoice,
    offer,
    buff: state.buff,
    members,
  };
}

/** 我本周最好的一局。 */
function bestOf(db: Database.Database, userId: number, week: number): DutyBestView | null {
  return (
    db
      .prepare<[number, number], DutyBestView>(
        `SELECT cleared, hp_percent AS hpPercent, rounds, finished_at AS at
         FROM duty_runs
         WHERE user_id = ? AND week_key = ? AND finished_at IS NOT NULL
         ORDER BY cleared DESC, hp_percent DESC, rounds ASC, finished_at ASC LIMIT 1`,
      )
      .get(userId, week) ?? null
  );
}

/** 周榜：每人本周最好的一局，按关数、剩余体力、回合数排。 */
function boardOf(db: Database.Database, week: number): DutyRankEntry[] {
  const rows = db
    .prepare<[number, number], Omit<DutyRankEntry, 'rank'>>(
      `SELECT userId, name, cleared, hpPercent, rounds FROM (
         SELECT r.user_id AS userId, u.name AS name, r.cleared AS cleared,
                r.hp_percent AS hpPercent, r.rounds AS rounds,
                ROW_NUMBER() OVER (
                  PARTITION BY r.user_id
                  ORDER BY r.cleared DESC, r.hp_percent DESC, r.rounds ASC, r.finished_at ASC
                ) AS rn
         FROM duty_runs r JOIN users u ON u.id = r.user_id
         WHERE r.week_key = ? AND r.finished_at IS NOT NULL
       ) WHERE rn = 1
       ORDER BY cleared DESC, hpPercent DESC, rounds ASC, userId ASC
       LIMIT ?`,
    )
    .all(week, dutyConfig.boardSize);
  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

function dutyResponse(
  db: Database.Database,
  userId: number,
  save: SaveV10 | null,
  now: number,
): DutyResponse {
  const week = gameWeek(now);
  const run = openRun(db, userId, week);
  return {
    unlocked: save !== null && hasGoldBadge(save),
    attemptsLeft: attemptsLeft(db, userId, week),
    run: run === null ? null : runView(run, save),
    best: bestOf(db, userId, week),
    board: boardOf(db, week),
  };
}

/** 同步响应里的摘要（工作台区块用）：不读存档，便宜。 */
export function dutySummary(db: Database.Database, userId: number, now: number): DutySummary {
  const week = gameWeek(now);
  const run = openRun(db, userId, week);
  const best = bestOf(db, userId, week);
  return {
    attemptsLeft: attemptsLeft(db, userId, week),
    run: run === null ? null : { alertIndex: run.alertIndex, cleared: run.cleared },
    bestCleared: best === null ? null : best.cleared,
  };
}
