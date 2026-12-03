/**
 * 祖传考古（v0.6）：5×5 封存扇区扫雷探宝纯逻辑。
 * 时间与随机全部通过参数（now, rng）注入，零外部运行时依赖。
 */
import { archeologyConfig, type WeightedBlockEntry } from '../data/archeology-config';
import { findCatchBlock, type CatchBlockId } from '../data/catch-blocks';
import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import { makeId, rollShiny, rollTraits } from './individual';
import type { Rng } from './rng';
import {
  addBundle,
  addCaught,
  appendEvent,
  LOG_LIMIT,
  type ArcheologyCell,
  type ArcheologyCellKind,
  type ArcheologyState,
  type Individual,
  type LogEntry,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { bundleText, gameDay } from './supply';

const HEX_DIGITS = '0123456789abcdef';

/** 单张考古盘面的总格数（5 × 5 = 25）。 */
export const TOTAL_CELLS = archeologyConfig.gridSize * archeologyConfig.gridSize;

/** 单张盘面的遗产总格数（复用点 + 捕获块 + 远古精灵胶囊 = 6）。 */
export const TREASURE_TOTAL =
  archeologyConfig.counts.points +
  archeologyConfig.counts.block +
  archeologyConfig.counts.fossil;

/** 邻域雷达扫描结果：周围 8 格里的遗产数与屎山陷阱数。 */
export interface AdjacentCounts {
  treasures: number;
  traps: number;
}

/** 一次成功挖掘的结算详情，供界面弹提示与更新底部提交记录栏。 */
export interface DigOutcome {
  index: number;
  cell: ArcheologyCell;
  probesSpent: number;
  probesLeft: number;
  pointsGained: number;
  blockGained?: CatchBlockId;
  fossil?: Individual;
  perfectBonus: boolean;
}

/** 工作台区块展示用的状态摘要。 */
export interface ArcheologyBlockSummary {
  probes: number;
  dugTreasures: number;
  totalTreasures: number;
  extraBoards: number;
  extraLeft: number;
  perfectClaimed: boolean;
}

/** 判断格子类型是否属于「遗产」（宝藏）。 */
export function isTreasureKind(kind: ArcheologyCellKind): boolean {
  return kind === 'points' || kind === 'block' || kind === 'fossil';
}

/** 空的初始考古状态。 */
export function emptyArcheology(): ArcheologyState {
  return {
    dayKey: null,
    extraBoards: 0,
    probes: 0,
    perfectClaimed: false,
    cells: [],
  };
}

/** 已挖出的遗产数量。 */
export function treasuresDug(cells: readonly ArcheologyCell[]): number {
  let count = 0;
  for (const cell of cells) {
    if (cell.dug && isTreasureKind(cell.kind)) {
      count += 1;
    }
  }
  return count;
}

/** 盘面上的遗产总数量（空盘面时返回配置总数）。 */
export function treasuresTotal(cells: readonly ArcheologyCell[]): number {
  if (cells.length === 0) {
    return TREASURE_TOTAL;
  }
  let count = 0;
  for (const cell of cells) {
    if (isTreasureKind(cell.kind)) {
      count += 1;
    }
  }
  return count;
}

/** 盘面上的全部遗产是否均已挖出。 */
export function allTreasuresDug(cells: readonly ArcheologyCell[]): boolean {
  const treasures = cells.filter((cell) => isTreasureKind(cell.kind));
  return treasures.length > 0 && treasures.every((cell) => cell.dug);
}

/** 生成一张全新的 5×5 封存扇区格子数组。 */
export function rollArcheologyCells(rng: Rng): ArcheologyCell[] {
  const fossilPool = creatures.filter(
    (creature) =>
      creature.wild && archeologyConfig.fossilRarities.includes(creature.rarity),
  );
  if (fossilPool.length === 0) {
    throw new Error('找不到符合稀有度条件的野生远古精灵候选');
  }

  const kinds: ArcheologyCellKind[] = [
    ...Array.from({ length: archeologyConfig.counts.points }, (): ArcheologyCellKind => 'points'),
    ...Array.from({ length: archeologyConfig.counts.block }, (): ArcheologyCellKind => 'block'),
    ...Array.from({ length: archeologyConfig.counts.fossil }, (): ArcheologyCellKind => 'fossil'),
    ...Array.from({ length: archeologyConfig.counts.trap }, (): ArcheologyCellKind => 'trap'),
    ...Array.from({ length: archeologyConfig.counts.empty }, (): ArcheologyCellKind => 'empty'),
  ];
  shuffleInPlace(kinds, rng);

  const hashes = rollUniqueHashes(kinds.length, rng);
  const messageQueues: Record<ArcheologyCellKind, string[]> = {
    empty: shuffledCopy(archeologyConfig.messages.empty, rng),
    points: shuffledCopy(archeologyConfig.messages.points, rng),
    block: shuffledCopy(archeologyConfig.messages.block, rng),
    fossil: shuffledCopy(archeologyConfig.messages.fossil, rng),
    trap: shuffledCopy(archeologyConfig.messages.trap, rng),
  };

  return kinds.map((kind, idx) => {
    const message = takeMessage(messageQueues[kind], archeologyConfig.messages[kind], rng);
    const base: ArcheologyCell = {
      hash: hashes[idx],
      kind,
      message,
      dug: false,
      flagged: false,
    };
    if (kind === 'points') {
      return {
        ...base,
        points: rng.int(archeologyConfig.pointsRange.min, archeologyConfig.pointsRange.max),
      };
    }
    if (kind === 'block') {
      return {
        ...base,
        blockId: pickWeightedBlock(archeologyConfig.blockWeights, rng),
      };
    }
    if (kind === 'fossil') {
      return {
        ...base,
        creatureId: rng.pick(fossilPool).id,
      };
    }
    return base;
  });
}

/**
 * 确保当天的免费考古盘面已生成：
 * - 若已经是今天（或调试时钟拨回到 dayKey 之前）且盘面有效，原样返回同一个 save 引用；
 * - 否则免费开启当天第 1 张盘面，配发 initialProbes 根探针，extraBoards 归零。
 */
export function ensureArcheologyBoard(save: SaveV10, now: number, rng: Rng): SaveV10 {
  const today = gameDay(now);
  const arch = save.archeology;
  if (
    arch !== undefined &&
    arch.cells.length === TOTAL_CELLS &&
    (arch.dayKey === today || (arch.dayKey !== null && today < arch.dayKey))
  ) {
    return save;
  }
  return {
    ...save,
    archeology: {
      dayKey: today,
      extraBoards: 0,
      probes: archeologyConfig.initialProbes,
      perfectClaimed: false,
      cells: rollArcheologyCells(rng),
    },
  };
}

/** 检查当前能否付费开启下一层扇区；可开启返回 null，否则返回原因。 */
export function resetBlockedReason(save: SaveV10, now: number): string | null {
  const today = gameDay(now);
  const arch = save.archeology;
  const onCurrentDay =
    arch !== undefined && (arch.dayKey === today || (arch.dayKey !== null && today < arch.dayKey));
  const extraUsed = onCurrentDay ? arch.extraBoards : 0;

  if (extraUsed >= archeologyConfig.maxExtraBoards) {
    return '今天额外开启扇区的次数用完了';
  }
  if (save.supplies.points < archeologyConfig.extraBoardCost) {
    return '复用点不够';
  }
  return null;
}

/**
 * 花费 extraBoardCost（30）复用点额外新开一张盘面（每天最多 maxExtraBoards = 2 次）。
 * 不满足条件时原样返回 save 并附带 error 原因。
 */
export function resetArcheologyBoard(
  save: SaveV10,
  now: number,
  rng: Rng,
): { save: SaveV10; error: string | null } {
  const reason = resetBlockedReason(save, now);
  if (reason !== null) {
    return { save, error: reason };
  }

  const today = gameDay(now);
  const arch = save.archeology;
  const keepDayKey =
    arch !== undefined && arch.dayKey !== null && today < arch.dayKey ? arch.dayKey : today;
  const prevExtra =
    arch !== undefined && (arch.dayKey === today || (arch.dayKey !== null && today < arch.dayKey))
      ? arch.extraBoards
      : 0;

  const cost = archeologyConfig.extraBoardCost;
  const nextSave = withLog(
    {
      ...save,
      supplies: {
        ...save.supplies,
        points: save.supplies.points - cost,
      },
      archeology: {
        dayKey: keepDayKey,
        extraBoards: prevExtra + 1,
        probes: archeologyConfig.initialProbes,
        perfectClaimed: false,
        cells: rollArcheologyCells(rng),
      },
    },
    {
      at: now,
      text: `archeology: 开启下一层封存扇区（−${cost} 复用点）`,
      tone: 'plain',
    },
  );

  return { save: nextSave, error: null };
}

/**
 * 计算指定格子周围 8 邻域（上下左右及四个对角）的宝藏数与屎山陷阱数。
 */
export function adjacentCounts(cells: readonly ArcheologyCell[], index: number): AdjacentCounts {
  const size = archeologyConfig.gridSize;
  if (cells.length !== size * size || !Number.isInteger(index) || index < 0 || index >= cells.length) {
    return { treasures: 0, traps: 0 };
  }

  const row = Math.floor(index / size);
  const col = index % size;
  let treasures = 0;
  let traps = 0;

  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const neighbor = cells[nr * size + nc];
      if (isTreasureKind(neighbor.kind)) {
        treasures += 1;
      } else if (neighbor.kind === 'trap') {
        traps += 1;
      }
    }
  }

  return { treasures, traps };
}

