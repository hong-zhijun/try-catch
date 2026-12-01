/**
 * 线上事故（全楼一起打的 Boss）的纯逻辑：Boss 的出场参数、打一场算打掉多少血、血条多长、名次对应的奖励、交付单的应用。
 * 服务器用它打（和异步 PvP 一样用双方 AI 代打，见 pvp.ts），前端用它算奖励文案和应用交付单。
 * 随机数只通过 rng 取得，时间只用传入的 now。
 */
import { incidentBosses, incidentConfig, type IncidentBossDef } from '../data/incident-config';
import type { BlockBundle } from '../data/supply-config';
import type { WildSpec } from './battle';
import type { Traits } from './individual';
import { runPvp, type PvpEntrant, type PvpRecord } from './pvp';
import type { Rng } from './rng';
import { addBundle, APPLIED_DELIVERY_LIMIT, LOG_LIMIT, type LogEntry, type SaveV10 } from './save';
import { calcStats, defaultLoadout } from './stats';

/** 事故的状态：open 进行中，resolved 打空了（解决了），expired 到期没打空。 */
export type IncidentStatus = 'open' | 'resolved' | 'expired';

/** 线上事故的交付单：事故解决后服务器给每个参与过的人投一张，前端照单加捕获块和复用点。 */
export interface IncidentDelivery {
  id: string;
  kind: 'incident';
  at: number;
  incidentId: number;
  bossId: string;
  /** 贡献名次，从 1 开始。 */
  rank: number;
  /** 一共拿到的（参与奖加名次奖）。 */
  blocks: BlockBundle;
  points: number;
}

/** 按编号找 Boss；找不到抛错（数据库里存的编号不在名单里，说明配置被改坏了）。 */
export function findIncidentBoss(id: string): IncidentBossDef {
  const boss = incidentBosses.find((item) => item.id === id);
  if (boss === undefined) {
    throw new Error(`找不到线上事故的 Boss：${id}`);
  }
  return boss;
}

/** 第 n 次事故（从 0 数）轮到哪只 Boss：按名单顺序轮流。 */
export function bossForIndex(index: number): IncidentBossDef {
  const count = incidentBosses.length;
  return incidentBosses[((index % count) + count) % count];
}

/** Boss 一场里的出场参数：同一只的 lives 条命，第一条命先上，倒下了下一条命顶上。 */
export function bossSpecs(boss: IncidentBossDef, traits: Traits): WildSpec[] {
  return Array.from({ length: incidentConfig.lives }, () => ({
    creatureId: boss.creatureId,
    level: boss.level,
    stage: boss.stage,
    traits,
  }));
}

/** 一条命的体力（不算作息的时段加成）。 */
export function lifeHp(boss: IncidentBossDef, traits: Traits): number {
  return calcStats(boss.creatureId, boss.level, boss.stage, traits).hp;
}

/** 血条多长：一条命的体力 × livesPerPlayer × 参与人数（不少于 minPlayers）。 */
export function incidentMaxHp(boss: IncidentBossDef, traits: Traits, players: number): number {
  const counted = Math.max(incidentConfig.minPlayers, players);
  return lifeHp(boss, traits) * incidentConfig.livesPerPlayer * counted;
}

/** 打一场的结果：回放记录和这一场打掉了 Boss 多少体力（不小于 0）。 */
export interface IncidentFight {
  record: PvpRecord;
  damage: number;
}

/**
 * 出战一次：我方队伍（1–3 只，AI 代打）对 Boss 的 lives 条命，和异步 PvP 一样一直打到一方全倒或到回合上限。
 * 打掉的体力 = 开战时 Boss 所有命的体力之和 − 打完时还剩的（在场那条命 + 没上场的）。Boss 回血回得比挨打多时算 0。
 */
export function fightIncident(
  team: PvpEntrant[],
  boss: IncidentBossDef,
  traits: Traits,
  now: number,
  rng: Rng,
): IncidentFight {
  const skills = defaultLoadout(boss.creatureId, boss.level, traits);
  const lives: PvpEntrant[] = bossSpecs(boss, traits).map((spec, index) => ({
    member: {
      uid: `incident-${index}`,
      creatureId: spec.creatureId,
      level: spec.level,
      stage: boss.stage,
      traits,
      skills,
    },
    shiny: false,
  }));
  const { record, final } = runPvp(team, lives, now, rng);
  const total = record.defender.reduce((sum, view) => sum + view.maxHp, 0);
  const left =
    Math.max(0, final.wild.hp) + final.wildBench.reduce((sum, f) => sum + Math.max(0, f.hp), 0);
  return { record, damage: Math.max(0, total - left) };
}

/** 第 rank 名（从 1 开始）一共拿到的奖励：参与奖，加上前几名的名次奖。 */
export function rewardForRank(rank: number): { blocks: BlockBundle; points: number } {
  const { participant, top } = incidentConfig.rewards;
  const extra = rank >= 1 && rank <= top.length ? top[rank - 1] : null;
  const blocks: BlockBundle = { ...participant.blocks };
  if (extra !== null) {
    for (const [id, amount] of Object.entries(extra.blocks) as [keyof BlockBundle, number][]) {
      blocks[id] = (blocks[id] ?? 0) + amount;
    }
  }
  return { blocks, points: participant.points + (extra?.points ?? 0) };
}

/**
 * 应用线上事故的交付单：加捕获块和复用点，写一条日志「incident: P0 生产环境起火 解决了，第 2 名」，记下单号。
 * 已经应用过的（单号在 appliedDeliveries 里）由调用方（applyDelivery）先挡掉。
 */
export function applyIncidentDelivery(save: SaveV10, delivery: IncidentDelivery, now: number): SaveV10 {
  const title = incidentTitleOf(delivery.bossId);
  const entry: LogEntry = {
    at: now,
    text: `incident: ${title} 解决了，贡献第 ${delivery.rank} 名`,
    tone: 'ok',
  };
  return {
    ...save,
    supplies: {
      ...save.supplies,
      blocks: addBundle(save.supplies.blocks, delivery.blocks),
      points: save.supplies.points + delivery.points,
    },
    log: [entry, ...save.log].slice(0, LOG_LIMIT),
    appliedDeliveries: [...save.appliedDeliveries, delivery.id].slice(-APPLIED_DELIVERY_LIMIT),
  };
}

/** 事故的名字；名单里找不到（配置改过）时退回编号。 */
export function incidentTitleOf(bossId: string): string {
  return incidentBosses.find((item) => item.id === bossId)?.title ?? bossId;
}
