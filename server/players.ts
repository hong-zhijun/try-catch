/**
 * 同事（C3，S22）：GET /api/players，列出除自己以外的所有玩家：用户名、图鉴进度、防守队，
 * 以及今天还能挑战他几次，还有道馆徽章（G21）。没有存档或存档解析不了的，图鉴为 0、防守队为空、徽章全 0（S22）。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { PvpFighterView } from '../src/core/pvp';
import { emptyGym, type SaveV10 } from '../src/core/save';
import { calcStats } from '../src/core/stats';
import { serverConfig } from './config';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { challengesLeftVs, challengeUsage, entrantsOf } from './pvp';
import { loadUserSave } from './save-store';
import type { CollectionResponse, PlayerCard, PlayersResponse } from '../src/shared/api';
import { dayStart } from './time';
import { publicIndividualOf } from './trades';

export interface PlayerDeps {
  db: Database.Database;
  clock: Clock;
}

export function registerPlayerRoutes(router: Router, deps: PlayerDeps): void {
  const { db, clock } = deps;

  router.add('GET', '/api/players', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const usage = challengeUsage(db, me.id, dayStart(now, serverConfig.utcOffsetMinutes));
    const others = db
      .prepare<[number], { id: number; name: string }>(
        'SELECT id, name FROM users WHERE id != ? ORDER BY name_key, id',
      )
      .all(me.id);
    const players: PlayerCard[] = others.map((other) => {
      const saved = loadUserSave(db, other.id, now);
      return {
        id: other.id,
        name: other.name,
        caught: saved === null ? 0 : saved.save.dex.caught.length,
        defense: saved === null ? [] : viewsOf(saved.save),
        challengesLeftVs: challengesLeftVs(usage.total, usage.byOpponent.get(other.id) ?? 0),
        badges: saved === null ? emptyGym().cleared : saved.save.gym.cleared,
      };
    });
    const body: PlayersResponse = {
      players,
      challengesLeft: Math.max(0, serverConfig.pvp.dailyChallenges - usage.total),
    };
    return { status: 200, body };
  });

  /**
   * 某人的收藏（C4，S4）：交换时在「同事」页列出对方的精灵。没有存档的是空列表。
   * TODO(规则待定): 文档只写了「按编号、等级排」，这里按编号从小到大，同编号按等级从低到高。
   */
  router.add('GET', '/api/players/:id/collection', (req, params) => {
    const now = clock.now();
    requireUser(req, db, now);
    const id = /^\d+$/.test(params.id) ? Number(params.id) : NaN;
    const other = Number.isInteger(id) ? findPlayerId(db, id) : undefined;
    if (other === undefined) {
      throw new HttpError(404, 'not_found', '找不到这个同事');
    }
    const saved = loadUserSave(db, other.id, now);
    const individuals = (saved === null ? [] : saved.save.collection)
      .map(publicIndividualOf)
      .sort((a, b) => a.creatureId.localeCompare(b.creatureId) || a.level - b.level);
    const body: CollectionResponse = { individuals };
    return { status: 200, body };
  });
}

function findPlayerId(db: Database.Database, id: number): { id: number } | undefined {
  return db.prepare<[number], { id: number }>('SELECT id FROM users WHERE id = ?').get(id);
}

/**
 * 防守队的卡片数据。maxHp 按配置算的基础值（不含作息），卡片上不显示，只为满足 PvpFighterView 的类型。
 * TODO(规则待定): 同事列表按用户名的 name_key 排序（文档只写了「按用户名排序」）。
 */
function viewsOf(save: SaveV10): PvpFighterView[] {
  return entrantsOf(save, save.defense).map(({ member, shiny }) => ({
    uid: member.uid,
    creatureId: member.creatureId,
    level: member.level,
    stage: member.stage,
    shiny,
    maxHp: calcStats(member.creatureId, member.level, member.stage, member.traits).hp,
  }));
}
