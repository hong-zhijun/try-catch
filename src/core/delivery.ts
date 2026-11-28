/**
 * 交付单（C4，S16、S24–S26）：服务器往收件箱投的「拿走哪只、得到哪只」，由前端照单应用到存档。
 * 纯函数：时间和随机数由调用方传入；服务器从不改存档，所有存档变化都在这里完成。
 */
import { makeId } from './individual';
import { appendEvolution, evolutionTarget, evolve } from './growth';
import type { Rng } from './rng';
import {
  APPLIED_DELIVERY_LIMIT,
  LOG_LIMIT,
  markCaught,
  recordBestStage,
  type Individual,
  type LogEntry,
  type SaveV6,
} from './save';
import { findCreature } from './spawn';
import { TEAM_SIZE } from './team';

/** 服务器投递的交付单（S16）。C4 只有交换一种。 */
export interface TradeDelivery {
  id: string;
  kind: 'trade';
  at: number;
  /** 拿走的个体 uid。 */
  remove: string;
  /** 得到的个体（对方云端存档里的最新数据）。 */
  add: Individual;
  /** 对方的用户名。 */
  from: string;
}

export interface DeliveryOutcome {
  save: SaveV6;
  /** 得到的个体当场进化了（S27）：进化前后的编号，界面弹进化演出。 */
  evolved: { uid: string; from: string; to: string } | null;
  /** 实际得到的个体（进化后的），界面写 Toast 用。applied 为 false 时为 null。 */
  received: Individual | null;
  /** 这张单之前已经应用过，存档没变。 */
  applied: boolean;
}

/**
 * 应用一张交付单：
 * 1. id 已在 appliedDeliveries 里 → 原样返回，applied: false。
 * 2. 从收藏、出战队伍、防守队里去掉 remove（找不到就跳过这一步）。
 * 3. 得到的个体：reviewed = true，received = { from, at }；uid 和收藏里已有的重复时（理论上不会）重新生成——用 makeId(rng)。
 *    等级够且满足 Code Review 条件（evolutionTarget(个体, null) 不为 null）→ 当场 evolve，并照战斗进化的写法记 evolved 事件和日志。
 * 4. 加进收藏（不写 caught 事件：S25 换来的不算抓到）；出战队伍不满 3 只时加进出战队伍末尾；图鉴记为遇到和已捕获，更新 bestStage（进化了的话进化前后都记）。
 * 5. 日志一条：`traded: {名} ← {from}`，tone ok。
 * 6. appliedDeliveries 追加 id，只留最近 200 个。
 */
export function applyDelivery(
  save: SaveV6,
  delivery: TradeDelivery,
  now: number,
  rng: Rng,
): DeliveryOutcome {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return { save, evolved: null, received: null, applied: false };
  }

  // 2. 拿走的那只：收藏、出战队伍、防守队里都去掉
  const gone = delivery.remove;
  const collection = save.collection.filter((item) => item.uid !== gone);
  const team = save.team.filter((uid) => uid !== gone);
  const defense = save.defense.filter((uid) => uid !== gone);

  // 3. 得到的那只：标记 Code Review 和来源；uid 撞了就重新生成
  let incoming: Individual = {
    ...delivery.add,
    reviewed: true,
    received: { from: delivery.from, at: now },
  };
  if (collection.some((item) => item.uid === incoming.uid)) {
    incoming = { ...incoming, uid: makeId(rng) };
  }
  const fromId = incoming.creatureId;
  const target = evolutionTarget(incoming, null);
  if (target !== null) {
    incoming = evolve(incoming, target);
  }

  // 4. 加进收藏；队伍不满时加到队尾；图鉴记为遇到和已捕获（不写 caught 事件）
  let next: SaveV6 = {
    ...save,
    collection: [...collection, incoming],
    team: team.length < TEAM_SIZE ? [...team, incoming.uid] : team,
    defense,
  };
  next = recordBestStage(markCaught(next, fromId), fromId, incoming.stage);
  if (target !== null) {
    next = appendEvolution(next, incoming, fromId, target, now);
  }

  // 5、6. 日志和已应用的交付单编号
  const entry: LogEntry = {
    at: now,
    text: `traded: ${findCreature(incoming.creatureId).name} ← ${delivery.from}`,
    tone: 'ok',
  };
  next = {
    ...next,
    log: [entry, ...next.log].slice(0, LOG_LIMIT),
    appliedDeliveries: [...save.appliedDeliveries, delivery.id].slice(-APPLIED_DELIVERY_LIMIT),
  };

  return {
    save: next,
    evolved: target === null ? null : { uid: incoming.uid, from: fromId, to: target },
    received: incoming,
    applied: true,
  };
}