/**
 * 对尚未翻开的格子切换「勿动」红旗标记，不消耗探针。
 * 已翻开或越界时原样返回 save。
 */
export function toggleFlag(save: SaveV10, index: number): SaveV10 {
  const arch = save.archeology;
  if (arch === undefined || !Number.isInteger(index) || index < 0 || index >= arch.cells.length) {
    return save;
  }
  const target = arch.cells[index];
  if (target.dug) {
    return save;
  }
  const cells = arch.cells.map((cell, idx) =>
    idx === index ? { ...cell, flagged: !cell.flagged } : cell,
  );
  return {
    ...save,
    archeology: {
      ...arch,
      cells,
    },
  };
}

/** 检查指定格子能否挖掘；能挖返回 null，否则返回原因。 */
export function digBlockedReason(save: SaveV10, index: number): string | null {
  const arch = save.archeology;
  if (arch === undefined || arch.cells.length === 0) {
    return '扇区尚未初始化';
  }
  if (!Number.isInteger(index) || index < 0 || index >= arch.cells.length) {
    return '格子位置无效';
  }
  const cell = arch.cells[index];
  if (cell.dug) {
    return '这格已经挖过了';
  }
  if (cell.flagged) {
    return '已标勿动，取消标记后才能挖掘';
  }
  if (arch.probes <= 0) {
    return '探针已经用完了';
  }
  return null;
}

