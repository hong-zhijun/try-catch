/**
 * 派遣打工（docs/11-dispatch-decisions.md）：工单、派人、收工结算、称号、组合彩蛋和随机事件。
 * 纯逻辑：时间由参数 now 传入，随机只通过 rng 取得；数字和文案在 src/data/dispatch.ts。
 * 「打工中」（W15）：workingUids 给出所有进行中工单的个体，队伍、归档、合并、交换的选人都用它。
 * 经验不在这里加：settleJob 只给出 rewards，由状态层交给 applyBattleGrowth（W19）。
 */
import type { CatchBlockId } from '../data/catch-blocks';
import {
  dispatchCombos,
  dispatchConfig,
  dispatchEvents,
  dispatchTemplates,
  dispatchTitles,
  type ComboDef,
  type DispatchDifficulty,
  type DispatchDrop,
  type DispatchEffect,
  type EventDef,
  type TicketTemplate,
  type TitleDef,
  type TitleLine,
} from '../data/dispatch';
import { families } from '../data/families';
import { rarities } from '../data/rarities';
import { stageConfig } from '../data/stage-config';
import type { BlockBundle } from '../data/supply-config';
import { editors, indentLabels, scheduleLabels, type Indent, type Schedule } from '../data/traits';
import type { FamilyId, RarityId } from '../data/types';
import { makeId, rollTraits } from './individual';
import type { Rng } from './rng';
import {
  addBundle,
  addToCollection,
  LOG_LIMIT,
  type Individual,
  type LogEntry,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { expToNext } from './stats';
import { gameDay } from './supply';

const HOUR_MS = 3_600_000;
const DIFFICULTIES: readonly DispatchDifficulty[] = ['easy', 'normal', 'hard'];
const FAMILY_IDS = Object.keys(families) as FamilyId[];
const SCHEDULES = Object.keys(scheduleLabels) as Schedule[];
const INDENTS = Object.keys(indentLabels) as Indent[];

/** 个体特点要求的一个选项（W10 ④）。 */
export type TraitReq = { schedule: Schedule } | { indent: Indent } | { editor: string };

/** 派人的一条要求（W10）。 */
export type Requirement =
  | { kind: 'family'; family: FamilyId; count: number }
  | { kind: 'level'; level: number }
  | { kind: 'rarity'; rarity: RarityId }
  | { kind: 'trait'; trait: TraitReq };

/** 工单（W9）：模板、人数、等级要求和要求清单。id 是随机的，同一天的工单之间不会重复。 */
export interface Ticket {
  id: string;
  templateId: string;
  difficulty: DispatchDifficulty;
  slots: number;
  /** 等级要求（W11）：全员要到这个等级。 */
  level: number;
  reqs: Requirement[];
}

/** 进行中的工单（W3、W16）：派出去的几只、派出时间、到点时间，以及派出时记下的成功率。 */
export interface Job {
  ticket: Ticket;
  uids: string[];
  startedAt: number;
  endsAt: number;
  chance: number;
}

/** 工单相关的存档（W40）。found 是已经发现过的组合编号（W26）。 */
export interface DispatchState {
  /** 工单是哪一天抽的（gameDay），没抽过为 null。 */
  dayKey: number | null;
  /** 今天还没接的工单。 */
  board: Ticket[];
  /** 进行中的工单，最多 maxJobs 个。 */
  jobs: Job[];
  /** 已经发现的组合编号。 */
  found: string[];
}

/** 每只精灵的打工经历（W28）。叫回来不算。 */
export interface WorkRecord {
  /** 收工次数。 */
  shifts: number;
  /** 通宵次数（难单收工）。 */
  overnight: number;
  /** 救火次数（碰上标了「事故」的事件或组合）。 */
  incidents: number;
  /** 没干成次数。 */
  failed: number;
  /** 组合次数（这只参与触发过组合）。 */
  combos: number;
}

/** 带回来的一样东西（W21）。精灵带回来时给出新个体的 uid 和编号。 */
export type Brought =
  | { kind: 'block'; block: CatchBlockId; count: number }
  | { kind: 'points'; count: number }
  | { kind: 'creature'; uid: string; creatureId: string };

/** 收工结算的报告（W36）：界面写结果弹窗用，状态层用 rewards 给经验。 */
export interface SettleReport {
  ticketId: string;
  name: string;
  difficulty: DispatchDifficulty;
  uids: string[];
  success: boolean;
  /** 复用点：干成是奖励，没干成是辛苦费。 */
  points: number;
  /** 工作日志几行（W27），{name} 已替换。 */
  journal: string[];
  /** 触发的组合（W23）：编号、名字和是不是第一次发现（W26）。 */
  combo: { id: string; name: string; first: boolean } | null;
  /** 碰上的随机事件编号（W24）。 */
  event: string | null;
  /** 带回来的东西（W21、W25）。 */
  brought: Brought[];
  /** 这次新长出的称号（W29、W32）。 */
  titles: { uid: string; title: TitleDef }[];
  /** 每只该得的经验（W19），交给 applyBattleGrowth。没干成为空。 */
  rewards: { uid: string; exp: number }[];
}

/** 所有称号可能用到的个体差异选项（W10 ④）：早起夜猫、空格 Tab、编辑器六选一。 */
const TRAIT_OPTIONS: TraitReq[] = [
  ...SCHEDULES.map((schedule) => ({ schedule })),
  ...INDENTS.map((indent) => ({ indent })),
  ...editors.map((editor) => ({ editor })),
];

const ZERO_WORK: WorkRecord = { shifts: 0, overnight: 0, incidents: 0, failed: 0, combos: 0 };

/** 参考等级（W11）：收藏里最高的等级，至少按 refLevelFloor 算。 */
export function refLevel(save: SaveV10): number {
  return Math.max(dispatchConfig.refLevelFloor, ...save.collection.map((item) => item.level));
}

/**
 * 抽今天的 4 张工单（W9–W11）：简单 2 张（不同的模板）、普通 1 张、难 1 张。
 * 只抽，不写存档；要写进存档用 ensureBoard。
 */
export function rollBoard(save: SaveV10, rng: Rng): Ticket[] {
  const ref = refLevel(save);
  const picks: TicketTemplate[] = [];
  for (const difficulty of DIFFICULTIES) {
    const pool = dispatchTemplates.filter((item) => item.difficulty === difficulty);
    picks.push(...pickDistinct(pool, dispatchConfig.ticketsPerDay[difficulty], rng));
  }
  return picks.map((template) => {
    const level = Math.max(1, Math.round(ref * dispatchConfig.levelRatio[template.difficulty]));
    return {
      id: makeId(rng),
      templateId: template.id,
      difficulty: template.difficulty,
      slots: template.slots,
      level,
      reqs: reqsOf(template, level, rng),
    };
  });
}

/**
 * 保证今天有工单（W1、W14）：dayKey 不是今天时重新抽并记下今天；已经是今天、或者时钟拨回到 dayKey 之前时，
 * 原样返回同一个对象（不触发上传）。没接的旧工单随之作废，进行中的不受影响。
 */
export function ensureBoard(save: SaveV10, now: number, rng: Rng): SaveV10 {
  const today = gameDay(now);
  const { dayKey } = save.dispatch;
  if (dayKey === today || (dayKey !== null && today < dayKey)) {
    return save;
  }
  return {
    ...save,
    dispatch: { ...save.dispatch, dayKey: today, board: rollBoard(save, rng) },
  };
}

/** 从 items 里不放回地抽 count 个。 */
function pickDistinct<T>(items: readonly T[], count: number, rng: Rng): T[] {
  const pool = [...items];
  const out: T[] = [];
  for (let i = 0; i < count; i++) {
    const [picked] = pool.splice(rng.int(0, pool.length - 1), 1);
    out.push(picked);
  }
  return out;
}

/** 一张工单的要求清单（W10）：族群、等级，难单加稀有度，普通一半概率、难单一定有个体特点。 */
function reqsOf(template: TicketTemplate, level: number, rng: Rng): Requirement[] {
  const reqs: Requirement[] = [];
  for (const family of FAMILY_IDS) {
    const count = template.families[family];
    if (count !== undefined && count > 0) {
      reqs.push({ kind: 'family', family, count });
    }
  }
  reqs.push({ kind: 'level', level });
  if (template.difficulty === 'hard') {
    reqs.push({ kind: 'rarity', rarity: dispatchConfig.hardRarity });
  }
  if (rng.chance(dispatchConfig.traitChance[template.difficulty])) {
    reqs.push({ kind: 'trait', trait: rng.pick(TRAIT_OPTIONS) });
  }
  return reqs;
}

/** 工单对应的模板（名字在模板里）。模板编号不在配置里只可能是代码或存档有问题，直接抛错。 */
export function templateOf(ticket: Ticket): TicketTemplate {
  const template = dispatchTemplates.find((item) => item.id === ticket.templateId);
  if (template === undefined) {
    throw new RangeError(`没有工单模板 ${ticket.templateId}`);
  }
  return template;
}

/** 一只精灵的图鉴信息（族群、稀有度、special）。 */
function creatureOf(ind: Individual) {
  return findCreature(ind.creatureId);
}

/** 个体的特点是不是满足这一项（W10 ④）。 */
function traitMatches(ind: Individual, trait: TraitReq): boolean {
  if ('schedule' in trait) {
    return ind.traits.schedule === trait.schedule;
  }
  if ('indent' in trait) {
    return ind.traits.indent === trait.indent;
  }
  return ind.traits.editor === trait.editor;
}

/**
 * 这一条要求满不满足（W10）：族群按人数够不够，等级要全员够，稀有度要至少一只够，特点要至少一只有。
 */
export function reqMet(req: Requirement, members: readonly Individual[]): boolean {
  switch (req.kind) {
    case 'family':
      return members.filter((ind) => creatureOf(ind).family === req.family).length >= req.count;
    case 'level':
      return members.every((ind) => ind.level >= req.level);
    case 'rarity':
      return members.some(
        (ind) => rarities[creatureOf(ind).rarity].order >= rarities[req.rarity].order,
      );
    case 'trait':
      return members.some((ind) => traitMatches(ind, req.trait));
  }
}

/** 这一只的称号给的成功率加成（W29、W30）：只算 success，难单才有的只在难单算。 */
function successBonusOf(ind: Individual, difficulty: DispatchDifficulty): number {
  return titlesOf(ind).reduce((sum, title) => {
    const { success, when } = title.bonus;
    if (success === undefined) {
      return sum;
    }
    if (when !== undefined && !(when === 'hard' && difficulty === 'hard')) {
      return sum;
    }
    return sum + success;
  }, 0);
}

/**
 * 派出去时的成功率（W13、W16）：95% − 20% × 没满足的条数，最低 30%；再加这几只的称号加成；最高 95%。
 */
export function chanceOf(ticket: Ticket, members: readonly Individual[]): number {
  const { success } = dispatchConfig;
  const unmet = ticket.reqs.filter((req) => !reqMet(req, members)).length;
  const base = Math.max(success.min, success.base - success.perUnmet * unmet);
  const bonus = members.reduce((sum, ind) => sum + successBonusOf(ind, ticket.difficulty), 0);
  return Math.min(success.max, base + bonus);
}

/** 这些个体的编号（进行中的工单派出去的几只）：按 uid 找，找不到抛错。 */
function crewOf(save: SaveV10, uids: readonly string[]): Individual[] {
  return uids.map((uid) => {
    const ind = save.collection.find((item) => item.uid === uid);
    if (ind === undefined) {
      throw new Error('派出去的精灵已经不在收藏里，只能叫回来');
    }
    return ind;
  });
}

/** 所有进行中工单派出去的个体 uid（W15：打工中）。队伍、归档、合并、交换都用它。 */
export function workingUids(save: SaveV10): string[] {
  return save.dispatch.jobs.flatMap((job) => job.uids);
}

/**
 * 派人去这张工单能不能开始（W4、W12、W15、W34）：返回原因（界面直接显示），能派返回 null。
 * 依次检查：工单在今天的名单里、手上不满 maxJobs 张、人数正好派满、不重复、都在收藏里、
 * 不在出战队伍、防守队、交换中（locked）、打工中。
 * TODO(规则待定): 「人数不对」「这张工单不在今天的名单里」等原因的文字是临时写的（文档只给了「手上活满了」），P2 界面定稿时统一改。
 */
export function dispatchBlockedReason(
  save: SaveV10,
  ticketId: string,
  uids: readonly string[],
  locked: readonly string[],
): string | null {
  const ticket = save.dispatch.board.find((item) => item.id === ticketId);
  if (ticket === undefined) {
    return '这张工单不在今天的名单里';
  }
  if (save.dispatch.jobs.length >= dispatchConfig.maxJobs) {
    return '手上活满了';
  }
  if (uids.length !== ticket.slots) {
    return `人数不对，要派 ${ticket.slots} 只`;
  }
  if (new Set(uids).size !== uids.length) {
    return '重复选了同一只';
  }
  const working = workingUids(save);
  for (const uid of uids) {
    if (!save.collection.some((item) => item.uid === uid)) {
      return '收藏里没有这只';
    }
    if (save.team.includes(uid)) {
      return '在出战队伍里';
    }
    if (save.defense.includes(uid)) {
      return '在防守队里';
    }
    if (locked.includes(uid)) {
      return '交换中';
    }
    if (working.includes(uid)) {
      return '打工中';
    }
  }
  return null;
}

/**
 * 派出去（W3、W16）：工单从 board 移到 jobs，记下派出时的成功率和到点时间，写一条日志（W38）。
 * 不能派（dispatchBlockedReason 不为 null）时抛错。
 */
export function startDispatch(
  save: SaveV10,
  ticketId: string,
  uids: readonly string[],
  now: number,
  locked: readonly string[],
): SaveV10 {
  const reason = dispatchBlockedReason(save, ticketId, uids, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const ticket = save.dispatch.board.find((item) => item.id === ticketId);
  if (ticket === undefined) {
    throw new Error('这张工单不在今天的名单里');
  }
  const members = crewOf(save, uids);
  const chance = chanceOf(ticket, members);
  const job: Job = {
    ticket,
    uids: [...uids],
    startedAt: now,
    endsAt: now + dispatchConfig.hours[ticket.difficulty] * HOUR_MS,
    chance,
  };
  const next: SaveV10 = {
    ...save,
    dispatch: {
      ...save.dispatch,
      board: save.dispatch.board.filter((item) => item.id !== ticketId),
      jobs: [...save.dispatch.jobs, job],
    },
  };
  return withLog(next, {
    at: now,
    text: fill(dispatchConfig.text.logStart, {
      members: names(members),
      ticket: templateOf(ticket).name,
      chance: String(Math.round(chance * 100)),
    }),
    tone: 'plain',
  });
}

/**
 * 叫回来（W17）：进行中的工单什么都不给、不算打工次数，这张工单作废。写一条日志。
 * 找不到时抛错。
 */
export function recallJob(save: SaveV10, ticketId: string, now: number): SaveV10 {
  const job = save.dispatch.jobs.find((item) => item.ticket.id === ticketId);
  if (job === undefined) {
    throw new Error('这张工单不在进行中');
  }
  const next: SaveV10 = {
    ...save,
    dispatch: {
      ...save.dispatch,
      jobs: save.dispatch.jobs.filter((item) => item.ticket.id !== ticketId),
    },
  };
  return withLog(next, {
    at: now,
    text: fill(dispatchConfig.text.logRecall, { ticket: templateOf(job.ticket).name }),
    tone: 'plain',
  });
}

/** 事件或组合里的倍率：干成与否、组合、称号等情况下的条件。 */
interface TitleContext {
  hard: boolean;
  fail: boolean;
  combo: boolean;
}

/**
 * 称号的复用点倍率（W30）：同一种（hard / fail / combo）取最高的一个，不同种相乘。
 * 没有符合条件的称号时为 1。
 * TODO(规则待定): 「同一种倍率」按 hard / fail / combo 三种分；文档只写了「同一种取最高」，三种之间是相乘还是取最高没写，这里相乘。
 */
function titleMultiplierOf(crew: readonly Individual[], ctx: TitleContext): number {
  const best = new Map<'hard' | 'fail' | 'combo', number>();
  for (const ind of crew) {
    for (const title of titlesOf(ind)) {
      const { points, when } = title.bonus;
      if (points === undefined || when === undefined || !appliesTo(when, ctx)) {
        continue;
      }
      best.set(when, Math.max(best.get(when) ?? 1, points));
    }
  }
  return [...best.values()].reduce((product, value) => product * value, 1);
}

function appliesTo(when: 'hard' | 'fail' | 'combo', ctx: TitleContext): boolean {
  if (when === 'hard') return ctx.hard;
  if (when === 'fail') return ctx.fail;
  return ctx.combo;
}

/**
 * 找组合（W23）：按配置顺序，第一个凑齐的组合。凑齐要求每一项都由派出去的不同的一只满足。
 * 返回组合和真正凑成组合的那几只；凑不齐返回 null。
 */
function findCombo(crew: readonly Individual[]): { combo: ComboDef; matched: Individual[] } | null {
  for (const combo of dispatchCombos) {
    const matched = matchSlots(combo.members, crew);
    if (matched !== null) {
      return { combo, matched };
    }
  }
  return null;
}

/** 给每一项挑一只不重复的个体（回溯）。凑不齐返回 null。 */
function matchSlots(slots: readonly (readonly string[])[], crew: readonly Individual[]): Individual[] | null {
  const used = new Set<number>();
  const picked: Individual[] = [];
  const assign = (index: number): boolean => {
    if (index === slots.length) {
      return true;
    }
    for (let k = 0; k < crew.length; k++) {
      if (used.has(k) || !slots[index].includes(crew[k].creatureId)) {
        continue;
      }
      used.add(k);
      picked.push(crew[k]);
      if (assign(index + 1)) {
        return true;
      }
      used.delete(k);
      picked.pop();
    }
    return false;
  };
  return assign(0) ? picked : null;
}

/**
 * 掷随机事件（W24）：先掷 eventChance；中了就从能抽的事件里按权重抽一个。
 * when: success 的只在干成（掷骰之后的结果）时进抽签，hard 只在难单。
 */
function rollEvent(success: boolean, difficulty: DispatchDifficulty, rng: Rng): EventDef | null {
  if (!rng.chance(dispatchConfig.eventChance)) {
    return null;
  }
  const pool = dispatchEvents.filter(
    (item) =>
      item.when === undefined ||
      (item.when === 'success' && success) ||
      (item.when === 'hard' && difficulty === 'hard'),
  );
  return pool.length === 0 ? null : pickWeighted(pool, (item) => item.weight, rng);
}

/** 按权重抽一项（权重和为 0 时取最后一项，调用方保证非空）。 */
function pickWeighted<T>(items: readonly T[], weightOf: (item: T) => number, rng: Rng): T {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let roll = rng.next() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll < 0) {
      return item;
    }
  }
  return items[items.length - 1];
}

