/**
 * 悬赏看板（Bug Bounty 每日通缉单 + git bisect 二分追踪雷达）。
 * 纯逻辑模块：时间由参数 now 传入，随机只通过 rng 取得；配置全部读自 src/data/bounty-config.ts。
 */
import { areas, type AreaId } from '../data/areas';
import {
  bountyConfig,
  bountyTemplates,
  type BountySlot,
  type BountyTemplate,
} from '../data/bounty-config';
import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import { rarities } from '../data/rarities';
import { stageConfig } from '../data/stage-config';
import type { CreatureDef, LocationId, SpecialId } from '../data/types';
import { activeLocations, isAreaUnlocked } from './areas';
import { workingUids } from './dispatch';
import { makeId } from './individual';
import type { Rng } from './rng';
import {
  LOG_LIMIT,
  addBundle,
  type BountyOrder,
  type BountyState,
  type Individual,
  type LogEntry,
  type SaveEvent,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { gameDay } from './supply';
import { forceSpawn } from './world';

/** 样本征集候选条目：满足模板条件的个体及其不可移交原因（null 表示可移交）。 */
export interface SubmitCandidate {
  individual: Individual;
  busyReason: string | null;
}

/** git bisect 定位追踪结果。 */
export type BisectOutcome =
  | {
      save: SaveV10;
      location: LocationId;
      creatureId: string;
      isUnseen: boolean;
      cost: number;
    }
  | { error: string };

/** 空的悬赏看板状态（老存档缺省时兜底）。 */
export function emptyBounty(): BountyState {
  return { dayKey: null, orders: [], bisectCount: 0 };
}

/** 读取存档上的悬赏状态，未初始化时返回空状态。 */
export function bountyOf(save: SaveV10): BountyState {
  return save.bounty ?? emptyBounty();
}

/** 反查一张悬赏单所属的栏位。 */
export function bountySlotOf(order: BountyOrder): BountySlot {
  const found = bountyTemplates.find((tpl) => tpl.id === order.templateId);
  if (found !== undefined) {
    return found.slot;
  }
  if (order.kind === 'submit') {
    return 'submit';
  }
  return order.kind === 'catch-rarity' ? 'advanced' : 'basic';
}

/** 按模板生成一张未领赏的今日悬赏单。 */
function createOrderFromTemplate(tpl: BountyTemplate, rng: Rng): BountyOrder {
  return {
    id: makeId(rng),
    templateId: tpl.id,
    title: tpl.title,
    kind: tpl.kind,
    target: tpl.target,
    ...(tpl.family !== undefined ? { family: tpl.family } : {}),
    ...(tpl.minRarity !== undefined ? { minRarity: tpl.minRarity } : {}),
    ...(tpl.minLevel !== undefined ? { minLevel: tpl.minLevel } : {}),
    ...(tpl.indent !== undefined ? { indent: tpl.indent } : {}),
    ...(tpl.schedule !== undefined ? { schedule: tpl.schedule } : {}),
    ...(tpl.editor !== undefined ? { editor: tpl.editor } : {}),
    ...(tpl.minStage !== undefined ? { minStage: tpl.minStage } : {}),
    points: tpl.points,
    blocks: { ...tpl.blocks },
    claimed: false,
  };
}

/** 抽取每日 3 张悬赏单（按 bountyConfig.dailySlots 顺序各抽 1 张）。 */
export function rollBountyOrders(rng: Rng): BountyOrder[] {
  return bountyConfig.dailySlots.map((slot) => {
    const pool = bountyTemplates.filter((tpl) => tpl.slot === slot);
    if (pool.length === 0) {
      throw new Error(`悬赏栏位 ${slot} 没有配置模板`);
    }
    return createOrderFromTemplate(rng.pick(pool), rng);
  });
}

/**
 * 保证今日悬赏看板已按 gameDay(now)（每天 6:00）刷新：
 * - 已是今天（或时钟回拨到 dayKey 之前且已有单子）时原样返回同一引用；
 * - 跨天或首次进入时重新生成 3 张悬赏单，并重置 bisectCount = 0。
 */
export function ensureBountyBoard(save: SaveV10, now: number, rng: Rng): SaveV10 {
  const today = gameDay(now);
  const current = save.bounty;
  if (
    current !== undefined &&
    current.orders.length > 0 &&
    (current.dayKey === today || (current.dayKey !== null && today < current.dayKey))
  ) {
    return save;
  }
  return {
    ...save,
    bounty: {
      dayKey: today,
      orders: rollBountyOrders(rng),
      bisectCount: 0,
    },
  };
}

/** 判断一条捕获事件是否计入指定抓捕悬赏单。 */
function eventMatchesCatchOrder(
  event: SaveEvent,
  order: BountyOrder,
  today: number,
  catalog: readonly CreatureDef[],
): boolean {
  if (event.type !== 'caught' || gameDay(event.at) !== today) {
    return false;
  }
  if (order.kind === 'catch-any') {
    return true;
  }
  const creature = findCreature(event.creatureId, catalog);
  if (order.kind === 'catch-family') {
    return order.family !== undefined && creature.family === order.family;
  }
  if (order.kind === 'catch-rarity') {
    return (
      order.minRarity !== undefined &&
      rarities[creature.rarity].order >= rarities[order.minRarity].order
    );
  }
  return false;
}

/**
 * 计算单张悬赏单的当前进度（封顶为 order.target）：
 * - 已领赏返回 order.target；
 * - 抓捕单实时统计 save.events 中今日匹配的 caught 事件数；
 * - 未完成的样本征集单返回 0。
 */
export function orderProgress(
  save: SaveV10,
  order: BountyOrder,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): number {
  if (order.claimed) {
    return order.target;
  }
  if (order.kind === 'submit') {
    return 0;
  }
  const today = gameDay(now);
  const count = save.events.filter((ev) => eventMatchesCatchOrder(ev, order, today, catalog)).length;
  return Math.min(order.target, count);
}

/** 抓捕悬赏单是否已达标且未领赏。 */
export function canClaimCatchOrder(
  save: SaveV10,
  order: BountyOrder,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): boolean {
  if (order.kind === 'submit' || order.claimed) {
    return false;
  }
  return orderProgress(save, order, now, catalog) >= order.target;
}

/**
 * 今日生效的悬赏单列表（若存档尚未跨天刷新，旧日期的悬赏单在刷新前不视为今日单）。
 */
export function activeBountyOrders(save: SaveV10, now: number): readonly BountyOrder[] {
  const current = save.bounty;
  if (current === undefined || current.dayKey === null) {
    return [];
  }
  const today = gameDay(now);
  if (current.dayKey !== today && today > current.dayKey) {
    return [];
  }
  return current.orders;
}

/**
 * 当前已达标、可直接领赏的悬赏单数量（工作台红点徽标用）。
 * TODO(规则待定): 仅统计已达标未领赏的抓捕单；样本征集单需消耗个体主动移交，不亮常驻催促红点。
 */
export function claimableOrderCount(
  save: SaveV10,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): number {
  return activeBountyOrders(save, now).filter((order) =>
    canClaimCatchOrder(save, order, now, catalog),
  ).length;
}

/** 抓捕悬赏单不可领赏的原因；可领赏返回 null。 */
export function claimOrderBlockedReason(
  save: SaveV10,
  orderId: string,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): string | null {
  const orders = activeBountyOrders(save, now);
  const order = orders.find((item) => item.id === orderId);
  if (order === undefined) {
    return '未找到今日对应的悬赏单';
  }
  if (order.kind === 'submit') {
    return '样本征集单需选择精灵移交';
  }
  if (order.claimed) {
    return '该悬赏单已领赏';
  }
  const progress = orderProgress(save, order, now, catalog);
  if (progress < order.target) {
    return `进度未达标（还差 ${order.target - progress} 只）`;
  }
  return null;
}

/** 领取达标的抓捕悬赏单奖励：发捕获块 + 加复用点 + 标记 claimed + 写日志。 */
export function claimBountyOrder(
  save: SaveV10,
  orderId: string,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): { save: SaveV10; order: BountyOrder } | { error: string } {
  const reason = claimOrderBlockedReason(save, orderId, now, catalog);
  if (reason !== null || save.bounty === undefined) {
    return { error: reason ?? '悬赏面板尚未初始化' };
  }
  const target = save.bounty.orders.find((item) => item.id === orderId);
  if (target === undefined) {
    return { error: '未找到今日对应的悬赏单' };
  }
  const claimedOrder: BountyOrder = { ...target, claimed: true };
  const nextOrders = save.bounty.orders.map((item) =>
    item.id === orderId ? claimedOrder : item,
  );
  const nextSave = withLog(
    {
      ...save,
      supplies: {
        ...save.supplies,
        points: save.supplies.points + target.points,
        blocks: addBundle(save.supplies.blocks, target.blocks),
      },
      bounty: {
        ...save.bounty,
        orders: nextOrders,
      },
    },
    {
      at: now,
      text: fillText(bountyConfig.text.logClaim, { title: target.title }),
      tone: 'ok',
    },
  );
  return { save: nextSave, order: claimedOrder };
}

/** 判断一只个体本身的属性是否满足样本征集单的条件（不含占用与收藏保底校验）。 */
export function matchesSubmitOrder(
  ind: Individual,
  order: BountyOrder,
  catalog: readonly CreatureDef[] = creatures,
): boolean {
  const creature = findCreature(ind.creatureId, catalog);
  if (order.family !== undefined && creature.family !== order.family) {
    return false;
  }
  if (
    order.minRarity !== undefined &&
    rarities[creature.rarity].order < rarities[order.minRarity].order
  ) {
    return false;
  }
  if (order.minLevel !== undefined && ind.level < order.minLevel) {
    return false;
  }
  if (order.indent !== undefined && ind.traits.indent !== order.indent) {
    return false;
  }
  if (order.schedule !== undefined && ind.traits.schedule !== order.schedule) {
    return false;
  }
  if (order.editor !== undefined && ind.traits.editor !== order.editor) {
    return false;
  }
  if (order.minStage !== undefined) {
    const orderIdx = stageConfig.order.indexOf(order.minStage);
    const indIdx = stageConfig.order.indexOf(ind.stage);
    if (indIdx < orderIdx) {
      return false;
    }
  }
  return true;
}

/**
 * 个体不能移交的占用或保底原因：
 * 收藏只剩 1 只、出战队伍中、防守队中、交换锁定中、派遣打工中。闲置可交返回 null。
 */
export function individualBusyReason(
  save: SaveV10,
  uid: string,
  locked: readonly string[] = [],
): string | null {
  if (save.collection.length <= 1) {
    return '全收藏至少要留 1 只精灵';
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
  if (workingUids(save).includes(uid)) {
    return '打工中';
  }
  return null;
}

/**
 * 列出满足样本征集单属性条件的全部收藏个体，并标注是否可移交：
 * 可移交的排在前面；同组内非闪光优先、低等级优先，降低误交高价值个体的风险。
 */
export function submitCandidates(
  save: SaveV10,
  order: BountyOrder,
  locked: readonly string[] = [],
  catalog: readonly CreatureDef[] = creatures,
): SubmitCandidate[] {
  const matched = save.collection
    .filter((ind) => matchesSubmitOrder(ind, order, catalog))
    .map((individual) => ({
      individual,
      busyReason: individualBusyReason(save, individual.uid, locked),
    }));
  return matched.sort((a, b) => {
    const aBusy = a.busyReason === null ? 0 : 1;
    const bBusy = b.busyReason === null ? 0 : 1;
    if (aBusy !== bBusy) return aBusy - bBusy;
    if (a.individual.shiny !== b.individual.shiny) {
      return a.individual.shiny ? 1 : -1;
    }
    return a.individual.level - b.individual.level || a.individual.caughtAt - b.individual.caughtAt;
  });
}

/** 样本征集单移交校验：合法返回 null，否则返回原因文案。 */
export function submitBlockedReason(
  save: SaveV10,
  orderId: string,
  uid: string,
  now: number,
  locked: readonly string[] = [],
  catalog: readonly CreatureDef[] = creatures,
): string | null {
  const orders = activeBountyOrders(save, now);
  const order = orders.find((item) => item.id === orderId);
  if (order === undefined) {
    return '未找到今日对应的悬赏单';
  }
  if (order.kind !== 'submit') {
    return '该悬赏单不需要移交样本';
  }
  if (order.claimed) {
    return '该悬赏单已完成';
  }
  if (save.collection.length <= 1) {
    return '全收藏至少要留 1 只精灵';
  }
  const ind = save.collection.find((item) => item.uid === uid);
  if (ind === undefined) {
    return '收藏里没有这只精灵';
  }
  if (!matchesSubmitOrder(ind, order, catalog)) {
    return '这只精灵不满足征集条件';
  }
  return individualBusyReason(save, uid, locked);
}

/**
 * 移交样本完成征集悬赏单：
 * 从 save.collection 永久移除该个体，发放复用点与捕获块，标记 claimed = true，写入日志。
 */
export function submitBountySample(
  save: SaveV10,
  orderId: string,
  uid: string,
  now: number,
  locked: readonly string[] = [],
  catalog: readonly CreatureDef[] = creatures,
): { save: SaveV10; order: BountyOrder; removed: Individual } | { error: string } {
  const reason = submitBlockedReason(save, orderId, uid, now, locked, catalog);
  if (reason !== null || save.bounty === undefined) {
    return { error: reason ?? '悬赏面板尚未初始化' };
  }
  const target = save.bounty.orders.find((item) => item.id === orderId);
  const removed = save.collection.find((item) => item.uid === uid);
  if (target === undefined || removed === undefined) {
    return { error: '悬赏单或样本不存在' };
  }
  const creature = findCreature(removed.creatureId, catalog);
  const claimedOrder: BountyOrder = { ...target, claimed: true };
  const nextOrders = save.bounty.orders.map((item) =>
    item.id === orderId ? claimedOrder : item,
  );
  const nextSave = withLog(
    {
      ...save,
      collection: save.collection.filter((item) => item.uid !== uid),
      supplies: {
        ...save.supplies,
        points: save.supplies.points + target.points,
        blocks: addBundle(save.supplies.blocks, target.blocks),
      },
      bounty: {
        ...save.bounty,
        orders: nextOrders,
      },
    },
    {
      at: now,
      text: fillText(bountyConfig.text.logSubmit, {
        title: target.title,
        creature: creature.name,
      }),
      tone: 'ok',
    },
  );
  return { save: nextSave, order: claimedOrder, removed };
}

/** 今日已使用的 git bisect 次数（跨天尚未刷盘时按 0 计）。 */
export function bisectUsedToday(save: SaveV10, now: number): number {
  const current = save.bounty;
  if (current === undefined || current.dayKey === null) {
    return 0;
  }
  const today = gameDay(now);
  if (current.dayKey !== today && today > current.dayKey) {
    return 0;
  }
  return current.bisectCount;
}

/** 今日剩余可用的 git bisect 次数。 */
export function bisectRemaining(save: SaveV10, now: number): number {
  return Math.max(0, bountyConfig.dailyBisects - bisectUsedToday(save, now));
}

/** 今日免费 git bisect 是否仍可用。 */
export function isFreeBisectAvailable(save: SaveV10, now: number): boolean {
  return bisectUsedToday(save, now) < bountyConfig.freeBisects;
}

/** 下一次启动 git bisect 所需的复用点费用（第 1 次 0，后续每次 bisectCost）。 */
export function bisectNextCost(save: SaveV10, now: number): number {
  return isFreeBisectAvailable(save, now) ? 0 : bountyConfig.bisectCost;
}

function isExcludedBisectSpecial(special: SpecialId | undefined): boolean {
  return special !== undefined && bountyConfig.excludedSpecials.includes(special);
}

/**
 * 某个房间可供 git bisect 追踪刷出的野生精灵候选池：
 * wild 为 true、不在 excludedSpecials（如 horn）中、且 habitats 包含该房间。
 * TODO(规则待定): 追踪雷达按栖息地搜寻时不限制当前时段窗口（早/夜/整点精灵均可被揪出），待确认是否限制时段。
 */
export function bisectLocationPool(
  location: LocationId,
  catalog: readonly CreatureDef[] = creatures,
): CreatureDef[] {
  return catalog.filter(
    (c) =>
      c.wild &&
      !isExcludedBisectSpecial(c.special) &&
      c.habitats.some((h) => h.location === location),
  );
}

/** 计算单只候选精灵在 git bisect 中的抽取权重（图鉴未捕获物种乘 unseenWeightMultiplier）。 */
export function bisectCreatureWeight(
  creature: CreatureDef,
  caughtSet: ReadonlySet<string>,
): number {
  const base = bountyConfig.rarityWeights[creature.rarity] * creature.weight;
  return caughtSet.has(creature.id) ? base : base * bountyConfig.unseenWeightMultiplier;
}

/**
 * 目标范围内当前空闲（无遭遇）且有合法野生精灵栖息的房间列表：
 * - areaId === null：在全部已解锁区域中搜寻；
 * - areaId !== null：仅在该已解锁区域内搜寻（未解锁返回空数组）。
 */
export function bisectIdleLocations(
  save: SaveV10,
  areaId: AreaId | null,
  catalog: readonly CreatureDef[] = creatures,
): LocationId[] {
  let scope: readonly LocationId[];
  if (areaId === null) {
    scope = activeLocations(save.dex.caught.length);
  } else {
    const area = areas.find((item) => item.id === areaId);
    if (area === undefined || !isAreaUnlocked(area, save.dex.caught.length)) {
      return [];
    }
    scope = area.locations;
  }
  return scope.filter(
    (loc) =>
      save.world.locations[loc].encounter === null &&
      bisectLocationPool(loc, catalog).length > 0,
  );
}

/** 启动 git bisect 前的前置校验：可启动返回 null，否则返回原因文案。 */
export function bisectBlockedReason(
  save: SaveV10,
  areaId: AreaId | null,
  now: number,
  catalog: readonly CreatureDef[] = creatures,
): string | null {
  if (bisectRemaining(save, now) <= 0) {
    return '今日追踪次数已用完';
  }
  if (areaId !== null) {
    const area = areas.find((item) => item.id === areaId);
    if (area === undefined || !isAreaUnlocked(area, save.dex.caught.length)) {
      return '该区域尚未解锁';
    }
  }
  const cost = bisectNextCost(save, now);
  if (save.supplies.points < cost) {
    return `复用点不足（需要 ${cost} 复用点）`;
  }
  const idle = bisectIdleLocations(save, areaId, catalog);
  if (idle.length === 0) {
    return areaId === null ? '已解锁区域暂无空闲房间' : '该区域暂无空闲房间';
  }
  return null;
}

/**
 * 执行一次 git bisect 二分追踪：
 * 1. 确保今日面板已初始化；
 * 2. 校验次数、区域解锁、复用点与空闲房间；
 * 3. 随机选中一间空闲房间，对未捕获物种按 unseenWeightMultiplier 加权抽取；
 * 4. 调用 forceSpawn 立即生成遭遇，扣除复用点、递增 bisectCount、写入日志。
 */
export function runBisect(
  save: SaveV10,
  areaId: AreaId | null,
  now: number,
  rng: Rng,
  catalog: readonly CreatureDef[] = creatures,
): BisectOutcome {
  const boardSave = ensureBountyBoard(save, now, rng);
  const reason = bisectBlockedReason(boardSave, areaId, now, catalog);
  if (reason !== null || boardSave.bounty === undefined) {
    return { error: reason ?? '悬赏面板尚未初始化' };
  }

  const idle = bisectIdleLocations(boardSave, areaId, catalog);
  const location = rng.pick(idle);
  const pool = bisectLocationPool(location, catalog);
  const caughtSet = new Set(boardSave.dex.caught);
  const picked = pickWeighted(pool, (c) => bisectCreatureWeight(c, caughtSet), rng);
  const isUnseen = !caughtSet.has(picked.id);
  const cost = bisectNextCost(boardSave, now);
  const spawned = forceSpawn(boardSave.world, location, picked.id, now, rng);

  const nextSave = withLog(
    {
      ...boardSave,
      world: spawned.world,
      supplies: {
        ...boardSave.supplies,
        points: boardSave.supplies.points - cost,
      },
      bounty: {
        ...boardSave.bounty,
        bisectCount: boardSave.bounty.bisectCount + 1,
      },
    },
    {
      at: now,
      text: fillText(bountyConfig.text.logBisect, { location: locations[location].name }),
      tone: 'ok',
    },
  );

  return {
    save: nextSave,
    location,
    creatureId: picked.id,
    isUnseen,
    cost,
  };
}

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

function fillText(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

function withLog(save: SaveV10, entry: LogEntry): SaveV10 {
  return { ...save, log: [entry, ...save.log].slice(0, LOG_LIMIT) };
}
