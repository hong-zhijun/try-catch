/**
 * 协作捕捉（C6，S33–S35）：发起求助（POST /api/coop）、列出（GET /api/coop）、帮忙（POST /api/coop/:id/join）。
 * 求助的有效时间在 src/data/coop-config.ts；每次处理前先把过期的求助改成 expired（expireCoops）。
 * 帮忙成功时两个人各投一张交付单（S16）；服务器不改任何人的存档（S16）。
 */
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { CoopDelivery } from '../src/core/delivery';
import type { Traits } from '../src/core/individual';
import { isRecord } from '../src/core/world';
import { battleConfig } from '../src/data/battle-config';
import { creatures } from '../src/data/creatures';
import { coopConfig } from '../src/data/coop-config';
import type { LocationId } from '../src/data/types';
import {
  isLocationId,
  isTraits,
  type CoopListResponse,
  type CoopStatus,
  type CoopView,
  type CreateCoopRequest,
  type CreateCoopResponse,
  type JoinCoopResponse,
} from '../src/shared/api';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { insertDelivery } from './trades';

export interface CoopDeps {
  db: Database.Database;
  clock: Clock;
}

/** 数据库里的一行求助，连同发起人和帮忙的人的用户名。 */
interface CoopRow {
  id: number;
  ownerId: number;
  ownerName: string;
  creatureId: string;
  level: number;
  shiny: number;
  location: string;
  traits: string;
  encounterId: string;
  expiresAt: number;
  status: string;
  helperId: number | null;
  helperName: string | null;
}

const COOP_SELECT = `
  SELECT coop_requests.id AS id, coop_requests.user_id AS ownerId, owners.name AS ownerName,
         coop_requests.creature_id AS creatureId, coop_requests.level AS level,
         coop_requests.shiny AS shiny, coop_requests.location AS location,
         coop_requests.traits AS traits, coop_requests.encounter_id AS encounterId,
         coop_requests.expires_at AS expiresAt, coop_requests.status AS status,
         coop_requests.helper_id AS helperId, helpers.name AS helperName
  FROM coop_requests
  JOIN users AS owners ON owners.id = coop_requests.user_id
  LEFT JOIN users AS helpers ON helpers.id = coop_requests.helper_id`;

/**
 * 过期（S35）：open 且 expires_at <= now 的求助改成 expired（不删，遭遇还在、可以再喊一次）。
 * 每次处理协作相关的请求前调用。
 */
export function expireCoops(db: Database.Database, now: number): void {
  db.prepare("UPDATE coop_requests SET status = 'expired' WHERE status = 'open' AND expires_at <= ?").run(
    now,
  );
}

/** 别人挂着的、还没过期的求助数（GET /api/sync 的 coopOpen，S33）。调用前先 expireCoops。 */
export function coopOpenCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      "SELECT COUNT(*) AS n FROM coop_requests WHERE status = 'open' AND user_id != ?",
    )
    .get(userId);
  return row?.n ?? 0;
}

export function registerCoopRoutes(router: Router, deps: CoopDeps): void {
  const { db, clock } = deps;

  // TODO(规则待定): 文档没写要不要核对「这只遭遇是不是真在发起人的云端存档里」。这里只做结构检查（S2 不防作弊），不读存档。
  router.add('POST', '/api/coop', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const input = readCreateBody(req.body);
    // 只认精灵配置里的 special（不写死编号）：不是死锁双蛇的遭遇不能协作捕捉
    const creature = creatures.find((item) => item.id === input.creatureId);
    if (creature?.special !== 'deadlock') {
      throw new HttpError(400, 'not_coop', '这只精灵不需要协作捕捉');
    }
    const created = db.transaction((): CoopRow => {
      expireCoops(db, now);
      if (openOwnCount(db, me.id) > 0) {
        throw new HttpError(409, 'coop_open', '你已经在喊人了');
      }
      const inserted = db
        .prepare(
          `INSERT INTO coop_requests
             (user_id, creature_id, level, shiny, location, traits, encounter_id, created_at, expires_at, status, helper_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL)`,
        )
        .run(
          me.id,
          input.creatureId,
          input.level,
          input.shiny ? 1 : 0,
          input.location,
          JSON.stringify(input.traits),
          input.encounterId,
          now,
          now + coopConfig.windowMs,
        );
      return getCoopRow(db, Number(inserted.lastInsertRowid));
    })();
    const body: CreateCoopResponse = { request: viewOf(created, now) };
    return { status: 201, body };
  });

  router.add('GET', '/api/coop', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    expireCoops(db, now);
    const open = db
      .prepare<[number], CoopRow>(
        `${COOP_SELECT}
         WHERE coop_requests.status = 'open' AND coop_requests.user_id != ?
         ORDER BY coop_requests.id ASC`,
      )
      .all(me.id);
    const mine = db
      .prepare<[number], CoopRow>(
        `${COOP_SELECT}
         WHERE coop_requests.user_id = ?
         ORDER BY coop_requests.id DESC
         LIMIT 1`,
      )
      .get(me.id);
    const body: CoopListResponse = {
      open: open.map((row) => viewOf(row, now)),
      mine: mine === undefined ? null : viewOf(mine, now),
    };
    return { status: 200, body };
  });

  router.add('POST', '/api/coop/:id/join', (req, params) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const id = idOf(params.id);
    // 整段放在一个事务里：改状态和两张交付单要么都有，要么都没有
    const joined = db.transaction((): JoinCoopResponse => {
      expireCoops(db, now);
      const row = id === null ? undefined : findCoopRow(db, id);
      if (row === undefined) {
        throw new HttpError(404, 'not_found', '找不到这次求助');
      }
      if (row.ownerId === me.id) {
        throw new HttpError(400, 'self_join', '不能自己帮自己');
      }
      if (row.status !== 'open') {
        throw new HttpError(409, 'coop_closed', '来晚了，这次求助已经结束');
      }
      // 只认第一个来帮忙的人：条件更新，改不到说明别人刚抢先了
      const claimed = db
        .prepare("UPDATE coop_requests SET status = 'done', helper_id = ? WHERE id = ? AND status = 'open'")
        .run(me.id, row.id);
      if (claimed.changes !== 1) {
        throw new HttpError(409, 'coop_closed', '来晚了，这次求助已经结束');
      }

      const location = locationOf(row.location);
      const creatureId = row.creatureId;
      const level = row.level;
      const shiny = row.shiny === 1;
      // 发起人那张带遭遇的个体差异和遭遇编号；帮忙的人那张由自己的浏览器重新随机（S34）
      const toOwner: CoopDelivery = {
        id: randomUUID(),
        kind: 'coop',
        at: now,
        creatureId,
        level,
        shiny,
        location,
        traits: traitsOf(row.traits),
        encounterId: row.encounterId,
        partner: me.name,
      };
      const toHelper: CoopDelivery = {
        id: randomUUID(),
        kind: 'coop',
        at: now,
        creatureId,
        level,
        shiny,
        location,
        traits: null,
        encounterId: null,
        partner: row.ownerName,
      };
      insertDelivery(db, row.ownerId, now, toOwner);
      insertDelivery(db, me.id, now, toHelper);
      return { request: viewOf(getCoopRow(db, row.id), now), delivery: toHelper };
    })();
    return { status: 200, body: joined };
  });
}

