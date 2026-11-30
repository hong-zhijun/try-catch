/**
 * 广播喇叭花（P3，11 文档 2.3）：某人的存档里自然刷出一只喇叭花时告诉服务器（POST /api/horns）；
 * 别人轮询时从 GET /api/sync 的 latestHorn 知道有新的，再来取（GET /api/horns?after=）。
 * 服务器只记「谁、什么时候、在哪」，不改任何人的存档（S16）。有效期的规则在 src/core/horn.ts。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import { isHornFresh } from '../src/core/horn';
import { findCreatureBySpecial } from '../src/core/spawn';
import { isRecord } from '../src/core/world';
import { specialConfig } from '../src/data/special-config';
import type { LocationId } from '../src/data/types';
import type {
  CreateHornRequest,
  CreateHornResponse,
  HornItem,
  HornsResponse,
} from '../src/shared/api';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { readAfter } from './social';

export interface HornDeps {
  db: Database.Database;
  clock: Clock;
}

export function registerHornRoutes(router: Router, deps: HornDeps): void {
  const { db, clock } = deps;

  router.add('POST', '/api/horns', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const input = readCreateBody(req.body);
    if (!isHornFresh(input.at, now)) {
      throw new HttpError(400, 'horn_time', '广播的时间不对（太早或太晚）');
    }
    const location = hornLocation();
    const recorded = db.transaction((): boolean => {
      // 同一个人 windowMs 内只记一条：再发返回 200 但不新增，防止刷屏
      const recent = db
        .prepare<[number, number], { n: number }>(
          'SELECT COUNT(*) AS n FROM horns WHERE user_id = ? AND received_at >= ?',
        )
        .get(me.id, now - specialConfig.horn.windowMs);
      if ((recent?.n ?? 0) > 0) {
        return false;
      }
      db.prepare('INSERT INTO horns (user_id, location, at, received_at) VALUES (?, ?, ?, ?)').run(
        me.id,
        location,
        input.at,
        now,
      );
      return true;
    })();
    const body: CreateHornResponse = { recorded };
    // TODO(规则待定): 文档只写了「再发返回 200 但不新增」，没写新记上时返回什么；这里用 201（和发起协作求助一样）。
    return { status: recorded ? 201 : 200, body };
  });

  router.add('GET', '/api/horns', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const after = readAfter(req.query.get('after')) ?? 0;
    const body: HornsResponse = { horns: hornsAfter(db, me.id, after, now) };
    return { status: 200, body };
  });
}

/** 别人发的、还在有效期内的最新一条喇叭花的编号（GET /api/sync 的 latestHorn，P3）；没有为 0。 */
export function latestHornId(db: Database.Database, userId: number, now: number): number {
  const { from, to } = freshRange(now);
  const row = db
    .prepare<[number, number, number], { id: number }>(
      'SELECT COALESCE(MAX(id), 0) AS id FROM horns WHERE user_id != ? AND at >= ? AND at <= ?',
    )
    .get(userId, from, to);
  return row?.id ?? 0;
}

/** 别人发的、有效期内、编号比 after 大的喇叭花，编号从小到大（P3）。 */
function hornsAfter(db: Database.Database, userId: number, after: number, now: number): HornItem[] {
  const { from, to } = freshRange(now);
  return db
    .prepare<[number, number, number, number], HornItem>(
      `SELECT horns.id AS id, horns.user_id AS userId, users.name AS userName,
              horns.location AS location, horns.at AS at
       FROM horns
       JOIN users ON users.id = horns.user_id
       WHERE horns.user_id != ? AND horns.id > ? AND horns.at >= ? AND horns.at <= ?
       ORDER BY horns.id ASC`,
    )
    .all(userId, after, from, to);
}

/** 有效期的时间范围：广播的时间在 [from, to] 之内就有效，和 isHornFresh 一致。 */
function freshRange(now: number): { from: number; to: number } {
  return { from: now - specialConfig.horn.windowMs, to: now + specialConfig.horn.windowMs };
}

/**
 * 喇叭花出没的地点：取 special === 'horn' 那只精灵的第一个出没地点，不写死（P3）。
 * 配置里找不到就抛错（500），说明配置坏了。
 */
function hornLocation(): LocationId {
  const location = findCreatureBySpecial('horn')?.habitats.at(0)?.location;
  if (location === undefined) {
    throw new Error('配置里找不到广播喇叭花的出没地点');
  }
  return location;
}

/** POST /api/horns 的请求体：at 必须是有限的数字。 */
function readCreateBody(body: unknown): CreateHornRequest {
  if (isRecord(body) && typeof body.at === 'number' && Number.isFinite(body.at)) {
    return { at: body.at };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}
