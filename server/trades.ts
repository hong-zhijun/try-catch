/**
 * 交换（C4，S4、S23–S26）：发出请求、列出、同意、拒绝、撤回；收件箱（交付单）的列出和确认。
 * 服务器不改任何人的存档（S16）：同意时只往双方的收件箱投交付单，存档的变化由前端应用交付单完成。
 * 每次处理交换相关的请求前先过期（expireTrades）。
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { Delivery, TradeDelivery } from '../src/core/delivery';
import { workingUids } from '../src/core/dispatch';
import type { Individual, SaveV10 } from '../src/core/save';
import {
  isDelivery,
  isTradeStatus,
  type AcceptTradeResponse,
  type AckRequest,
  type CreateTradeRequest,
  type InboxResponse,
  type PublicIndividual,
  type TradesResponse,
  type TradeStatus,
  type TradeView,
} from '../src/shared/api';
import { requireUser } from './auth';
import { serverConfig } from './config';
import { HttpError, type ApiResponse, type Router } from './http';
import { loadUserSave } from './save-store';

export interface TradeDeps {
  db: Database.Database;
  clock: Clock;
}

/** 数据库里的一行交换请求，连同两边的用户名。 */
interface TradeRow {
  id: number;
  fromId: number;
  fromName: string;
  toId: number;
  toName: string;
  giveUid: string;
  wantUid: string;
  status: string;
  createdAt: number;
  resolvedAt: number | null;
}

const TRADE_SELECT = `
  SELECT trades.id AS id, trades.from_id AS fromId, senders.name AS fromName,
         trades.to_id AS toId, receivers.name AS toName, trades.give_uid AS giveUid,
         trades.want_uid AS wantUid, trades.status AS status, trades.created_at AS createdAt,
         trades.resolved_at AS resolvedAt
  FROM trades
  JOIN users AS senders ON senders.id = trades.from_id
  JOIN users AS receivers ON receivers.id = trades.to_id`;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 过期（S23、S24）：pending 且 created_at + expireMs <= now 的请求改成 expired，resolved_at 为过期那一刻。
 * 每次处理交换相关的请求前调用。
 */
export function expireTrades(db: Database.Database, now: number): void {
  const { expireMs } = serverConfig.trade;
  db.prepare(
    `UPDATE trades SET status = 'expired', resolved_at = created_at + ?
     WHERE status = 'pending' AND created_at + ? <= ?`,
  ).run(expireMs, expireMs, now);
}

/** 别人能看到的一只精灵：收藏里的个体去掉技能、经验等存档细节。 */
export function publicIndividualOf(ind: Individual): PublicIndividual {
  return {
    uid: ind.uid,
    creatureId: ind.creatureId,
    level: ind.level,
    stage: ind.stage,
    shiny: ind.shiny,
    traits: { ...ind.traits },
  };
}

/** 我是对方且还在等我回应的交换请求数（GET /api/sync 的 pendingTrades）。 */
export function pendingIncomingCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      "SELECT COUNT(*) AS n FROM trades WHERE to_id = ? AND status = 'pending'",
    )
    .get(userId);
  return row?.n ?? 0;
}

/** 我还没确认应用的交付单数（GET /api/sync 的 deliveries）。 */
export function unackedDeliveryCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      'SELECT COUNT(*) AS n FROM deliveries WHERE user_id = ? AND acked_at IS NULL',
    )
    .get(userId);
  return row?.n ?? 0;
}

/** 我挂着的、还没结束的发出请求里，发起方给出去的那些 uid（锁定，S23）。 */
export function lockedUids(db: Database.Database, userId: number): string[] {
  return db
    .prepare<[number], { uid: string }>(
      "SELECT give_uid AS uid FROM trades WHERE from_id = ? AND status = 'pending' ORDER BY id",
    )
    .all(userId)
    .map((row) => row.uid);
}

