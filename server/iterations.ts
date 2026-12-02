/**
 * 迭代周期（v0.4）：全楼每周一个目标，周一 10:00 开、周五 18:00 结算发版。
 * 贡献从服务器已经有的三张表里回填：抓到（catches）、PvP 胜场（battles）、事故出战（incident_attacks），
 * 到了结算时刻由第一个来访问的人触发一次（和线上事故一样，不用定时任务）。
 * 服务器不改任何人的存档（S16）：奖励投成交付单，由前端照单应用。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import { iterationLabel, iterationWindow, type IterationDelivery } from '../src/core/iteration';
import { iterationConfig, type IterationReward } from '../src/data/iteration-config';
import type { BlockBundle } from '../src/data/supply-config';
import type {
  IterationMine,
  IterationRankEntry,
  IterationResponse,
  IterationStatus,
  IterationSummary,
  IterationView,
} from '../src/shared/api';
import { requireUser } from './auth';
import { serverConfig } from './config';
import { HttpError, type Router } from './http';
import { insertDelivery } from './trades';

const DAY_MS = 24 * 60 * 60_000;

export interface IterationDeps {
  db: Database.Database;
  clock: Clock;
}

/** 数据库里的一个周期。 */
interface IterationRow {
  id: number;
  weekStart: number;
  endsAt: number;
  target: number;
  settledAt: number | null;
  achieved: number | null;
}

const ITERATION_SELECT = `
  SELECT id, week_start AS weekStart, ends_at AS endsAt, target,
         settled_at AS settledAt, achieved
  FROM iterations`;

/** 一个人的名次和提交数。 */
interface RankRow {
  userId: number;
  name: string;
  commits: number;
}

export function registerIterationRoutes(router: Router, deps: IterationDeps): void {
  const { db, clock } = deps;

  router.add('GET', '/api/iteration', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const row = ensureIteration(db, now);
    if (row === null) {
      throw new HttpError(500, 'no_iteration', '没有找到迭代周期');
    }
    return { status: 200, body: viewOf(db, row, me.id, now) };
  });
}

/**
 * 本周（或最近一周）的摘要，给 GET /api/sync 用：工作台横条不打开迭代页也能显示进度。
 * 和页面走同一个 ensure：到点了会结算，奖励单跟着下一轮同步进收件箱。
 */
export function iterationSummary(db: Database.Database, now: number): IterationSummary | null {
  const row = ensureIteration(db, now);
  return row === null ? null : summaryOf(db, row, now);
}

/**
 * 取本周的周期；没有就按窗口建一个。到结算时刻还没结算的，在这里结算。
 * 周期起点在周一 10:00 之前时，iterationWindow 给的是上一周（已经结束）。
 */
function ensureIteration(db: Database.Database, now: number): IterationRow | null {
  const window = iterationWindow(now, serverConfig.utcOffsetMinutes);
  let row = findRow(db, window.startsAt);
  if (row === null) {
    const target = targetFor(db, now);
    db.prepare(
      `INSERT INTO iterations (week_start, ends_at, target, settled_at, achieved)
       VALUES (?, ?, ?, NULL, NULL)`,
    ).run(window.startsAt, window.endsAt, target);
    row = findRow(db, window.startsAt);
  }
  if (row === null) {
    return null;
  }
  // TODO(规则待定): 上线前已经发生的记录也补进来；离线很久才上传的旧捕获赶不上结算（PRD 第 6 节）。
  if (hasNewCommits(db, row)) {
    ingestCommits(db, row);
  }
  if (row.settledAt === null && now >= row.endsAt) {
    settle(db, row, now);
    row = findRow(db, window.startsAt);
  }
  return row;
}

function findRow(db: Database.Database, weekStart: number): IterationRow | null {
  return (
    db
      .prepare<[number], IterationRow>(`${ITERATION_SELECT} WHERE week_start = ?`)
      .get(weekStart) ?? null
  );
}

/** 最近 7 天上过线的人数（和线上事故一致）。 */
function activePlayers(db: Database.Database, now: number): number {
  const since = now - iterationConfig.activeDays * DAY_MS;
  return (
    db
      .prepare<[number], { n: number }>('SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?')
      .get(since)?.n ?? 0
  );
}

/** 目标：活跃人数 × 每人每天提交 × 工作日 × 折扣，不少于下限。 */
function targetFor(db: Database.Database, now: number): number {
  const players = Math.max(1, activePlayers(db, now));
  const raw = players * iterationConfig.perPlayerPerDay * iterationConfig.days * iterationConfig.factor;
  return Math.max(iterationConfig.minTarget, Math.round(raw));
}

/**
 * 周期内的来源记录数和已经入账的条数对不上，才去回填。
 * 同步每 15 秒问一次，这一步把常态下的写入挡掉，免得白抢数据库的写锁。
 */
