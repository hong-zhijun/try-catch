/**
 * 同事（C3，S22）：GET /api/players，列出除自己以外的所有玩家：用户名、图鉴进度、防守队，
 * 以及今天还能挑战他几次。没有存档或存档解析不了的，图鉴为 0、防守队为空（S22）。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { PvpFighterView } from '../src/core/pvp';
import type { SaveV5 } from '../src/core/save';
import { calcStats } from '../src/core/stats';
import { serverConfig } from './config';
import { requireUser } from './auth';
import type { Router } from './http';
import { challengesLeftVs, challengeUsage, entrantsOf } from './pvp';
import { loadUserSave } from './save-store';
import type { PlayerCard, PlayersResponse } from '../src/shared/api';
import { dayStart } from './time';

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
      };
    });
    const body: PlayersResponse = {
      players,
      challengesLeft: Math.max(0, serverConfig.pvp.dailyChallenges - usage.total),
    };
    return { status: 200, body };
  });
}

/**
 * 防守队的卡片数据。maxHp 按配置算的基础值（不含作息），卡片上不显示，只为满足 PvpFighterView 的类型。
 * TODO(规则待定): 同事列表按用户名的 name_key 排序（文档只写了「按用户名排序」）。
 */
function viewsOf(save: SaveV5): PvpFighterView[] {
  return entrantsOf(save, save.defense).map(({ member, shiny }) => ({
    uid: member.uid,
    creatureId: member.creatureId,
    level: member.level,
    stage: member.stage,
    shiny,
    maxHp: calcStats(member.creatureId, member.level, member.stage, member.traits).hp,
  }));
}