/** 每只该得多少经验（W19、W22）：升到下一级所需的比例，乘事件和组合的倍率，向下取整；到上限的为 0。 */
function expFor(ind: Individual, difficulty: DispatchDifficulty, multiplier: number): number {
  const next = expToNext(ind.level, stageConfig.levelCap[ind.stage]);
  if (!Number.isFinite(next)) {
    return 0;
  }
  return Math.floor(next * dispatchConfig.expRatio[difficulty] * multiplier + 1e-9);
}

/** 带回来的精灵可以挑哪些（W21）：图鉴里抓到过、稀有度不高于上限、没有 special。 */
function creatureDropCandidates(save: SaveV10): string[] {
  const max = rarities[dispatchConfig.creatureRarityMax].order;
  return save.dex.caught.filter((id) => {
    const creature = findCreature(id);
    return creature.special === undefined && rarities[creature.rarity].order <= max;
  });
}

function addPoints(save: SaveV10, count: number): SaveV10 {
  return { ...save, supplies: { ...save.supplies, points: save.supplies.points + count } };
}

/**
 * 给一样东西（W21）：捕获块进数量表、复用点加上、精灵挑一只抓到过的新建个体（location 为 dispatch，
 * 用 addToCollection，不写 caught 事件）。没有可以挑的精灵时换成复用点（W21）。
 */