function hasNewCommits(db: Database.Database, row: IterationRow): boolean {
  const since = row.weekStart;
  const until = row.endsAt;
  const sources =
    db
      .prepare<[number, number, number, number, number, number, number, number], { n: number }>(
        `SELECT
           (SELECT COUNT(*) FROM catches WHERE at >= ? AND at < ?) +
           (SELECT COUNT(*) FROM battles WHERE result = 'attacker' AND created_at >= ? AND created_at < ?) +
           (SELECT COUNT(*) FROM incident_attacks WHERE created_at >= ? AND created_at < ?) +
           (SELECT COUNT(*) FROM duty_runs WHERE finished_at IS NOT NULL AND cleared > 0
              AND finished_at >= ? AND finished_at < ?) AS n`,
      )
      .get(since, until, since, until, since, until, since, until)?.n ?? 0;
  const have =
    db
      .prepare<[number], { n: number }>(
        'SELECT COUNT(*) AS n FROM iteration_commits WHERE iteration_id = ?',
      )
      .get(row.id)?.n ?? 0;
  return sources !== have;
}

/**
 * 把周期内已经发生的贡献补进流水。INSERT OR IGNORE 靠 UNIQUE(user_id, source, ref) 去重，
 * 每次读都可以安全地再跑一遍。
 */
function ingestCommits(db: Database.Database, row: IterationRow): void {
  const { catch: catchAmount, pvpWin, incident, duty } = iterationConfig.sources;
  const since = row.weekStart;
  const until = row.endsAt;
  db.prepare(
    `INSERT OR IGNORE INTO iteration_commits (iteration_id, user_id, source, amount, ref, created_at)
     SELECT ?, user_id, 'catch', ?, id, at FROM catches WHERE at >= ? AND at < ?`,
  ).run(row.id, catchAmount, since, until);
  db.prepare(
    `INSERT OR IGNORE INTO iteration_commits (iteration_id, user_id, source, amount, ref, created_at)
     SELECT ?, attacker_id, 'pvpWin', ?, id, created_at
     FROM battles WHERE result = 'attacker' AND created_at >= ? AND created_at < ?`,
  ).run(row.id, pvpWin, since, until);
  db.prepare(
    `INSERT OR IGNORE INTO iteration_commits (iteration_id, user_id, source, amount, ref, created_at)
     SELECT ?, user_id, 'incident', ?, id, created_at
     FROM incident_attacks WHERE created_at >= ? AND created_at < ?`,
  ).run(row.id, incident, since, until);
  // 值班（v0.5）：一局一条，amount 是「通过关数 × 权重」，还原次数时再除回去
  db.prepare(
    `INSERT OR IGNORE INTO iteration_commits (iteration_id, user_id, source, amount, ref, created_at)
     SELECT ?, user_id, 'duty', cleared * ?, id, finished_at
     FROM duty_runs
     WHERE finished_at IS NOT NULL AND cleared > 0 AND finished_at >= ? AND finished_at < ?`,
  ).run(row.id, duty, since, until);
}

/** 全楼的排名：提交多的在前，一样多时先达到的在前（最早一条贡献的时间）。 */
function rankingOf(db: Database.Database, iterationId: number): RankRow[] {
  return db
    .prepare<[number], RankRow>(
      `SELECT iteration_commits.user_id AS userId, users.name AS name,
              SUM(iteration_commits.amount) AS commits, MIN(iteration_commits.created_at) AS firstAt
       FROM iteration_commits
       JOIN users ON users.id = iteration_commits.user_id
       WHERE iteration_commits.iteration_id = ?
       GROUP BY iteration_commits.user_id
       ORDER BY commits DESC, firstAt ASC`,
    )
    .all(iterationId);
}

function totalCommits(db: Database.Database, iterationId: number): number {
  return (
    db
      .prepare<[number], { n: number }>(
        'SELECT COALESCE(SUM(amount), 0) AS n FROM iteration_commits WHERE iteration_id = ?',
      )
      .get(iterationId)?.n ?? 0
  );
}

function summaryOf(db: Database.Database, row: IterationRow, now: number): IterationSummary {
  const status: IterationStatus = row.settledAt === null ? 'open' : 'settled';
  const ranking = rankingOf(db, row.id);
  return {
    id: row.id,
    label: iterationLabel(row.weekStart, serverConfig.utcOffsetMinutes),
    startsAt: row.weekStart,
    endsAt: row.endsAt,
    target: row.target,
    commits: totalCommits(db, row.id),
    participants: ranking.length,
    status,
    achieved: row.achieved === null ? null : row.achieved === 1,
    endsInMs: status === 'open' ? Math.max(0, row.endsAt - now) : 0,
    nextInMs:
      status === 'settled'
        ? Math.max(0, row.weekStart + 7 * DAY_MS - now)
        : 0,
  };
}

