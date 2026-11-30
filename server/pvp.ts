/**
 * 异步 PvP（C3，S17–S22）：挑战（服务器用双方 AI 立刻打完一场，见 src/core/pvp.ts）、战报列表、战报详情、标为已看。
 * 服务器不改任何人的存档（S16、S19）。挑战次数按服务器时区的「今天」算（S20）。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import { createRng, type Rng } from '../src/core/rng';
import { simulatePvp, type PvpEntrant, type PvpRecord, type PvpResult } from '../src/core/pvp';
import type { SaveV10 } from '../src/core/save';
import { membersOf } from '../src/core/team';
import {
  isPvpRecord,
  isPvpResult,
  type BattleDetail,
  type BattleResponse,
  type BattlesResponse,
  type BattleSummary,
} from '../src/shared/api';
import { requireUser } from './auth';
import { serverConfig } from './config';
import { HttpError, type Router } from './http';
import { loadUserSave } from './save-store';
import { dayStart } from './time';

export interface PvpDeps {
  db: Database.Database;
  clock: Clock;
  rng: Rng;
}

/** 某人今天发起过的挑战：总数，以及每个对手各几次。 */
export interface ChallengeUsage {
  total: number;
  byOpponent: ReadonlyMap<number, number>;
}

/** 数据库里的一场战报，连同两边的用户名。 */
interface BattleRow {
  id: number;
  createdAt: number;
  result: string;
  record: string;
  defenderSeen: number;
  attackerId: number;
  attackerName: string;
  defenderId: number;
  defenderName: string;
}

const BATTLE_SELECT = `
  SELECT battles.id AS id, battles.created_at AS createdAt, battles.result AS result,
         battles.record AS record, battles.defender_seen AS defenderSeen,
         battles.attacker_id AS attackerId, attackers.name AS attackerName,
         battles.defender_id AS defenderId, defenders.name AS defenderName
  FROM battles
  JOIN users AS attackers ON attackers.id = battles.attacker_id
  JOIN users AS defenders ON defenders.id = battles.defender_id`;

/** 今天（自 since 起，服务器时区）某人发起过几次挑战，以及每个对手几次。 */
export function challengeUsage(
  db: Database.Database,
  attackerId: number,
  since: number,
): ChallengeUsage {
  const rows = db
    .prepare<[number, number], { opponentId: number; n: number }>(
      `SELECT defender_id AS opponentId, COUNT(*) AS n FROM battles
       WHERE attacker_id = ? AND created_at >= ? GROUP BY defender_id`,
    )
    .all(attackerId, since);
  let total = 0;
  for (const row of rows) {
    total += row.n;
  }
  return { total, byOpponent: new Map(rows.map((row) => [row.opponentId, row.n] as const)) };
}

/** 今天还能挑战某个对手几次：同时受每日总数和每人限制，取较小的，不小于 0（S20）。 */
export function challengesLeftVs(total: number, toOpponent: number): number {
  const { dailyChallenges, dailyPerOpponent } = serverConfig.pvp;
  return Math.max(0, Math.min(dailyChallenges - total, dailyPerOpponent - toOpponent));
}

/** 我是防守方且还没看过的战报数（GET /api/sync 的 unreadBattles）。 */
export function unreadBattleCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      'SELECT COUNT(*) AS n FROM battles WHERE defender_id = ? AND defender_seen = 0',
    )
    .get(userId);
  return row?.n ?? 0;
}

/** 一方的队员（按 uids 的顺序）和闪光。收藏里找不到的跳过。 */
export function entrantsOf(save: SaveV10, uids: readonly string[]): PvpEntrant[] {
  return membersOf(save, uids).map((member) => ({
    member,
    shiny: save.collection.find((item) => item.uid === member.uid)?.shiny ?? false,
  }));
}