export function registerTradeRoutes(router: Router, deps: TradeDeps): void {
  const { db, clock } = deps;

  router.add('POST', '/api/trades', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const body = readCreateBody(req.body);
    const created = db.transaction((): TradeRow => {
      expireTrades(db, now);
      if (body.toId === me.id) {
        throw new HttpError(400, 'self_trade', '不能和自己交换');
      }
      const target = findPlayer(db, body.toId);
      if (target === undefined) {
        throw new HttpError(404, 'not_found', '找不到这个同事');
      }
      const mine = loadUserSave(db, me.id, now);
      if (mine === null || !mine.save.collection.some((ind) => ind.uid === body.giveUid)) {
        throw new HttpError(400, 'not_owned', '这只精灵不在你的收藏里（刚抓的要等同步完）');
      }
      const theirs = loadUserSave(db, target.id, now);
      if (theirs === null || !theirs.save.collection.some((ind) => ind.uid === body.wantUid)) {
        throw new HttpError(400, 'not_found_target', '对方已经没有这只了');
      }
      // 打工中的不能换（W15）：浏览器那边已经不让选，这里再拦一道，免得用旧页面或旧存档发出来
      if (workingUids(mine.save).includes(body.giveUid)) {
        throw new HttpError(409, 'working', '这只正在打工，收工后再换');
      }
      if (workingUids(theirs.save).includes(body.wantUid)) {
        throw new HttpError(409, 'working', '对方这只正在打工，等它收工再换');
      }
      if (lockedUids(db, me.id).includes(body.giveUid)) {
        throw new HttpError(409, 'locked', '这只已经在另一个交换请求里了');
      }
      const { maxPendingOutgoing } = serverConfig.trade;
      if (outgoingPendingCount(db, me.id) >= maxPendingOutgoing) {
        throw new HttpError(429, 'too_many', `最多同时发出 ${maxPendingOutgoing} 个交换请求`);
      }
      const inserted = db
        .prepare(
          `INSERT INTO trades (from_id, to_id, give_uid, want_uid, status, created_at, resolved_at)
           VALUES (?, ?, ?, ?, 'pending', ?, NULL)`,
        )
        .run(me.id, target.id, body.giveUid, body.wantUid, now);
      return getTradeRow(db, Number(inserted.lastInsertRowid));
    })();
    return { status: 201, body: { trade: viewOf(created, saveReader(db, now)) } };
  });

  router.add('GET', '/api/trades', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    expireTrades(db, now);
    const since = now - serverConfig.trade.recentDays * DAY_MS;
    const rows = db
      .prepare<[number, number, number], TradeRow>(
        `${TRADE_SELECT}
         WHERE (trades.to_id = ? OR trades.from_id = ?)
           AND (trades.status = 'pending' OR trades.resolved_at >= ?)
         ORDER BY trades.created_at DESC, trades.id DESC`,
      )
      .all(me.id, me.id, since);
    const reader = saveReader(db, now);
    const body: TradesResponse = {
      incoming: rows.filter((row) => row.toId === me.id).map((row) => viewOf(row, reader)),
      outgoing: rows.filter((row) => row.fromId === me.id).map((row) => viewOf(row, reader)),
    };
    return { status: 200, body };
  });

  router.add('POST', '/api/trades/:id/accept', (req, params) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    expireTrades(db, now);
    const row = tradeOf(db, me.id, params.id);
    if (row.toId !== me.id) {
      throw new HttpError(403, 'forbidden', '只有对方能同意这个请求');
    }
    if (row.status !== 'pending') {
      throw new HttpError(409, 'not_pending', '这个请求已经处理过了');
    }
    // 整段放在一个事务里；失败时要把请求改成 failed 并保留下来，所以这里用返回值而不是抛错
    return db.transaction((): ApiResponse => {
      const from = loadUserSave(db, row.fromId, now);
      const to = loadUserSave(db, row.toId, now);
      const give = from?.save.collection.find((ind) => ind.uid === row.giveUid);
      const want = to?.save.collection.find((ind) => ind.uid === row.wantUid);
      if (give === undefined || want === undefined) {
        settle(db, row.id, 'failed', now);
        return {
          status: 409,
          body: { error: { code: 'trade_failed', message: '有一方的精灵已经不在了，交换取消' } },
        };
      }

      // 有一方的精灵正在打工（W15）：不能换，但请求保留，收工后还能同意
      if (
        (from !== null && workingUids(from.save).includes(row.giveUid)) ||
        (to !== null && workingUids(to.save).includes(row.wantUid))
      ) {
        return {
          status: 409,
          body: { error: { code: 'working', message: '有一方的精灵正在打工，收工后再同意' } },
        };
      }

      // 双方各一张交付单（S24）：发起方得到对方的那只，同意方得到发起方的那只
      const toMe: TradeDelivery = {
        id: randomUUID(),
        kind: 'trade',
        at: now,
        remove: row.wantUid,
        add: give,
        from: row.fromName,
      };
      const toSender: TradeDelivery = {
        id: randomUUID(),
        kind: 'trade',
        at: now,
        remove: row.giveUid,
        add: want,
        from: row.toName,
      };
      insertDelivery(db, row.toId, now, toMe);
      insertDelivery(db, row.fromId, now, toSender);
      settle(db, row.id, 'accepted', now);
      // 其他还在等的请求里，凡是涉及这两只的，都失效（S24）
      db.prepare(
        `UPDATE trades SET status = 'failed', resolved_at = ?
         WHERE status = 'pending' AND id != ? AND (give_uid IN (?, ?) OR want_uid IN (?, ?))`,
      ).run(now, row.id, row.giveUid, row.wantUid, row.giveUid, row.wantUid);

      const body: AcceptTradeResponse = {
        trade: viewOf(getTradeRow(db, row.id), saveReader(db, now)),
        delivery: toMe,
      };
      return { status: 200, body };
    })();
  });

  router.add('POST', '/api/trades/:id/decline', (req, params) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    expireTrades(db, now);
    const row = tradeOf(db, me.id, params.id);
    if (row.toId !== me.id) {
      throw new HttpError(403, 'forbidden', '只有对方能拒绝这个请求');
    }
    if (row.status !== 'pending') {
      throw new HttpError(409, 'not_pending', '这个请求已经处理过了');
    }
    settle(db, row.id, 'declined', now);
    return { status: 200, body: { trade: viewOf(getTradeRow(db, row.id), saveReader(db, now)) } };
  });

  router.add('POST', '/api/trades/:id/cancel', (req, params) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    expireTrades(db, now);
    const row = tradeOf(db, me.id, params.id);
    if (row.fromId !== me.id) {
      throw new HttpError(403, 'forbidden', '只有发出请求的人能撤回');
    }
    if (row.status !== 'pending') {
      throw new HttpError(409, 'not_pending', '这个请求已经处理过了');
    }
    settle(db, row.id, 'cancelled', now);
    return { status: 200, body: { trade: viewOf(getTradeRow(db, row.id), saveReader(db, now)) } };
  });

  router.add('GET', '/api/inbox', (req) => {
    const me = requireUser(req, db, clock.now());
    const rows = db
      .prepare<[number], { payload: string }>(
        `SELECT payload FROM deliveries WHERE user_id = ? AND acked_at IS NULL
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(me.id);
    const body: InboxResponse = { deliveries: rows.map((row) => deliveryOf(row.payload)) };
    return { status: 200, body };
  });

  router.add('POST', '/api/inbox/ack', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const { ids } = readAckBody(req.body);
    const stmt = db.prepare(
      'UPDATE deliveries SET acked_at = ? WHERE id = ? AND user_id = ? AND acked_at IS NULL',
    );
    db.transaction(() => {
      for (const id of ids) {
        stmt.run(now, id, me.id);
      }
    })();
    return { status: 200, body: { ok: true } };
  });
}

/** 我发出的、还没结束的请求数（发出上限，S23）。 */
function outgoingPendingCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      "SELECT COUNT(*) AS n FROM trades WHERE from_id = ? AND status = 'pending'",
    )
    .get(userId);
  return row?.n ?? 0;
}

/** 只有双方能看到这个请求；其他人（包括不存在的）一律 404。 */
function tradeOf(db: Database.Database, userId: number, rawId: string): TradeRow {
  const id = /^\d+$/.test(rawId) ? Number(rawId) : NaN;
  const row = Number.isInteger(id) ? findTradeRow(db, id) : undefined;
  if (row === undefined || (row.fromId !== userId && row.toId !== userId)) {
    throw new HttpError(404, 'not_found', '找不到这个交换请求');
  }
  return row;
}

function findTradeRow(db: Database.Database, id: number): TradeRow | undefined {
  return db.prepare<[number], TradeRow>(`${TRADE_SELECT} WHERE trades.id = ?`).get(id);
}

function getTradeRow(db: Database.Database, id: number): TradeRow {
  const row = findTradeRow(db, id);
  if (row === undefined) {
    throw new Error(`刚写入的交换请求 ${id} 找不到`);
  }
  return row;
}

/** 改状态并记下结束的时间。 */
function settle(db: Database.Database, id: number, status: TradeStatus, now: number): void {
  db.prepare('UPDATE trades SET status = ?, resolved_at = ? WHERE id = ?').run(status, now, id);
}

/** 往某人的收件箱里投一张交付单（交换和协作捕捉共用，S16）。 */
export function insertDelivery(
  db: Database.Database,
  userId: number,
  now: number,
  delivery: Delivery,
): void {
  db.prepare(
    'INSERT INTO deliveries (id, user_id, created_at, payload, acked_at) VALUES (?, ?, ?, ?, NULL)',
  ).run(delivery.id, userId, now, JSON.stringify(delivery));
}

/** 库里存的交付单 JSON。结构不对说明库坏了，抛错返回 500。 */
function deliveryOf(payload: string): Delivery {
  const value: unknown = JSON.parse(payload);
  if (!isDelivery(value)) {
    throw new Error('交付单的结构不对');
  }
  return value;
}

/** 读某人现在的云端存档（没有或解析不了为 null）。 */
type SaveReader = (userId: number) => SaveV10 | null;

/** 返回一个读存档的函数：同一个请求里同一个人的存档只读一次。 */
function saveReader(db: Database.Database, now: number): SaveReader {
  const cache = new Map<number, SaveV10 | null>();
  return (userId) => {
    const hit = cache.get(userId);
    if (hit !== undefined) {
      return hit;
    }
    const loaded = loadUserSave(db, userId, now)?.save ?? null;
    cache.set(userId, loaded);
    return loaded;
  };
}

/** 把数据库的一行变成接口的样子；两只精灵从两人现在的云端存档里取（已经不在了为 null）。 */
function viewOf(row: TradeRow, readSave: SaveReader): TradeView {
  return {
    id: row.id,
    from: { id: row.fromId, name: row.fromName },
    to: { id: row.toId, name: row.toName },
    give: publicOf(readSave(row.fromId), row.giveUid),
    want: publicOf(readSave(row.toId), row.wantUid),
    status: statusOf(row.status),
    createdAt: row.createdAt,
    expiresAt: row.createdAt + serverConfig.trade.expireMs,
    resolvedAt: row.resolvedAt,
  };
}

function publicOf(save: SaveV10 | null, uid: string): PublicIndividual | null {
  const item = save?.collection.find((ind) => ind.uid === uid);
  return item === undefined ? null : publicIndividualOf(item);
}

function statusOf(value: string): TradeStatus {
  if (!isTradeStatus(value)) {
    throw new Error(`交换请求的状态不对：${value}`);
  }
  return value;
}

function findPlayer(db: Database.Database, id: number): { id: number; name: string } | undefined {
  return db
    .prepare<[number], { id: number; name: string }>('SELECT id, name FROM users WHERE id = ?')
    .get(id);
}

function readCreateBody(body: unknown): CreateTradeRequest {
  if (
    typeof body === 'object' &&
    body !== null &&
    'toId' in body &&
    'giveUid' in body &&
    'wantUid' in body &&
    typeof body.toId === 'number' &&
    Number.isInteger(body.toId) &&
    typeof body.giveUid === 'string' &&
    typeof body.wantUid === 'string'
  ) {
    return { toId: body.toId, giveUid: body.giveUid, wantUid: body.wantUid };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}

function readAckBody(body: unknown): AckRequest {
  if (
    typeof body === 'object' &&
    body !== null &&
    'ids' in body &&
    Array.isArray(body.ids) &&
    body.ids.every((id) => typeof id === 'string')
  ) {
    return { ids: body.ids };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}