function giveDrop(
  save: SaveV10,
  drop: DispatchDrop,
  level: number,
  now: number,
  rng: Rng,
): { save: SaveV10; brought: Brought } {
  if (drop.kind === 'block') {
    const bundle: BlockBundle = {};
    bundle[drop.block] = drop.count;
    return {
      save: {
        ...save,
        supplies: { ...save.supplies, blocks: addBundle(save.supplies.blocks, bundle) },
      },
      brought: { kind: 'block', block: drop.block, count: drop.count },
    };
  }
  if (drop.kind === 'points') {
    return {
      save: addPoints(save, drop.count),
      brought: { kind: 'points', count: drop.count },
    };
  }
  const candidates = creatureDropCandidates(save);
  if (candidates.length === 0) {
    const count = dispatchConfig.creatureFallbackPoints;
    return { save: addPoints(save, count), brought: { kind: 'points', count } };
  }
  // TODO(规则待定): 带回的精灵等级 = 工单等级（W21），可能超过它阶段的等级上限（alpha 20）；文档没写要不要压到上限。
  const creatureId = rng.pick(candidates);
  const uid = makeId(rng);
  const next = addToCollection(save, {
    uid,
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: rollTraits(rng),
    shiny: false,
    caughtAt: now,
    location: 'dispatch',
    reviewed: false,
  });
  return { save: next, brought: { kind: 'creature', uid, creatureId } };
}

