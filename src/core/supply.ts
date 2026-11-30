/**
 * 捕获块的来源和消耗（docs/09-supply-decisions.md）：每日领用、连续奖励、扣块、归档、兑换。
 * 纯函数：时间由参数传入，数字全部在 src/data/supply-config.ts。
 */
import { catchBlocks, findCatchBlock, type CatchBlockId } from '../data/catch-blocks';
import { stageConfig } from '../data/stage-config';
import { supplyConfig, type BlockBundle } from '../data/supply-config';
import { LOG_LIMIT, addBundle, type Individual, type LogEntry, type SaveV9 } from './save';
import { findCreature } from './spawn';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * 游戏日编号（R9）：按本地时间、从 dayStartHour（6:00）开始算的「第几天」，相邻两天差 1。
 * 凌晨 0:00–6:00 算前一天。
 */
export function gameDay(ms: number): number {
  const d = new Date(ms - supplyConfig.dayStartHour * HOUR_MS);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** 现在能领几天份（R4、R17、R18）：今天领过（或时钟拨回到上次之前）为 0。 */
export function claimableDays(save: SaveV9, now: number): number {
  const last = save.supplies.lastClaimDay;
  if (last === null) {
    return 1;
  }
  const gap = gameDay(now) - last;
  return gap <= 0 ? 0 : Math.min(gap, supplyConfig.maxBackfillDays);
}

/** 这次领用会不会断掉连续（R17）：上次领用到今天隔了超过补领天数。从没领过不算断。 */
function streakBroken(save: SaveV9, now: number): boolean {
  const last = save.supplies.lastClaimDay;
  return last !== null && gameDay(now) - last > supplyConfig.maxBackfillDays;
}

/** 这一天（连续第 n 天）是不是一轮的最后一天，有连续奖励（R11）。 */
export function isBonusDay(n: number): boolean {
  return n > 0 && n % supplyConfig.streakLength === 0;
}

/** 现在领的话，领完是连续第几天（界面显示用；不能领时就是当前的连续天数）。 */
export function streakAfterClaim(save: SaveV9, now: number): number {
  const days = claimableDays(save, now);
  if (days === 0) {
    return save.supplies.streak;
  }
  return streakBroken(save, now) ? 1 : save.supplies.streak + days;
}

/** 离下一次连续奖励还差几天（领完今天之后算）：今天就是奖励日时为 0。 */
export function daysToBonus(streak: number): number {
  const into = streak % supplyConfig.streakLength;
  return into === 0 ? 0 : supplyConfig.streakLength - into;
}

export interface ClaimReport {
  /** 领了几天份。 */
  days: number;
  /** 领完是连续第几天。 */
  streak: number;
  /** 其中有几次连续奖励。 */
  bonuses: number;
  /** 一共得到的捕获块。 */
  gained: BlockBundle;
}

/**
 * 领用（R4、R5、R10、R11、R17）：领 claimableDays 天份。连续没断时每一天都算进连续；
 * 断了时只有今天算连续第 1 天，补的那几份只给每日一份。不能领时返回 null。
 * 写一条日志（R26）。
 */
export function claimSupplies(
  save: SaveV9,
  now: number,
): { save: SaveV9; report: ClaimReport } | null {
  const days = claimableDays(save, now);
  if (days === 0) {
    return null;
  }
  const broken = streakBroken(save, now);
  // 这次领的每一天各是连续第几天（不算连续的为 0）
  const positions = broken
    ? [...Array.from({ length: days - 1 }, () => 0), 1]
    : Array.from({ length: days }, (_, index) => save.supplies.streak + index + 1);
  const bonuses = positions.filter(isBonusDay).length;
  const streak = positions[positions.length - 1];

  let blocks = addBundle(save.supplies.blocks, supplyConfig.daily, days);
  blocks = addBundle(blocks, supplyConfig.streakBonus, bonuses);
  const gained = sumBundles([
    [supplyConfig.daily, days],
    [supplyConfig.streakBonus, bonuses],
  ]);

  const text =
    `领用：${bundleText(scaleBundle(supplyConfig.daily, days))}` +
    (bonuses > 0
      ? `，连续第 ${streak} 天：${bundleText(scaleBundle(supplyConfig.streakBonus, bonuses))}`
      : '');
  const report: ClaimReport = { days, streak, bonuses, gained };
  return {
    save: withLog(
      {
        ...save,
        supplies: { ...save.supplies, blocks, lastClaimDay: gameDay(now), streak },
      },
      { at: now, text, tone: 'ok' },
    ),
    report,
  };
}

/** 一个捕获块现在有几个；不限量的为 Infinity。 */
export function blockCount(save: SaveV9, id: CatchBlockId): number {
  return findCatchBlock(id).unlimited ? Infinity : save.supplies.blocks[id];
}

/** 用掉一个捕获块（R3：只在接住时调用）。不限量的、或者已经是 0 的原样返回。 */
export function spendBlock(save: SaveV9, id: CatchBlockId): SaveV9 {
  if (findCatchBlock(id).unlimited || save.supplies.blocks[id] <= 0) {
    return save;
  }
  return {
    ...save,
    supplies: {
      ...save.supplies,
      blocks: { ...save.supplies.blocks, [id]: save.supplies.blocks[id] - 1 },
    },
  };
}

/** 兑换价格（R14）；不卖的（不限量）返回 null。 */
export function priceOf(id: CatchBlockId): number | null {
  if (findCatchBlock(id).unlimited) {
    return null;
  }
  const prices: BlockBundle = supplyConfig.prices;
  return prices[id] ?? null;
}

/** 用复用点兑换 count 个捕获块（R14）。不卖的、点数不够、count 不是正整数时抛错。 */
export function exchange(save: SaveV9, id: CatchBlockId, count: number, now: number): SaveV9 {
  const price = priceOf(id);
  if (price === null) {
    throw new Error(`${findCatchBlock(id).name}不能兑换`);
  }
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error('兑换数量不对');
  }
  const cost = price * count;
  if (save.supplies.points < cost) {
    throw new Error('复用点不够');
  }
  const block = findCatchBlock(id);
  return withLog(
    {
      ...save,
      supplies: {
        ...save.supplies,
        points: save.supplies.points - cost,
        blocks: { ...save.supplies.blocks, [id]: save.supplies.blocks[id] + count },
      },
    },
    { at: now, text: `兑换：${block.short} ×${count}（−${cost} 复用点）`, tone: 'plain' },
  );
}

