/**
 * 社交（C5，S28–S31）：本周排行（GET /api/leaderboard）、稀有广播（GET /api/broadcasts）、首抓（GET /api/first-catches）。
 * 只读：抓到记录来自 catches.ts，PvP 胜场来自 battles 表。服务器不改任何人的存档（S16）。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type {
  BroadcastItem,
  BroadcastsResponse,
  FirstCatchEntry,
  FirstCatchesResponse,
  LeaderboardEntry,
  LeaderboardResponse,
} from '../src/shared/api';
import { requireUser } from './auth';
import { serverConfig } from './config';
import { HttpError, type Router } from './http';
import { weekStart } from './time';

export interface SocialDeps {
  db: Database.Database;
  clock: Clock;
}

/** 排行的原始行：每人一行（没有记录的是 0），已按数量从多到少、用户名、编号排好。 */
interface BoardRow {
  userId: number;
  name: string;
  total: number;
}

interface BroadcastRow {
  id: number;
  userId: number;
  userName: string;
  creatureId: string;
  shiny: number;
  location: string;
  at: number;
}

export function registerSocialRoutes(router: Router, deps: SocialDeps): void {
  const { db, clock } = deps;

  router.add('GET', '/api/leaderboard', (req) => {
    const now = clock.now();
    requireUser(req, db, now);
    const since = weekStart(now, serverConfig.utcOffsetMinutes);
    const body: LeaderboardResponse = {
      weekStart: since,
      catches: rankOf(catchBoard(db, since)),
      pvpWins: rankOf(pvpBoard(db, since)),
    };
    return { status: 200, body };
  });

  router.add('GET', '/api/broadcasts', (req) => {
    requireUser(req, db, clock.now());
    const after = readAfter(req.query.get('after'));
    const body: BroadcastsResponse = { broadcasts: broadcastsAfter(db, after) };
    return { status: 200, body };
  });

  router.add('GET', '/api/first-catches', (req) => {
    requireUser(req, db, clock.now());
    const body: FirstCatchesResponse = { entries: firstCatches(db) };
    return { status: 200, body };
  });
}

/** 本周每人捕获数（S29）：捕捉时间在本周一 00:00 之后的「抓到」记录。 */
function catchBoard(db: Database.Database, since: number): BoardRow[] {
  return db
    .prepare<[number], BoardRow>(
      `SELECT users.id AS userId, users.name AS name, COUNT(catches.id) AS total
       FROM users
       LEFT JOIN catches ON catches.user_id = users.id AND catches.at >= ?
       GROUP BY users.id
       ORDER BY total DESC, users.name_key ASC, users.id ASC`,
    )
    .all(since);
}

/**
 * 本周每人 PvP 胜场（S19、S29）：挑战方赢（result = attacker）算挑战方，防守方赢算防守方，平局不算。
 * 按战报的对战时间算（created_at 在本周一 00:00 之后）。
 */
function pvpBoard(db: Database.Database, since: number): BoardRow[] {
  return db
    .prepare<[number], BoardRow>(
      `SELECT users.id AS userId, users.name AS name, COUNT(battles.id) AS total
       FROM users
       LEFT JOIN battles ON battles.created_at >= ? AND (
         (battles.attacker_id = users.id AND battles.result = 'attacker') OR
         (battles.defender_id = users.id AND battles.result = 'defender')
       )
       GROUP BY users.id
       ORDER BY total DESC, users.name_key ASC, users.id ASC`,
    )
    .all(since);
}

/**
 * 名次（S29）：数量从多到少；数量相同的并列同名次（1、1、3 这种）。行已经按数量降序排好。
 * TODO(规则待定): 并列时的用户名顺序按 name_key（不区分大小写的规范化名字），和同事列表一致；文档只写了「按用户名排」。
 */
function rankOf(rows: readonly BoardRow[]): LeaderboardEntry[] {
  let rank = 0;
  let previous: number | null = null;
  return rows.map((row, index) => {
    if (row.total !== previous) {
      rank = index + 1;
      previous = row.total;
    }
    return { userId: row.userId, name: row.name, count: row.total, rank };
  });
}

/**
 * 广播列表（S30）：broadcast 为 1 的最近几条，新的在前；after 有值时只要编号比它大的。
 * TODO(规则待定): 文档没写 after 不是数字时怎么办，这里按请求格式不对（400）处理。
 */
function broadcastsAfter(db: Database.Database, after: number | undefined): BroadcastItem[] {
  const rows = db
    .prepare<[number, number], BroadcastRow>(
      `SELECT catches.id AS id, catches.user_id AS userId, users.name AS userName,
              catches.creature_id AS creatureId, catches.shiny AS shiny,
              catches.location AS location, catches.at AS at
       FROM catches
       JOIN users ON users.id = catches.user_id
       WHERE catches.broadcast = 1 AND catches.id > ?
       ORDER BY catches.id DESC
       LIMIT ?`,
    )
    .all(after ?? 0, serverConfig.social.broadcastList);
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    userName: row.userName,
    creatureId: row.creatureId,
    shiny: row.shiny === 1,
    location: row.location,
    at: row.at,
  }));
}

/**
 * 每种精灵的首抓（S31）：捕捉时间（at）最早的那条；同一时间取先收到的（id 小的）。
 * 后来的人上传更早的记录，首抓就会变。开局赠送、进化、交换换来的都不在 catches 里，所以不算。
 */
function firstCatches(db: Database.Database): FirstCatchEntry[] {
  return db
    .prepare<[], FirstCatchEntry>(
      `SELECT catches.creature_id AS creatureId, catches.user_id AS userId,
              users.name AS userName, catches.at AS at
       FROM catches
       JOIN users ON users.id = catches.user_id
       WHERE catches.id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (PARTITION BY creature_id ORDER BY at ASC, id ASC) AS rn
           FROM catches
         ) WHERE rn = 1
       )
       ORDER BY catches.creature_id ASC`,
    )
    .all();
}

/** GET /api/broadcasts 和 GET /api/horns 的 after 查询参数：没有或为空是 undefined；有就必须是非负整数。 */
export function readAfter(raw: string | null): number | undefined {
  if (raw === null || raw === '') {
    return undefined;
  }
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(id)) {
    throw new HttpError(400, 'bad_request', '请求格式不对');
  }
  return id;
}
