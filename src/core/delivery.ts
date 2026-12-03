/**
 * 交付单（C4，S16、S24–S26；C6，S34）：服务器往收件箱投的「拿走哪只、得到哪只」，由前端照单应用到存档。
 * 纯函数：时间和随机数由调用方传入；服务器从不改存档，所有存档变化都在这里完成。
 */
import { locations } from '../data/locations';
import type { BlockBundle } from '../data/supply-config';
import type { LocationId } from '../data/types';
import { appendEvolution, evolutionTarget, evolve } from './growth';
import { applyIncidentDelivery, type IncidentDelivery } from './incident';
import { applyDutyDelivery, type DutyDelivery } from './duty';
import { applyIterationDelivery, type IterationDelivery } from './iteration';
import { makeId, rollTraits, type Traits } from './individual';
import type { Rng } from './rng';
import {
  addBundle,
  addCaught,
  APPLIED_DELIVERY_LIMIT,
  appendEvent,
  LOG_LIMIT,
  markCaught,
  recordBestStage,
  type Individual,
  type LogEntry,
  type SaveEvent,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { skillFieldsOf } from './stats';
import { TEAM_SIZE } from './team';
import { endEncounter, locationOfEncounter } from './world';

/** 服务器投递的交换交付单（S16、S24）。 */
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

/**
 * 协作捕捉的交付单（C6，S34）：成功后服务器给发起人和帮忙的人各一张，两张都按「抓到」处理。
 */
export interface CoopDelivery {
  id: string;
  kind: 'coop';
  at: number;
  creatureId: string;
  level: number;
  shiny: boolean;
  location: LocationId;
  /** 发起人那张带遭遇里的个体差异；帮忙的人那张为 null，由自己的浏览器 rollTraits。 */
  traits: Traits | null;
  /** 发起人那张带遭遇 id：应用时如果世界里这个遭遇还在，就按「抓到」结束它。帮忙的人那张为 null。 */
  encounterId: string | null;
  /** 对方的用户名。 */
  partner: string;
}

/** 评审台（Code Review，v0.6）的奖励交付单。 */
export interface ReviewDelivery {
  id: string;
  kind: 'review';
  at: number;
  prTitle: string;
  allPassedBonus: boolean;
  blocks: BlockBundle;
  points: number;
}

/** 压测演练场（Stress Test，v0.6）的结算交付单。 */
export interface StressDelivery {
  id: string;
  kind: 'stress';
  at: number;
  runId: number;
  waves: number;
  qps: number;
  milestones: number[];
  blocks: BlockBundle;
  points: number;
}

/** 收件箱里的任意一张交付单。线上事故的那种定义在 incident.ts，迭代奖励的在 iteration.ts，值班的在 duty.ts。 */
export type Delivery =
  | TradeDelivery
  | CoopDelivery
  | IncidentDelivery
  | IterationDelivery
  | DutyDelivery
  | ReviewDelivery
  | StressDelivery;

export interface DeliveryOutcome {
  save: SaveV10;
  /** 这张单本身（提示文案按它区分交换、协作和线上事故）。 */
  delivery: Delivery;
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
 * 2. 交换（C4）走 applyTrade，协作捕捉（C6）走 applyCoop，线上事故走 applyIncidentDelivery。都会把 id 记进 appliedDeliveries（只留最近 200 个）。
 */
export function applyDelivery(
  save: SaveV10,
  delivery: Delivery,
  now: number,
  rng: Rng,
): DeliveryOutcome {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return { save, delivery, evolved: null, received: null, applied: false };
  }
  if (delivery.kind === 'incident') {
    // 线上事故的奖励：只加捕获块和复用点，不涉及精灵
    return {
      save: applyIncidentDelivery(save, delivery, now),
      delivery,
      evolved: null,
      received: null,
      applied: true,
    };
  }
  if (delivery.kind === 'iteration') {
    // 迭代发版奖励：同样只加捕获块和复用点
    return {
      save: applyIterationDelivery(save, delivery, now),
      delivery,
      evolved: null,
      received: null,
      applied: true,
    };
  }
  if (delivery.kind === 'duty') {
    // 值班结算奖励：同样只加捕获块和复用点
    return {
      save: applyDutyDelivery(save, delivery, now),
      delivery,
      evolved: null,
      received: null,
      applied: true,
    };
  }
  if (delivery.kind === 'review') {
    return {
      save: applyReviewDelivery(save, delivery, now),
      delivery,
      evolved: null,
      received: null,
      applied: true,
    };
  }
  if (delivery.kind === 'stress') {
    return {
      save: applyStressDelivery(save, delivery, now),
      delivery,
      evolved: null,
      received: null,
      applied: true,
    };
  }
  return delivery.kind === 'coop'
    ? applyCoop(save, delivery, now, rng)
    : applyTrade(save, delivery, now, rng);
}

function applyReviewDelivery(save: SaveV10, delivery: ReviewDelivery, now: number): SaveV10 {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return save;
  }
  const entry: LogEntry = {
    at: now,
    text: `review: 审过「${delivery.prTitle}」 +${delivery.points} 复用点`,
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

function applyStressDelivery(save: SaveV10, delivery: StressDelivery, now: number): SaveV10 {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return save;
  }
  const entry: LogEntry = {
    at: now,
    text: `stress: 压测扛住 ${delivery.qps} QPS（${delivery.waves} 波）`,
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

/**
 * 交换的交付单（S24–S26）：
 * 1. 从收藏、出战队伍、防守队里去掉 remove（找不到就跳过这一步）。
 * 2. 得到的个体：reviewed = true，received = { from, at }；uid 和收藏里已有的重复时（理论上不会）重新生成——用 makeId(rng)。
 *    等级够且满足 Code Review 条件（evolutionTarget(个体, null) 不为 null）→ 当场 evolve，并照战斗进化的写法记 evolved 事件和日志。
 * 3. 加进收藏（不写 caught 事件：S25 换来的不算抓到）；出战队伍不满 3 只时加进出战队伍末尾；图鉴记为遇到和已捕获，更新 bestStage（进化了的话进化前后都记）。
 * 4. 日志一条：`traded: {名} ← {from}`，tone ok。
 * 5. appliedDeliveries 追加 id，只留最近 200 个。
 */
function applyTrade(save: SaveV10, delivery: TradeDelivery, now: number, rng: Rng): DeliveryOutcome {
  // 拿走的那只：收藏、出战队伍、防守队里都去掉
  const gone = delivery.remove;
  const collection = save.collection.filter((item) => item.uid !== gone);
  const team = save.team.filter((uid) => uid !== gone);
  const defense = save.defense.filter((uid) => uid !== gone);

  // 得到的那只：标记 Code Review 和来源；uid 撞了就重新生成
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

  // 加进收藏；队伍不满时加到队尾；图鉴记为遇到和已捕获（不写 caught 事件）
  let next: SaveV10 = {
    ...save,
    collection: [...collection, incoming],
    team: team.length < TEAM_SIZE ? [...team, incoming.uid] : team,
    defense,
  };
  next = recordBestStage(markCaught(next, fromId), fromId, incoming.stage);
  if (target !== null) {
    next = appendEvolution(next, incoming, fromId, target, now);
  }

  // 日志和已应用的交付单编号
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
    delivery,
    evolved: target === null ? null : { uid: incoming.uid, from: fromId, to: target },
    received: incoming,
    applied: true,
  };
}

/**
 * 协作捕捉的交付单（C6，S34）：得到的那只按「抓到」处理，和 attempt 抓到时一样：
 * 加进收藏、写图鉴（seen、caught、bestStage）、队伍不满时上阵；写一条 caught 事件和日志 `caught: {名} @{地点}（和 {partner} 一起）`。
 * 个体是新抓到的：alpha、reviewed: false、没有 received（不是交换来的，不做 Code Review 进化）。
 * 个体差异：带着的就用它（发起人那张）；为 null 的（帮忙的人那张）用自己的随机数生成。
 * encounterId 对得上世界里某个地点的当前遭遇时，那个遭遇按 caught 结束，该地点开始下一轮倒计时（S34）。
 */
function applyCoop(save: SaveV10, delivery: CoopDelivery, now: number, rng: Rng): DeliveryOutcome {
  const traits = delivery.traits ?? rollTraits(rng);
  let uid = makeId(rng);
  while (save.collection.some((item) => item.uid === uid)) {
    uid = makeId(rng);
  }
  const fields = skillFieldsOf(delivery.creatureId, delivery.level, traits);
  // TODO(规则待定): 捕捉时间用应用这张交付单的时刻（游戏时钟），和 attempt 抓到时一样；文档没写要不要用服务器投递的时间（delivery.at）。
  const incoming: Individual = {
    uid,
    creatureId: delivery.creatureId,
    level: delivery.level,
    exp: 0,
    stage: 'alpha',
    traits,
    shiny: delivery.shiny,
    caughtAt: now,
    location: delivery.location,
    reviewed: false,
    learned: fields.learned,
    loadout: fields.loadout,
  };

  const added = addCaught(save, incoming);
  // 遭遇还在（编号对得上）就按抓到结束；对不上（已经离开、被替换）就只加进收藏。
  // TODO(规则待定): 文档没写发起人已经放走、或者遭遇过了 60 分钟离开之后，帮忙成功还算不算数；这里照样给发起人一只。
  const encounterAt =
    delivery.encounterId === null ? null : locationOfEncounter(save.world, delivery.encounterId);
  const world =
    encounterAt === null
      ? added.world
      : endEncounter(added.world, encounterAt, now, 'caught', rng).world;

  const event: SaveEvent = {
    at: now,
    type: 'caught',
    creatureId: delivery.creatureId,
    uid,
    shiny: delivery.shiny,
    location: delivery.location,
  };
  const entry: LogEntry = {
    at: now,
    text: `caught: ${findCreature(delivery.creatureId).name} @${locations[delivery.location].name}（和 ${delivery.partner} 一起）`,
    tone: 'ok',
  };
  const next: SaveV10 = {
    ...appendEvent({ ...added, world }, event),
    log: [entry, ...added.log].slice(0, LOG_LIMIT),
    appliedDeliveries: [...save.appliedDeliveries, delivery.id].slice(-APPLIED_DELIVERY_LIMIT),
  };

  return { save: next, delivery, evolved: null, received: incoming, applied: true };
}