function viewOf(db: Database.Database, row: IterationRow, userId: number, now: number): IterationResponse {
  const ranking = rankingOf(db, row.id);
  const summary = summaryOf(db, row, now);
  const index = ranking.findIndex((entry) => entry.userId === userId);
  const board: IterationRankEntry[] = ranking.slice(0, iterationConfig.boardSize).map((entry, i) => ({
    rank: i + 1,
    userId: entry.userId,
    name: entry.name,
    commits: entry.commits,
  }));
  const mine: IterationMine = {
    commits: index === -1 ? 0 : ranking[index].commits,
    rank: index === -1 ? null : index + 1,
    ...rawCounts(db, row.id, userId),
  };
  const view: IterationView = {
    ...summary,
    board,
    mine,
    rewarded: hasDelivery(db, row.id, userId),
    reward:
      row.achieved === null || index === -1 ? null : rewardFor(row.achieved === 1, index + 1),
  };
  return { iteration: view };
}

/** 我这个周期三个来源各发生了几次（提交数是加权后的，这里按权重还原成次数）。 */
function rawCounts(
  db: Database.Database,
  iterationId: number,
  userId: number,
): { catch: number; pvpWin: number; incident: number; duty: number } {
  const rows = db
    .prepare<[number, number], { source: string; amount: number }>(
      `SELECT source, SUM(amount) AS amount FROM iteration_commits
       WHERE iteration_id = ? AND user_id = ? GROUP BY source`,
    )
    .all(iterationId, userId);
  const totals = { catch: 0, pvpWin: 0, incident: 0, duty: 0 };
  for (const row of rows) {
    if (
      row.source === 'catch' ||
      row.source === 'pvpWin' ||
      row.source === 'incident' ||
      row.source === 'duty'
    ) {
      totals[row.source] = row.amount;
    }
  }
  const { catch: catchWeight, pvpWin, incident, duty } = iterationConfig.sources;
  return {
    catch: totals.catch / catchWeight,
    pvpWin: totals.pvpWin / pvpWin,
    incident: totals.incident / incident,
    duty: totals.duty / duty,
  };
}

/** 结算：按名次算奖励，给每个参与过的人投一张交付单，再把周期标成已结算。 */
function settle(db: Database.Database, row: IterationRow, now: number): void {
  db.transaction(() => {
    const ranking = rankingOf(db, row.id);
    const total = totalCommits(db, row.id);
    const achieved = total >= row.target;
    for (const [index, entry] of ranking.entries()) {
      const reward = rewardFor(achieved, index + 1);
      const delivery: IterationDelivery = {
        id: `iteration-${row.id}-${entry.userId}`,
        kind: 'iteration',
        at: now,
        iterationId: row.id,
        label: iterationLabel(row.weekStart, serverConfig.utcOffsetMinutes),
        achieved,
        rank: index + 1,
        commits: entry.commits,
        blocks: reward.blocks,
        points: reward.points,
      };
      insertDelivery(db, entry.userId, now, delivery);
    }
    db.prepare('UPDATE iterations SET settled_at = ?, achieved = ? WHERE id = ?').run(
      now,
      achieved ? 1 : 0,
      row.id,
    );
  })();
}

/**
 * 参与奖；达成时前三名再加一档。名次是并列的吗？不是：一样多按先达到的排，所以名次唯一。
 * TODO(规则待定): 前三的额外奖、未达成减半，都是 PRD 里的默认值，待试玩校准。
 */
function rewardFor(achieved: boolean, rank: number): IterationReward {
  if (!achieved) {
    return iterationConfig.rewards.missed.participant;
  }
  const base = iterationConfig.rewards.achieved.participant;
  const bonus = iterationConfig.rewards.achieved.top[rank - 1];
  return {
    blocks: mergeBundles(base.blocks, bonus?.blocks ?? {}),
    points: base.points + (bonus?.points ?? 0),
  };
}

/** 两份捕获块相加（同一级取和）。 */
function mergeBundles(a: BlockBundle, b: BlockBundle): BlockBundle {
  const merged: BlockBundle = { ...a };
  for (const [id, amount] of Object.entries(b)) {
    if (amount === undefined) {
      continue;
    }
    const key = id as keyof BlockBundle;
    merged[key] = (merged[key] ?? 0) + amount;
  }
  return merged;
}

/** 这次结算有没有给我投过奖励单。 */
function hasDelivery(db: Database.Database, iterationId: number, userId: number): boolean {
  const id = `iteration-${iterationId}-${userId}`;
  return db.prepare<[string], { id: string }>('SELECT id FROM deliveries WHERE id = ?').get(id) !== undefined;
}