/**
 * 挖掘指定格子：
 * - 普通格扣 1 根探针；屎山陷阱额外再扣 1 根（共扣 2 根，最低扣到 0）并写 bad 日志；
 * - 复用点 / 捕获块 / 远古精灵胶囊立即入账（精灵落户 cobol-vault 并追加 caught 事件）；
 * - 若本次挖掘后 6 处遗产全部翻开且未领过全清奖，自动发放完美考古奖并置 perfectClaimed = true。
 */
export function digCell(
  save: SaveV10,
  index: number,
  now: number,
  rng: Rng,
): { save: SaveV10; outcome: DigOutcome | null; error: string | null } {
  const reason = digBlockedReason(save, index);
  if (reason !== null || save.archeology === undefined) {
    return { save, outcome: null, error: reason ?? '扇区尚未初始化' };
  }

  const arch = save.archeology;
  const target = arch.cells[index];
  const rawCost =
    archeologyConfig.digCost + (target.kind === 'trap' ? archeologyConfig.trapExtraCost : 0);
  const nextProbes = Math.max(0, arch.probes - rawCost);
  const probesSpent = arch.probes - nextProbes;

  const updatedCell: ArcheologyCell = { ...target, dug: true, flagged: false };
  const nextCells = arch.cells.map((cell, idx) => (idx === index ? updatedCell : cell));

  let nextSave: SaveV10 = save;
  let pointsGained = 0;
  let blockGained: CatchBlockId | undefined;
  let fossil: Individual | undefined;

  if (target.kind === 'trap') {
    nextSave = withLog(nextSave, {
      at: now,
      text: `archeology: 误触屎山 #${target.hash}「${target.message}」（探针 −${probesSpent}）`,
      tone: 'bad',
    });
  } else if (target.kind === 'points') {
    pointsGained = target.points ?? archeologyConfig.pointsRange.min;
    nextSave = withLog(
      {
        ...nextSave,
        supplies: {
          ...nextSave.supplies,
          points: nextSave.supplies.points + pointsGained,
        },
      },
      {
        at: now,
        text: `archeology: 挖出遗物 #${target.hash} → +${pointsGained} 复用点`,
        tone: 'ok',
      },
    );
  } else if (target.kind === 'block') {
    blockGained = target.blockId ?? archeologyConfig.blockWeights[0].id;
    const blockDef = findCatchBlock(blockGained);
    nextSave = withLog(
      {
        ...nextSave,
        supplies: {
          ...nextSave.supplies,
          blocks: addBundle(nextSave.supplies.blocks, { [blockGained]: 1 }),
        },
      },
      {
        at: now,
        text: `archeology: 挖出封存捕获块 #${target.hash} → ${blockDef.short} ×1`,
        tone: 'ok',
      },
    );
  } else if (target.kind === 'fossil') {
    const creatureId = target.creatureId ?? fallbackFossilCreatureId();
    const uid = makeId(rng);
    const shiny = rollShiny(rng);
    const location = archeologyConfig.fossilLocation;
    const caughtSave = addCaught(nextSave, {
      uid,
      creatureId,
      level: archeologyConfig.fossilLevel,
      exp: 0,
      stage: archeologyConfig.fossilStage,
      traits: rollTraits(rng),
      shiny,
      caughtAt: now,
      location,
      reviewed: false,
    });
    fossil = caughtSave.collection.find((item) => item.uid === uid);
    const withEvent = appendEvent(caughtSave, {
      at: now,
      type: 'caught',
      creatureId,
      uid,
      shiny,
      location,
    });
    nextSave = withLog(withEvent, {
      at: now,
      text: `archeology: 解封远古胶囊 #${target.hash} → ${findCreature(creatureId).name} @${locations[location].name}`,
      tone: 'ok',
    });
  }

  let perfectClaimed = arch.perfectClaimed;
  let perfectBonus = false;
  if (!perfectClaimed && allTreasuresDug(nextCells)) {
    perfectClaimed = true;
    perfectBonus = true;
    const rewardPoints = archeologyConfig.perfectReward.points;
    const rewardBlocks = archeologyConfig.perfectReward.blocks;
    nextSave = withLog(
      {
        ...nextSave,
        supplies: {
          ...nextSave.supplies,
          points: nextSave.supplies.points + rewardPoints,
          blocks: addBundle(nextSave.supplies.blocks, rewardBlocks),
        },
      },
      {
        at: now,
        text: `archeology: 完美考古全清 → +${rewardPoints} 复用点、${bundleText(rewardBlocks)}`,
        tone: 'ok',
      },
    );
  }

  nextSave = {
    ...nextSave,
    archeology: {
      ...arch,
      probes: nextProbes,
      perfectClaimed,
      cells: nextCells,
    },
  };

  return {
    save: nextSave,
    outcome: {
      index,
      cell: updatedCell,
      probesSpent,
      probesLeft: nextProbes,
      pointsGained,
      ...(blockGained !== undefined ? { blockGained } : {}),
      ...(fossil !== undefined ? { fossil } : {}),
      perfectBonus,
    },
    error: null,
  };
}