/**
 * 收工结算（W15–W16、W19–W29）。到点才能收（now >= endsAt），否则抛错。顺序：
 * 组合（W23）→ 掷成功（用派出时的 chance）→ 没组合时掷随机事件（W24）→ 强制结果覆盖掷骰（W25）→
 * 复用点（干成：基础 × 倍率；没干成：辛苦费，W20）→ 经验（只有干成，给 rewards）→
 * 带东西回来（只在干成时掷；事件和组合可以改概率，W25）→ 额外给的东西 → 每只的经历（W28）→
 * 新称号（W29）→ 新发现的组合记进 found（W26）→ 日志（W38）。
 * 经验不在这里加（W19 的附加条件进化也不在这里判），由调用方用 applyBattleGrowth。
 * 派出去的个体找不到时抛错（只能叫回来）。
 */
export function settleJob(
  save: SaveV10,
  ticketId: string,
  now: number,
  rng: Rng,
): { save: SaveV10; report: SettleReport } {
  const job = save.dispatch.jobs.find((item) => item.ticket.id === ticketId);
  if (job === undefined) {
    throw new Error('这张工单不在进行中');
  }
  if (now < job.endsAt) {
    throw new Error('还没到收工的时间');
  }
  const crew = crewOf(save, job.uids);
  const { ticket } = job;
  const { difficulty } = ticket;
  const template = templateOf(ticket);

  // 组合优先（W23）：凑齐了就不再掷随机事件。
  const hit = findCombo(crew);
  let success = rng.chance(job.chance);
  const event = hit === null ? rollEvent(success, difficulty, rng) : null;
  const effect: DispatchEffect = hit?.combo.effect ?? event?.effect ?? {};
  // 强制结果覆盖掷骰（W25）。
  if (effect.result !== undefined) {
    success = effect.result === 'success';
  }

  // 复用点（W20、W22、W30）。没干成时是辛苦费。
  const titleBonus = titleMultiplierOf(crew, {
    hard: difficulty === 'hard',
    fail: !success,
    combo: hit !== null,
  });
  // TODO(规则待定): 没干成的辛苦费也乘事件、组合和称号的复用点倍率（卷王、背锅侠照算）；文档只写了「干成时复用点的 30%」，倍率是否乘进辛苦费没写。
  const rate = success ? 1 : dispatchConfig.feeRatio;
  const multiplier = titleBonus * (effect.points ?? 1);
  const points = Math.max(0, Math.floor(dispatchConfig.points[difficulty] * rate * multiplier + 1e-9));

  // 经验（W19、W22）：只有干成。
  const rewards = success
    ? crew.flatMap((ind) => {
        const exp = expFor(ind, difficulty, effect.exp ?? 1);
        return exp > 0 ? [{ uid: ind.uid, exp }] : [];
      })
    : [];

  // 带东西回来（W19、W21、W25）：只在干成时掷；额外给的东西干成没干成都给。
  let next = save;
  const brought: Brought[] = [];
  const give = (drop: DispatchDrop): void => {
    const outcome = giveDrop(next, drop, ticket.level, now, rng);
    next = outcome.save;
    brought.push(outcome.brought);
  };
  if (success && rng.chance(effect.dropChance ?? dispatchConfig.dropChance[difficulty])) {
    give(pickWeighted(dispatchConfig.dropTable, (row) => row.weight, rng).drop);
  }
  // TODO(规则待定): 事件额外给的东西（found-block）不管干成没干成都给；文档只写了「额外给一样东西」，没写要不要限定干成。
  if (effect.extra !== undefined) {
    give(effect.extra);
  }

  // 每只的经历（W28）：收工、通宵（难单）、没干成、救火（事件或组合标了事故）、组合（参与凑成的）。
  const incident = effect.incident === true;
  const updated = crew.map((before) => {
    // TODO(规则待定): 组合次数只给凑成组合的那几只加；文档只写「触发过组合」，没写是不是全队都算。
    const matched = hit !== null && hit.matched.some((ind) => ind.uid === before.uid);
    const work = addWork(before.work ?? ZERO_WORK, {
      shifts: 1,
      overnight: difficulty === 'hard' ? 1 : 0,
      incidents: incident ? 1 : 0,
      failed: success ? 0 : 1,
      combos: matched ? 1 : 0,
    });
    return { before, after: { ...before, work } };
  });
  const afterByUid = new Map(updated.map(({ after }) => [after.uid, after] as const));
  const collection = next.collection.map((item) => afterByUid.get(item.uid) ?? item);

  // 新称号（W29、W32）。
  const titles = updated.flatMap(({ before, after }) =>
    newTitles(before, after).map((title) => ({ uid: after.uid, title })),
  );

  // 组合的发现（W26）。
  const firstTime = hit !== null && !save.dispatch.found.includes(hit.combo.id);
  const found =
    hit === null || !firstTime ? save.dispatch.found : [...save.dispatch.found, hit.combo.id];

  // 工作日志几行（W27）：开头、组合或事件（没有就写一句平常的）、结尾。
  const speaker = rng.pick(crew);
  const middle =
    hit !== null
      ? hit.combo.text
      : event !== null
        ? event.text
        : rng.pick(success ? dispatchConfig.plainLines.success : dispatchConfig.plainLines.fail);
  const journal = [
    fill(dispatchConfig.text.journalStart, { ticket: template.name, members: names(crew) }),
    fill(middle, { name: creatureName(speaker) }),
    success ? dispatchConfig.text.journalOk : dispatchConfig.text.journalFail,
  ];

  // 日志（W38）：结果、新组合、新称号各一条，按这个顺序排在最上面。
  const logs: LogEntry[] = [
    {
      at: now,
      text: fill(success ? dispatchConfig.text.logOk : dispatchConfig.text.logFail, {
        ticket: template.name,
        points: String(points),
      }),
      tone: success ? 'ok' : 'bad',
    },
  ];
  if (hit !== null && firstTime) {
    logs.push({
      at: now,
      text: fill(dispatchConfig.text.logCombo, { combo: hit.combo.name }),
      tone: 'ok',
    });
  }
  for (const { uid, title } of titles) {
    const ind = crew.find((item) => item.uid === uid);
    logs.push({
      at: now,
      text: fill(dispatchConfig.text.logTitle, {
        name: ind === undefined ? '' : creatureName(ind),
        title: title.name,
      }),
      tone: 'ok',
    });
  }

  const settled: SaveV10 = addPoints(
    {
      ...next,
      collection,
      dispatch: {
        ...next.dispatch,
        jobs: next.dispatch.jobs.filter((item) => item.ticket.id !== ticketId),
        found,
      },
    },
    points,
  );
  return {
    save: { ...settled, log: [...logs, ...settled.log].slice(0, LOG_LIMIT) },
    report: {
      ticketId,
      name: template.name,
      difficulty,
      uids: [...job.uids],
      success,
      points,
      journal,
      combo: hit === null ? null : { id: hit.combo.id, name: hit.combo.name, first: firstTime },
      event: event === null ? null : event.id,
      brought,
      titles,
      rewards,
    },
  };
}