export function registerPvpRoutes(router: Router, deps: PvpDeps): void {
  const { db, clock, rng } = deps;

  router.add('POST', '/api/challenges', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const defenderId = readDefenderId(req.body);
    if (defenderId === me.id) {
      throw new HttpError(400, 'self_challenge', '不能挑战自己');
    }
    const defender = findPlayer(db, defenderId);
    if (defender === undefined) {
      throw new HttpError(404, 'not_found', '找不到这个同事');
    }

    const { dailyChallenges, dailyPerOpponent } = serverConfig.pvp;
    const usage = challengeUsage(db, me.id, dayStart(now, serverConfig.utcOffsetMinutes));
    if (usage.total >= dailyChallenges) {
      throw new HttpError(429, 'daily_limit', '今天的挑战次数用完了');
    }
    if ((usage.byOpponent.get(defenderId) ?? 0) >= dailyPerOpponent) {
      throw new HttpError(429, 'opponent_limit', `今天已经挑战过他 ${dailyPerOpponent} 次了`);
    }

    const mine = loadUserSave(db, me.id, now);
    if (mine === null || mine.save.team.length === 0) {
      throw new HttpError(400, 'no_team', '先在队伍页安排出战队伍');
    }
    const theirs = loadUserSave(db, defenderId, now);
    if (theirs === null || theirs.save.defense.length === 0) {
      throw new HttpError(400, 'no_defense', '他还没设防守队');
    }

    // 种子从服务器的随机数源取，这一场的过程用它重放（同一个种子结果一样）
    const seed = rng.int(0, 2 ** 31 - 1);
    const record = simulatePvp(
      entrantsOf(mine.save, mine.save.team),
      entrantsOf(theirs.save, theirs.save.defense),
      now,
      createRng(seed),
    );
    const inserted = db
      .prepare(
        `INSERT INTO battles (attacker_id, defender_id, created_at, result, record, defender_seen)
         VALUES (?, ?, ?, ?, ?, 0)`,
      )
      .run(me.id, defenderId, now, record.result, JSON.stringify(record));
    const body: BattleResponse = {
      battle: {
        id: Number(inserted.lastInsertRowid),
        at: now,
        attacker: { id: me.id, name: me.name },
        defender,
        result: record.result,
        unread: false,
        record,
      },
    };
    return { status: 201, body };
  });

  router.add('GET', '/api/battles', (req) => {
    const me = requireUser(req, db, clock.now());
    const rows = db
      .prepare<[number, number, number], BattleRow>(
        `${BATTLE_SELECT}
         WHERE battles.attacker_id = ? OR battles.defender_id = ?
         ORDER BY battles.created_at DESC, battles.id DESC
         LIMIT ?`,
      )
      .all(me.id, me.id, serverConfig.pvp.listLimit);
    const body: BattlesResponse = { battles: rows.map((row) => summaryOf(row, me.id)) };
    return { status: 200, body };
  });

  router.add('GET', '/api/battles/:id', (req, params) => {
    const me = requireUser(req, db, clock.now());
    const row = visibleBattle(db, me.id, params.id);
    const body: BattleResponse = { battle: detailOf(row, me.id) };
    return { status: 200, body };
  });

  router.add('POST', '/api/battles/:id/seen', (req, params) => {
    const me = requireUser(req, db, clock.now());
    const row = visibleBattle(db, me.id, params.id);
    // 只有防守方看了才算已读；挑战方调用没有效果
    // TODO(规则待定): 非双方的人调用（已经 404）以及挑战方调用，文档没写要不要报错；这里挑战方返回 ok 不改任何东西。
    if (row.defenderId === me.id) {
      db.prepare('UPDATE battles SET defender_seen = 1 WHERE id = ?').run(row.id);
    }
    return { status: 200, body: { ok: true } };
  });
}

/** 只有双方能看到这场战报，其他人（包括不存在的）一律 404。 */
function visibleBattle(db: Database.Database, userId: number, rawId: string): BattleRow {
  const id = /^\d+$/.test(rawId) ? Number(rawId) : NaN;
  const row = Number.isInteger(id) ? getBattleRow(db, id) : undefined;
  if (row === undefined || (row.attackerId !== userId && row.defenderId !== userId)) {
    throw new HttpError(404, 'not_found', '找不到这场战报');
  }
  return row;
}

function getBattleRow(db: Database.Database, id: number): BattleRow | undefined {
  return db.prepare<[number], BattleRow>(`${BATTLE_SELECT} WHERE battles.id = ?`).get(id);
}

function findPlayer(db: Database.Database, id: number): { id: number; name: string } | undefined {
  return db
    .prepare<[number], { id: number; name: string }>('SELECT id, name FROM users WHERE id = ?')
    .get(id);
}

function summaryOf(row: BattleRow, meId: number): BattleSummary {
  return {
    id: row.id,
    at: row.createdAt,
    attacker: { id: row.attackerId, name: row.attackerName },
    defender: { id: row.defenderId, name: row.defenderName },
    result: resultOf(row.result),
    unread: row.defenderId === meId && row.defenderSeen === 0,
  };
}

function detailOf(row: BattleRow, meId: number): BattleDetail {
  return { ...summaryOf(row, meId), record: recordOf(row.record) };
}

function resultOf(value: string): PvpResult {
  if (!isPvpResult(value)) {
    throw new Error(`战报的结果不对：${value}`);
  }
  return value;
}

/** 库里存的 PvpRecord JSON。结构不对说明库坏了，抛错返回 500。 */
function recordOf(text: string): PvpRecord {
  const value: unknown = JSON.parse(text);
  if (!isPvpRecord(value)) {
    throw new Error('战报记录的结构不对');
  }
  return value;
}

function readDefenderId(body: unknown): number {
  if (
    typeof body === 'object' &&
    body !== null &&
    'defenderId' in body &&
    typeof body.defenderId === 'number' &&
    Number.isInteger(body.defenderId)
  ) {
    return body.defenderId;
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}