/** 归档一只得多少复用点（R13，只看稀有度）。 */
export function archivePointsOf(ind: Individual): number {
  return supplyConfig.archivePoints[findCreature(ind.creatureId).rarity];
}

/** 珍贵的原因（R7 ③）：闪光、beta 及以上、Lv.20 以上。普通个体返回空数组。 */
export function preciousReasons(ind: Individual): string[] {
  const reasons: string[] = [];
  if (ind.shiny) {
    reasons.push('闪光');
  }
  const order = stageConfig.order;
  if (order.indexOf(ind.stage) >= order.indexOf(supplyConfig.precious.stageAtLeast)) {
    reasons.push('升过阶');
  }
  if (ind.level >= supplyConfig.precious.levelAtLeast) {
    reasons.push(`Lv.${ind.level}`);
  }
  return reasons;
}

/**
 * 这一批能不能归档（R7 ①②）：都在收藏里、不重复；不在出战队伍、防守队、交换中（locked）；
 * 归档完每种至少还留一只。能归档返回 null，否则返回原因。
 */
export function archiveBlockedReason(
  save: SaveV9,
  uids: readonly string[],
  locked: readonly string[] = [],
): string | null {
  if (uids.length === 0) {
    return '没有选中要归档的';
  }
  if (new Set(uids).size !== uids.length) {
    return '重复选了同一只';
  }
  for (const uid of uids) {
    const ind = save.collection.find((item) => item.uid === uid);
    if (ind === undefined) {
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
  }
  const leaving = new Set(uids);
  for (const uid of uids) {
    const ind = save.collection.find((item) => item.uid === uid);
    if (ind === undefined) {
      continue;
    }
    const left = save.collection.filter(
      (item) => item.creatureId === ind.creatureId && !leaving.has(item.uid),
    );
    if (left.length === 0) {
      return '每种至少要留一只';
    }
  }
  return null;
}

/**
 * 归档（R6、R7、R25）：这些个体从收藏里消失，复用点按稀有度加上，写一条日志。
 * 不合法（archiveBlockedReason 不为 null）时抛错。
 */
export function archive(
  save: SaveV9,
  uids: readonly string[],
  now: number,
  locked: readonly string[] = [],
): { save: SaveV9; points: number } {
  const reason = archiveBlockedReason(save, uids, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const leaving = new Set(uids);
  const gone = save.collection.filter((item) => leaving.has(item.uid));
  const points = gone.reduce((sum, item) => sum + archivePointsOf(item), 0);
  // 日志：按种类合并，「archived: 警告虫 ×3、空指针 ×1 → +4 复用点」
  const counts = new Map<string, number>();
  for (const item of gone) {
    counts.set(item.creatureId, (counts.get(item.creatureId) ?? 0) + 1);
  }
  const names = [...counts].map(([id, n]) => `${findCreature(id).name} ×${n}`).join('、');
  return {
    save: withLog(
      {
        ...save,
        collection: save.collection.filter((item) => !leaving.has(item.uid)),
        supplies: { ...save.supplies, points: save.supplies.points + points },
      },
      { at: now, text: `archived: ${names} → +${points} 复用点`, tone: 'plain' },
    ),
    points,
  };
}

/**
 * 一键归档重复的清单（R8、R24）：只挑普通的重复个体（不在队伍、防守队、交换中，也不珍贵）。
 * 每种精灵如果已经有一只不在清单范围里，普通个体全部归档；否则普通个体里留等级最高的一只（同等级留先抓到的）。
 * 按收藏顺序返回。
 */
export function batchArchivePlan(save: SaveV9, locked: readonly string[] = []): Individual[] {
  const plain = (ind: Individual): boolean =>
    !save.team.includes(ind.uid) &&
    !save.defense.includes(ind.uid) &&
    !locked.includes(ind.uid) &&
    preciousReasons(ind).length === 0;

  const keep = new Set<string>();
  const byCreature = new Map<string, Individual[]>();
  for (const ind of save.collection) {
    const list = byCreature.get(ind.creatureId) ?? [];
    list.push(ind);
    byCreature.set(ind.creatureId, list);
  }
  for (const list of byCreature.values()) {
    const plainOnes = list.filter(plain);
    if (plainOnes.length === list.length && plainOnes.length > 0) {
      const best = [...plainOnes].sort((a, b) => b.level - a.level || a.caughtAt - b.caughtAt)[0];
      keep.add(best.uid);
    }
  }
  return save.collection.filter((ind) => plain(ind) && !keep.has(ind.uid));
}

/** 「Runtime ×5、Exception ×2」：按捕获块等级排，数量为 0 的不写。 */
export function bundleText(bundle: BlockBundle): string {
  return catchBlocks
    .filter((block) => (bundle[block.id] ?? 0) > 0)
    .map((block) => `${block.short} ×${bundle[block.id] ?? 0}`)
    .join('、');
}

function scaleBundle(bundle: BlockBundle, times: number): BlockBundle {
  const out: BlockBundle = {};
  for (const block of catchBlocks) {
    const amount = bundle[block.id] ?? 0;
    if (amount > 0 && times > 0) {
      out[block.id] = amount * times;
    }
  }
  return out;
}

function sumBundles(parts: [BlockBundle, number][]): BlockBundle {
  const out: BlockBundle = {};
  for (const [bundle, times] of parts) {
    const scaled = scaleBundle(bundle, times);
    for (const block of catchBlocks) {
      const amount = scaled[block.id] ?? 0;
      if (amount > 0) {
        out[block.id] = (out[block.id] ?? 0) + amount;
      }
    }
  }
  return out;
}

function withLog(save: SaveV9, entry: LogEntry): SaveV9 {
  return { ...save, log: [entry, ...save.log].slice(0, LOG_LIMIT) };
}