/** 计算工作台区块展示数据（当天尚未初始化时按今日免费新盘面预览）。 */
export function archeologyBlockView(save: SaveV10, now: number): ArcheologyBlockSummary {
  const today = gameDay(now);
  const arch = save.archeology;
  const activeToday =
    arch !== undefined &&
    arch.cells.length === TOTAL_CELLS &&
    (arch.dayKey === today || (arch.dayKey !== null && today < arch.dayKey));

  if (!activeToday) {
    return {
      probes: archeologyConfig.initialProbes,
      dugTreasures: 0,
      totalTreasures: TREASURE_TOTAL,
      extraBoards: 0,
      extraLeft: archeologyConfig.maxExtraBoards,
      perfectClaimed: false,
    };
  }

  return {
    probes: arch.probes,
    dugTreasures: treasuresDug(arch.cells),
    totalTreasures: treasuresTotal(arch.cells),
    extraBoards: arch.extraBoards,
    extraLeft: Math.max(0, archeologyConfig.maxExtraBoards - arch.extraBoards),
    perfectClaimed: arch.perfectClaimed,
  };
}

function shuffleInPlace<T>(items: T[], rng: Rng): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
}

function shuffledCopy<T>(items: readonly T[], rng: Rng): T[] {
  const copy = [...items];
  shuffleInPlace(copy, rng);
  return copy;
}

function takeMessage(queue: string[], fallbackPool: readonly string[], rng: Rng): string {
  const next = queue.pop();
  return next !== undefined ? next : rng.pick(fallbackPool);
}

function rollUniqueHashes(count: number, rng: Rng): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  while (out.length < count) {
    let hash = '';
    for (let i = 0; i < archeologyConfig.hashLength; i++) {
      hash += HEX_DIGITS[rng.int(0, 15)];
    }
    if (!seen.has(hash)) {
      seen.add(hash);
      out.push(hash);
    }
  }
  return out;
}

function pickWeightedBlock(entries: readonly WeightedBlockEntry[], rng: Rng): CatchBlockId {
  const total = entries.reduce((sum, item) => sum + item.weight, 0);
  let roll = rng.next() * total;
  for (const item of entries) {
    roll -= item.weight;
    if (roll < 0) {
      return item.id;
    }
  }
  return entries[entries.length - 1].id;
}

function fallbackFossilCreatureId(): string {
  const match = creatures.find(
    (creature) =>
      creature.wild && archeologyConfig.fossilRarities.includes(creature.rarity),
  );
  if (!match) {
    throw new Error('找不到符合条件的野生远古精灵');
  }
  return match.id;
}

function withLog(save: SaveV10, entry: LogEntry): SaveV10 {
  return { ...save, log: [entry, ...save.log].slice(0, LOG_LIMIT) };
}
