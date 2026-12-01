/**
 * 线上事故（全楼一起打的 Boss）：一次事故有一条全楼共用的血条，每人每天能用自己的出战队伍打几次。
 * 打法和异步 PvP 一样：服务器拿云端存档里的出战队伍，双方 AI 代打一场（src/core/incident.ts），存下回放。
 * 血条打空就解决了，给每个参与过的人投一张交付单（捕获块和复用点，前端照单应用）；到期没打空就算没修好，什么也不发。
 * 事故不用定时任务：有人来问（GET /api/incident、POST 出战、GET /api/sync）时，到点了就开下一次。
 * 服务器不改任何人的存档（S16）。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import {
  bossForIndex,
  fightIncident,
  findIncidentBoss,
  incidentMaxHp,
  rewardForRank,
  type IncidentDelivery,
  type IncidentStatus,
} from '../src/core/incident';
import { rollTraits, type Traits } from '../src/core/individual';
import { createRng, type Rng } from '../src/core/rng';
import { defaultLoadout } from '../src/core/stats';
import { incidentConfig } from '../src/data/incident-config';
import {
  isTraits,
  type IncidentAttackResponse,
  type IncidentRankEntry,
  type IncidentResponse,
  type IncidentSummary,
  type IncidentView,
} from '../src/shared/api';
import { requireUser } from './auth';
import { serverConfig } from './config';
import { HttpError, type Router } from './http';
import { entrantsOf } from './pvp';
import { loadUserSave } from './save-store';
import { dayStart } from './time';
import { insertDelivery } from './trades';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

export interface IncidentDeps {
  db: Database.Database;
  clock: Clock;
  rng: Rng;
}

/** 数据库里的一次事故。 */
interface IncidentRow {
  id: number;
  bossId: string;
  traits: string;
  maxHp: number;
  startedAt: number;
  endsAt: number;
  resolvedAt: number | null;
}

const INCIDENT_SELECT = `
  SELECT id, boss_id AS bossId, traits, max_hp AS maxHp, started_at AS startedAt,
         ends_at AS endsAt, resolved_at AS resolvedAt
  FROM incidents`;