/** 这只个体的称号（W29）：每条线只给最高的那个。没有经历的返回空数组。 */
export function titlesOf(ind: Individual): TitleDef[] {
  if (ind.work === undefined) {
    return [];
  }
  const { work } = ind;
  const best = new Map<TitleLine, TitleDef>();
  for (const title of dispatchTitles) {
    if (work[title.line] < title.need) {
      continue;
    }
    const held = best.get(title.line);
    if (held === undefined || held.need < title.need) {
      best.set(title.line, title);
    }
  }
  return [...best.values()];
}

/** 这次新长出来的称号（W29、W31）：收工后有、收工前没有的。 */
export function newTitles(before: Individual, after: Individual): TitleDef[] {
  const had = new Set(titlesOf(before).map((title) => title.id));
  return titlesOf(after).filter((title) => !had.has(title.id));
}

function addWork(work: WorkRecord, add: WorkRecord): WorkRecord {
  return {
    shifts: work.shifts + add.shifts,
    overnight: work.overnight + add.overnight,
    incidents: work.incidents + add.incidents,
    failed: work.failed + add.failed,
    combos: work.combos + add.combos,
  };
}

function creatureName(ind: Individual): string {
  return findCreature(ind.creatureId).name;
}

/** 一串个体的名字，用「、」连起来。 */
function names(members: readonly Individual[]): string {
  return members.map(creatureName).join('、');
}

/** 把 {key} 换成 vars[key]；没有给的占位符原样保留。 */
function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match: string, key: string) => vars[key] ?? match);
}

function withLog(save: SaveV10, entry: LogEntry): SaveV10 {
  return { ...save, log: [entry, ...save.log].slice(0, LOG_LIMIT) };
}
