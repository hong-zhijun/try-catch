/**
 * 存档接口（C2）：GET /api/save、PUT /api/save、GET /api/sync（C3 起带未读战报数）。
 * 服务器从不改存档内容（S16）：只检查、只保存（S2、S15）。
 * GET /api/save 和 409 的响应都原样返回存档 JSON（不经过 parseSave），因为旧版本的存档要让前端 migrate 升级。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { Rng } from '../src/core/rng';
import { parseSave, SAVE_VERSION, type SaveV10 } from '../src/core/save';
import { battleConfig } from '../src/data/battle-config';
import type {
  SaveConflictBody,
  SaveGetResponse,
  SavePutResponse,
  SyncResponse,
} from '../src/shared/api';
import { requireUser } from './auth';
import { ingestCatches, latestBroadcastId } from './catches';
import { APP_VERSION, serverConfig } from './config';
import { coopOpenCount, expireCoops } from './coop';
import { HttpError, type ApiResponse, type Router } from './http';
import { latestHornId } from './horns';
import { incidentSummary } from './incidents';
import { iterationSummary } from './iterations';
import { unreadBattleCount } from './pvp';
import { dutySummary } from './duty';
import { reviewSummary } from './review';
import { readSaveRow } from './save-store';
import { stressSummary } from './stress';
import {
  expireTrades,
  lockedUids,
  pendingIncomingCount,
  unackedDeliveryCount,
} from './trades';

export interface SaveDeps {
  db: Database.Database;
  clock: Clock;
  /** 线上事故到点时开下一次要抽 Boss 的个体差异。 */
  rng: Rng;
}

/**
 * 服务端的基本检查（S2）：parseSave 已经查过结构、精灵编号、队伍和图鉴，这里只补等级范围。
 * 通过返回 null，否则返回中文原因。
 */
export function checkSave(save: SaveV10): string | null {
  for (const item of save.collection) {
    if (!Number.isInteger(item.level) || item.level < 1 || item.level > battleConfig.maxLevel) {
      return `收藏里有精灵的等级不在 1 到 ${battleConfig.maxLevel} 之间`;
    }
  }
  return null;
}

export function registerSaveRoutes(router: Router, deps: SaveDeps): void {
  const { db, clock, rng } = deps;

  router.add('GET', '/api/save', (req) => {
    const user = requireUser(req, db, clock.now());
    const row = readSaveRow(db, user.id);
    const body: SaveGetResponse =
      row === undefined ? { rev: 0, save: null } : { rev: row.rev, save: parseStored(row.data) };
    return { status: 200, body };
  });

  router.add('PUT', '/api/save', (req) => {
    const now = clock.now();
    const user = requireUser(req, db, now);
    const { baseRev, save } = readPutBody(req.body);

    const version = versionOf(save);
    if (version === null) {
      throw new HttpError(400, 'bad_save', '存档格式不对');
    }
    if (version < SAVE_VERSION) {
      throw new HttpError(426, 'outdated', '游戏有新版本，请刷新页面');
    }
    if (version > SAVE_VERSION) {
      throw new HttpError(400, 'server_outdated', '服务器还没更新，请联系管理员');
    }
    const parsed = parseSave(save, now);
    if (parsed === null) {
      throw new HttpError(400, 'bad_save', '存档结构不对');
    }
    const problem = checkSave(parsed);
    if (problem !== null) {
      throw new HttpError(400, 'bad_save', problem);
    }

    // 存原样的 JSON（不是 parseSave 处理过的），读出来时前端自己再解析
    const data = JSON.stringify(save);
    if (Buffer.byteLength(data) > serverConfig.maxSaveBytes) {
      throw new HttpError(413, 'too_large', '存档太大，传不上去');
    }

    const response = db.transaction((): ApiResponse => {
      const current = readSaveRow(db, user.id);
      const currentRev = current?.rev ?? 0;
      if (baseRev !== currentRev) {
        const conflict: SaveConflictBody = {
          error: { code: 'conflict', message: '存档已经在另一台设备更新过了，请重新载入' },
          rev: currentRev,
          save: current === undefined ? null : parseStored(current.data),
        };
        return { status: 409, body: conflict };
      }
      const rev = currentRev + 1;
      db.prepare(
        `INSERT INTO saves (user_id, rev, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at`,
      ).run(user.id, rev, data, now);
      // 抓到记录（C5，S28）：和存档写入在同一个事务里收进来
      ingestCatches(db, user.id, parsed, now);
      const body: SavePutResponse = { rev };
      return { status: 200, body };
    })();
    return response;
  });

  router.add('GET', '/api/sync', (req) => {
    const now = clock.now();
    const user = requireUser(req, db, now);
    expireTrades(db, now);
    expireCoops(db, now);
    // 别人发的、还在有效期内的最新一条喇叭花（J3）：没有就不带这个字段
    const latestHorn = latestHornId(db, user.id, now);
    // 进行中的线上事故（到点了先开下一次）：没有就不带这个字段
    const incident = incidentSummary(db, now, rng);
    // 本周迭代（v0.4）：到点了先结算；没有周期数据就不带这个字段
    const iteration = iterationSummary(db, now);
    // 值班室（v0.5）：工作台区块的次数和进度
    const duty = dutySummary(db, user.id, now);
    // 评审台与压测演练场（v0.6）：工作台区块的每日进度
    const review = reviewSummary(db, user.id, now);
    const stress = stressSummary(db, user.id, now);
    const body: SyncResponse = {
      rev: readSaveRow(db, user.id)?.rev ?? 0,
      appVersion: APP_VERSION,
      saveVersion: SAVE_VERSION,
      unreadBattles: unreadBattleCount(db, user.id),
      pendingTrades: pendingIncomingCount(db, user.id),
      deliveries: unackedDeliveryCount(db, user.id),
      locked: lockedUids(db, user.id),
      latestBroadcast: latestBroadcastId(db),
      coopOpen: coopOpenCount(db, user.id),
      ...(latestHorn > 0 ? { latestHorn } : {}),
      ...(incident !== null ? { incident } : {}),
      ...(iteration !== null ? { iteration } : {}),
      duty,
      review,
      stress,
    };
    return { status: 200, body };
  });
}

/** 库里存的是客户端传上来的 JSON，读出来原样返回。 */
function parseStored(data: string): unknown {
  const value: unknown = JSON.parse(data);
  return value;
}

/** PUT 的请求体：baseRev 必须是非负整数，save 的结构在别处检查。 */
function readPutBody(body: unknown): { baseRev: number; save: unknown } {
  if (
    typeof body === 'object' &&
    body !== null &&
    'baseRev' in body &&
    typeof body.baseRev === 'number' &&
    Number.isInteger(body.baseRev) &&
    body.baseRev >= 0
  ) {
    return { baseRev: body.baseRev, save: 'save' in body ? body.save : undefined };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}

/** 存档的 version：对象且 version 是数字才有；否则 null。 */
function versionOf(save: unknown): number | null {
  if (typeof save === 'object' && save !== null && 'version' in save) {
    return typeof save.version === 'number' ? save.version : null;
  }
  return null;
}