export function registerIncidentRoutes(router: Router, deps: IncidentDeps): void {
  const { db, clock, rng } = deps;

  router.add('GET', '/api/incident', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const body: IncidentResponse = incidentResponse(db, me.id, now, rng);
    return { status: 200, body };
  });

  router.add('POST', '/api/incident/attack', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const current = ensureIncident(db, now, rng);
    if (current === null) {
      throw new HttpError(409, 'no_incident', '现在没有线上事故');
    }
    if (attacksLeft(db, me.id, now) <= 0) {
      throw new HttpError(429, 'daily_limit', '今天的出战次数用完了');
    }
    const mine = loadUserSave(db, me.id, now);
    if (mine === null || mine.save.team.length === 0) {
      throw new HttpError(400, 'no_team', '先在队伍页安排出战队伍');
    }

    // 种子从服务器的随机数源取（同一个种子打出来一样）
    const seed = rng.int(0, 2 ** 31 - 1);
    const boss = findIncidentBoss(current.bossId);
    const fight = fightIncident(
      entrantsOf(mine.save, mine.save.team),
      boss,
      traitsOf(current.traits),
      now,
      createRng(seed),
    );

    const outcome = db.transaction(() => {
      // 在事务里重新数一遍：最后一击只算到血条打空为止
      const before = totalDamage(db, current.id);
      const counted = Math.min(fight.damage, Math.max(0, current.maxHp - before));
      db.prepare(
        `INSERT INTO incident_attacks (incident_id, user_id, created_at, damage, record)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(current.id, me.id, now, counted, JSON.stringify(fight.record));
      const finished = before < current.maxHp && before + counted >= current.maxHp;
      if (finished) {
        db.prepare('UPDATE incidents SET resolved_at = ? WHERE id = ?').run(now, current.id);
        rewardParticipants(db, current, now);
      }
      return { counted, finished };
    })();

    const body: IncidentAttackResponse = {
      ...incidentResponse(db, me.id, now, rng),
      attack: { record: fight.record, damage: outcome.counted, finished: outcome.finished },
    };
    return { status: 201, body };
  });
}

/** GET /api/sync 带的进行中事故摘要；没有进行中的返回 null（到点了会先开下一次）。 */
export function incidentSummary(
  db: Database.Database,
  now: number,
  rng: Rng,
): IncidentSummary | null {
  const current = ensureIncident(db, now, rng);
  if (current === null) {
    return null;
  }
  return {
    id: current.id,
    bossId: current.bossId,
    maxHp: current.maxHp,
    damage: Math.min(current.maxHp, totalDamage(db, current.id)),
  };
}

/** GET /api/incident 的内容（出战以后也用它带回最新的样子）。 */
function incidentResponse(
  db: Database.Database,
  userId: number,
  now: number,
  rng: Rng,
): IncidentResponse {
  const current = ensureIncident(db, now, rng);
  const shown = current ?? latestIncident(db);
  return {
    incident: shown === null ? null : viewOf(db, shown, userId, now),
    attacksLeft: attacksLeft(db, userId, now),
    nextInMs: current === null ? nextInMs(db, now) : null,
  };
}

/**
 * 进行中的事故；没有进行中的、并且到了下一次开始的时候，就开一次新的（用名单里轮到的 Boss）。都不是返回 null。
 * 从来没有过事故时立刻开第一次。
 */
export function ensureIncident(db: Database.Database, now: number, rng: Rng): IncidentRow | null {
  const latest = latestIncident(db);
  if (latest !== null && statusOf(latest, now) === 'open') {
    return latest;
  }
  const startAt = latest === null ? now : nextStartAfter(endedAt(latest));
  if (now < startAt) {
    return null;
  }
  const count = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM incidents').get()?.n ?? 0;
  const boss = bossForIndex(count);
  const traits = rollTraits(rng);
  const maxHp = incidentMaxHp(boss, traits, activePlayers(db, now));
  // TODO(规则待定): 到点以后没人上线时不会自己开，第一个人来问的那一刻才开，结束时间从那一刻算（不补算前面空着的时间）。
  const inserted = db
    .prepare(
      `INSERT INTO incidents (boss_id, traits, max_hp, started_at, ends_at, resolved_at)
       VALUES (?, ?, ?, ?, ?, NULL)`,
    )
    .run(boss.id, JSON.stringify(traits), maxHp, now, now + incidentConfig.durationMs);
  return {
    id: Number(inserted.lastInsertRowid),
    bossId: boss.id,
    traits: JSON.stringify(traits),
    maxHp,
    startedAt: now,
    endsAt: now + incidentConfig.durationMs,
    resolvedAt: null,
  };
}

function latestIncident(db: Database.Database): IncidentRow | null {
  return db.prepare<[], IncidentRow>(`${INCIDENT_SELECT} ORDER BY id DESC LIMIT 1`).get() ?? null;
}

/** 事故的状态：打空过就是解决了；没打空、过了结束时间就是没修好；否则进行中。 */
function statusOf(row: IncidentRow, now: number): IncidentStatus {
  if (row.resolvedAt !== null) return 'resolved';
  return now >= row.endsAt ? 'expired' : 'open';
}

/** 事故结束的时刻：解决的按打空的时刻，没修好的按结束时间。 */
function endedAt(row: IncidentRow): number {
  return row.resolvedAt ?? row.endsAt;
}

/** 上一次在 ended 结束：隔够 gapMs 之后，第一个服务器时区 startHour 点。 */
export function nextStartAfter(ended: number): number {
  const earliest = ended + incidentConfig.gapMs;
  const candidate =
    dayStart(earliest, serverConfig.utcOffsetMinutes) + incidentConfig.startHour * HOUR_MS;
  return candidate >= earliest ? candidate : candidate + DAY_MS;
}

/** 没有进行中的事故时，距下一次开始还有多少毫秒（从来没有过时为 0）。 */
function nextInMs(db: Database.Database, now: number): number {
  const latest = latestIncident(db);
  return latest === null ? 0 : Math.max(0, nextStartAfter(endedAt(latest)) - now);
}

/** 最近 activeDays 天上过线的人数（算血条长度用）。 */
function activePlayers(db: Database.Database, now: number): number {
  const since = now - incidentConfig.activeDays * DAY_MS;
  return (
    db.prepare<[number], { n: number }>('SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?').get(since)
      ?.n ?? 0
  );
}

function totalDamage(db: Database.Database, incidentId: number): number {
  return (
    db
      .prepare<[number], { n: number }>(
        'SELECT COALESCE(SUM(damage), 0) AS n FROM incident_attacks WHERE incident_id = ?',
      )
      .get(incidentId)?.n ?? 0
  );
}

/** 今天（服务器时区）还能出战几次，不小于 0。 */
function attacksLeft(db: Database.Database, userId: number, now: number): number {
  const since = dayStart(now, serverConfig.utcOffsetMinutes);
  const used =
    db
      .prepare<[number, number], { n: number }>(
        'SELECT COUNT(*) AS n FROM incident_attacks WHERE user_id = ? AND created_at >= ?',
      )
      .get(userId, since)?.n ?? 0;
  return Math.max(0, incidentConfig.dailyAttacks - used);
}

/** 全部参与过的人，按贡献排好名次：打掉的多的在前，一样多时先出战的在前。 */
function rankingOf(db: Database.Database, incidentId: number): IncidentRankEntry[] {
  const rows = db
    .prepare<[number], { userId: number; name: string; damage: number; attacks: number }>(
      `SELECT incident_attacks.user_id AS userId, users.name AS name,
              SUM(incident_attacks.damage) AS damage, COUNT(*) AS attacks,
              MIN(incident_attacks.id) AS firstId
       FROM incident_attacks
       JOIN users ON users.id = incident_attacks.user_id
       WHERE incident_attacks.incident_id = ?
       GROUP BY incident_attacks.user_id
       ORDER BY damage DESC, firstId ASC`,
    )
    .all(incidentId);
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: row.name,
    damage: row.damage,
    attacks: row.attacks,
  }));
}

function viewOf(db: Database.Database, row: IncidentRow, userId: number, now: number): IncidentView {
  const ranking = rankingOf(db, row.id);
  const status = statusOf(row, now);
  const mine = ranking.find((entry) => entry.userId === userId);
  const boss = findIncidentBoss(row.bossId);
  return {
    id: row.id,
    bossId: row.bossId,
    status,
    maxHp: row.maxHp,
    damage: Math.min(row.maxHp, totalDamage(db, row.id)),
    startedAt: row.startedAt,
    endsAt: row.endsAt,
    endsInMs: status === 'open' ? Math.max(0, row.endsAt - now) : 0,
    skills: defaultLoadout(boss.creatureId, boss.level, traitsOf(row.traits)),
    board: ranking.slice(0, incidentConfig.boardSize),
    mine:
      mine === undefined
        ? { damage: 0, attacks: 0, rank: null }
        : { damage: mine.damage, attacks: mine.attacks, rank: mine.rank },
  };
}

/** 事故解决：给每个参与过的人投一张交付单（参与奖，加上前几名的名次奖）。在出战的事务里调用。 */
function rewardParticipants(db: Database.Database, row: IncidentRow, now: number): void {
  for (const entry of rankingOf(db, row.id)) {
    const reward = rewardForRank(entry.rank);
    const delivery: IncidentDelivery = {
      id: `incident-${row.id}-${entry.userId}`,
      kind: 'incident',
      at: now,
      incidentId: row.id,
      bossId: row.bossId,
      rank: entry.rank,
      blocks: reward.blocks,
      points: reward.points,
    };
    insertDelivery(db, entry.userId, now, delivery);
  }
}

/** 库里存的 Boss 个体差异 JSON。结构不对说明库坏了，抛错返回 500。 */
function traitsOf(text: string): Traits {
  const value: unknown = JSON.parse(text);
  if (!isTraits(value)) {
    throw new Error('线上事故的 Boss 个体差异结构不对');
  }
  return value;
}