/** 我挂着的、还没结束的求助数（发起限制，S35）。调用前先 expireCoops。 */
function openOwnCount(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { n: number }>(
      "SELECT COUNT(*) AS n FROM coop_requests WHERE user_id = ? AND status = 'open'",
    )
    .get(userId);
  return row?.n ?? 0;
}

function findCoopRow(db: Database.Database, id: number): CoopRow | undefined {
  return db.prepare<[number], CoopRow>(`${COOP_SELECT} WHERE coop_requests.id = ?`).get(id);
}

function getCoopRow(db: Database.Database, id: number): CoopRow {
  const row = findCoopRow(db, id);
  if (row === undefined) {
    throw new Error(`刚写入的协作求助 ${id} 找不到`);
  }
  return row;
}

/** 把数据库里的一行变成接口的样子。expiresInMs 只在 open 时有意义，按服务器现在的时间算。 */
function viewOf(row: CoopRow, now: number): CoopView {
  const status = statusOf(row.status);
  return {
    id: row.id,
    owner: { id: row.ownerId, name: row.ownerName },
    creatureId: row.creatureId,
    level: row.level,
    shiny: row.shiny === 1,
    location: row.location,
    status,
    expiresInMs: status === 'open' ? Math.max(0, row.expiresAt - now) : 0,
    helper:
      row.helperId === null || row.helperName === null
        ? null
        : { id: row.helperId, name: row.helperName },
  };
}

function statusOf(value: string): CoopStatus {
  if (value !== 'open' && value !== 'done' && value !== 'expired') {
    throw new Error(`协作求助的状态不对：${value}`);
  }
  return value;
}

function locationOf(value: string): LocationId {
  if (!isLocationId(value)) {
    throw new Error(`协作求助的地点不对：${value}`);
  }
  return value;
}

/** 库里存的个体差异 JSON。结构不对说明库坏了，抛错返回 500。 */
function traitsOf(text: string): Traits {
  const value: unknown = JSON.parse(text);
  if (!isTraits(value)) {
    throw new Error('协作求助的个体差异结构不对');
  }
  return value;
}

/** 路径里的编号：只认非负整数，不是就当作不存在。 */
function idOf(raw: string): number | null {
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** POST /api/coop 的请求体：字段都要对，地点和个体差异要合法。 */
function readCreateBody(body: unknown): CreateCoopRequest {
  if (
    isRecord(body) &&
    typeof body.encounterId === 'string' &&
    body.encounterId !== '' &&
    typeof body.creatureId === 'string' &&
    typeof body.level === 'number' &&
    Number.isInteger(body.level) &&
    body.level >= 1 &&
    body.level <= battleConfig.maxLevel &&
    typeof body.shiny === 'boolean' &&
    typeof body.location === 'string' &&
    isLocationId(body.location) &&
    isTraits(body.traits)
  ) {
    return {
      encounterId: body.encounterId,
      creatureId: body.creatureId,
      level: body.level,
      shiny: body.shiny,
      location: body.location,
      traits: body.traits,
    };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}
