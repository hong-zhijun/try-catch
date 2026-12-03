import { describe, expect, it } from 'vitest';
import { archeologyConfig } from '../data/archeology-config';
import { creatures } from '../data/creatures';
import {
  adjacentCounts,
  archeologyBlockView,
  digCell,
  ensureArcheologyBoard,
  isTreasureKind,
  resetArcheologyBoard,
  toggleFlag,
  TOTAL_CELLS,
  TREASURE_TOTAL,
} from './archeology';
import { createRng } from './rng';
import { newSave, parseSave, type ArcheologyCell, type ArcheologyCellKind, type SaveV10 } from './save';
import { gameDay } from './supply';

const DAY_1_NOON = Date.UTC(2026, 11, 3, 12, 0, 0);
const DAY_2_NOON = DAY_1_NOON + 86_400_000;

function makeBaseSave(seed = 42, points = 100): SaveV10 {
  const rng = createRng(seed);
  const save = newSave(DAY_1_NOON, rng);
  return {
    ...save,
    supplies: {
      ...save.supplies,
      points,
    },
  };
}

function makeBlankCell(index: number, kind: ArcheologyCellKind = 'empty'): ArcheologyCell {
  const hex = index.toString(16).padStart(7, '0');
  const base: ArcheologyCell = {
    hash: hex,
    kind,
    message: `msg-${index}`,
    dug: false,
    flagged: false,
  };
  if (kind === 'points') return { ...base, points: 15 };
  if (kind === 'block') return { ...base, blockId: 'runtime' };
  if (kind === 'fossil') {
    const wildWarn = creatures.find((c) => c.wild && c.rarity === 'warn');
    return { ...base, creatureId: wildWarn?.id ?? '005' };
  }
  return base;
}

describe('ensureArcheologyBoard & rollArcheologyCells', () => {
  it('按配置生成 25 格盘面、唯一 7 位 hash、对应类型载荷及 12 根探针', () => {
    const rng = createRng(1001);
    const save = ensureArcheologyBoard(makeBaseSave(1), DAY_1_NOON, rng);
    const arch = save.archeology;
    expect(arch).toBeDefined();
    if (!arch) return;

    expect(arch.dayKey).toBe(gameDay(DAY_1_NOON));
    expect(arch.extraBoards).toBe(0);
    expect(arch.probes).toBe(archeologyConfig.initialProbes);
    expect(arch.perfectClaimed).toBe(false);
    expect(arch.cells).toHaveLength(TOTAL_CELLS);

    const hashes = new Set(arch.cells.map((c) => c.hash));
    expect(hashes.size).toBe(TOTAL_CELLS);
    for (const cell of arch.cells) {
      expect(cell.hash).toMatch(/^[0-9a-f]{7}$/);
      expect(cell.dug).toBe(false);
      expect(cell.flagged).toBe(false);
      expect(archeologyConfig.messages[cell.kind]).toContain(cell.message);
    }

    const byKind = (kind: ArcheologyCellKind) => arch.cells.filter((c) => c.kind === kind);
    const pointsCells = byKind('points');
    const blockCells = byKind('block');
    const fossilCells = byKind('fossil');
    const trapCells = byKind('trap');
    const emptyCells = byKind('empty');

    expect(pointsCells).toHaveLength(archeologyConfig.counts.points);
    expect(blockCells).toHaveLength(archeologyConfig.counts.block);
    expect(fossilCells).toHaveLength(archeologyConfig.counts.fossil);
    expect(trapCells).toHaveLength(archeologyConfig.counts.trap);
    expect(emptyCells).toHaveLength(archeologyConfig.counts.empty);

    for (const cell of pointsCells) {
      expect(cell.points).toBeGreaterThanOrEqual(archeologyConfig.pointsRange.min);
      expect(cell.points).toBeLessThanOrEqual(archeologyConfig.pointsRange.max);
    }
    const validBlockIds = archeologyConfig.blockWeights.map((w) => w.id);
    for (const cell of blockCells) {
      expect(validBlockIds).toContain(cell.blockId);
    }
    for (const cell of fossilCells) {
      const def = creatures.find((c) => c.id === cell.creatureId);
      expect(def).toBeDefined();
      expect(def?.wild).toBe(true);
      expect(archeologyConfig.fossilRarities).toContain(def?.rarity);
    }

    expect(parseSave(save, DAY_1_NOON)).not.toBeNull();
  });

  it('同一游戏日重复调用返回原对象引用，跨天自动免费刷新并清零额外次数', () => {
    const rng = createRng(2026);
    const first = ensureArcheologyBoard(makeBaseSave(2, 100), DAY_1_NOON, rng);
    const sameDay = ensureArcheologyBoard(first, DAY_1_NOON + 3600_000, rng);
    expect(sameDay).toBe(first);

    const resetOnce = resetArcheologyBoard(first, DAY_1_NOON + 7200_000, rng);
    expect(resetOnce.error).toBeNull();
    expect(resetOnce.save.archeology?.extraBoards).toBe(1);

    const nextDay = ensureArcheologyBoard(resetOnce.save, DAY_2_NOON, rng);
    expect(nextDay.archeology?.dayKey).toBe(gameDay(DAY_2_NOON));
    expect(nextDay.archeology?.extraBoards).toBe(0);
    expect(nextDay.archeology?.probes).toBe(archeologyConfig.initialProbes);
  });
});

describe('resetArcheologyBoard', () => {
  it('扣 30 复用点重开盘面，每天最多额外开启 2 次，点数不足时拒绝', () => {
    const rng = createRng(303);
    const poor = ensureArcheologyBoard(makeBaseSave(3, 20), DAY_1_NOON, rng);
    const poorRes = resetArcheologyBoard(poor, DAY_1_NOON, rng);
    expect(poorRes.error).toBe('复用点不够');
    expect(poorRes.save).toBe(poor);

    let save = ensureArcheologyBoard(makeBaseSave(4, 100), DAY_1_NOON, rng);
    const r1 = resetArcheologyBoard(save, DAY_1_NOON, rng);
    expect(r1.error).toBeNull();
    save = r1.save;
    expect(save.supplies.points).toBe(70);
    expect(save.archeology?.extraBoards).toBe(1);

    const r2 = resetArcheologyBoard(save, DAY_1_NOON, rng);
    expect(r2.error).toBeNull();
    save = r2.save;
    expect(save.supplies.points).toBe(40);
    expect(save.archeology?.extraBoards).toBe(2);

    const r3 = resetArcheologyBoard(save, DAY_1_NOON, rng);
    expect(r3.error).toBe('今天额外开启扇区的次数用完了');
    expect(r3.save).toBe(save);
    expect(save.supplies.points).toBe(40);
  });
});

describe('adjacentCounts', () => {
  it('准确统计 8 邻域里的遗产与陷阱数量，且左右边缘不会跨行串格', () => {
    const cells = Array.from({ length: TOTAL_CELLS }, (_, idx) => makeBlankCell(idx, 'empty'));
    // (0, 1) -> idx 1: points (宝)
    cells[1] = makeBlankCell(1, 'points');
    // (1, 0) -> idx 5: block (宝)
    cells[5] = makeBlankCell(5, 'block');
    // (1, 1) -> idx 6: trap (雷)
    cells[6] = makeBlankCell(6, 'trap');
    // (0, 4) -> idx 4: fossil (宝)，用来验证下一行左边缘 (1, 0)=idx 5 不会误把 idx 4 算进邻域
    cells[4] = makeBlankCell(4, 'fossil');

    // 左上角 (0,0)=idx 0 的邻域是 idx 1, 5, 6 → 2 宝 1 雷
    expect(adjacentCounts(cells, 0)).toEqual({ treasures: 2, traps: 1 });
    // 左边缘 (1,0)=idx 5 的邻域含 idx 0, 1, 6, 10, 11 → 只有 idx 1 是宝、idx 6 是雷（不含右上角 idx 4）
    expect(adjacentCounts(cells, 5)).toEqual({ treasures: 1, traps: 1 });
    // 右上角 (0,4)=idx 4 的邻域是 idx 3, 8, 9 → 0 宝 0 雷
    expect(adjacentCounts(cells, 4)).toEqual({ treasures: 0, traps: 0 });
  });
});

describe('toggleFlag & digCell', () => {
  it('插旗不耗探针且阻止挖掘，取消插旗后可正常挖掘，已翻开格不能再插旗', () => {
    const rng = createRng(555);
    const base = ensureArcheologyBoard(makeBaseSave(5, 50), DAY_1_NOON, rng);
    const flagged = toggleFlag(base, 0);
    expect(flagged.archeology?.cells[0].flagged).toBe(true);
    expect(flagged.archeology?.probes).toBe(archeologyConfig.initialProbes);

    const blocked = digCell(flagged, 0, DAY_1_NOON, rng);
    expect(blocked.outcome).toBeNull();
    expect(blocked.error).toContain('勿动');
    expect(blocked.save).toBe(flagged);

    const unflagged = toggleFlag(flagged, 0);
    expect(unflagged.archeology?.cells[0].flagged).toBe(false);

    const dug = digCell(unflagged, 0, DAY_1_NOON, rng);
    expect(dug.outcome).not.toBeNull();
    expect(dug.save.archeology?.cells[0].dug).toBe(true);

    const tryFlagAfterDig = toggleFlag(dug.save, 0);
    expect(tryFlagAfterDig).toBe(dug.save);
  });

  it('挖到屎山陷阱扣 2 根探针并写 bad 日志，剩余 1 根探针踩雷时最低扣到 0', () => {
    const rng = createRng(777);
    const cells = Array.from({ length: TOTAL_CELLS }, (_, idx) => makeBlankCell(idx, 'empty'));
    cells[2] = makeBlankCell(2, 'trap');
    cells[3] = makeBlankCell(3, 'trap');

    let save: SaveV10 = {
      ...makeBaseSave(6, 50),
      archeology: {
        dayKey: gameDay(DAY_1_NOON),
        extraBoards: 0,
        probes: 3,
        perfectClaimed: false,
        cells,
      },
    };

    const firstTrap = digCell(save, 2, DAY_1_NOON, rng);
    expect(firstTrap.outcome?.probesSpent).toBe(2);
    expect(firstTrap.outcome?.probesLeft).toBe(1);
    expect(firstTrap.save.log[0].tone).toBe('bad');
    save = firstTrap.save;

    // 只剩 1 根探针时再踩雷，扣到 0 而不是负数
    const secondTrap = digCell(save, 3, DAY_1_NOON, rng);
    expect(secondTrap.outcome?.probesSpent).toBe(1);
    expect(secondTrap.outcome?.probesLeft).toBe(0);
    expect(secondTrap.save.archeology?.probes).toBe(0);

    // 探针为 0 后不能再挖
    const noProbes = digCell(secondTrap.save, 0, DAY_1_NOON, rng);
    expect(noProbes.outcome).toBeNull();
    expect(noProbes.error).toContain('探针');
  });

  it('挖齐全部 6 处遗产时兑现点数、捕获块、远古精灵胶囊（cobol-vault）并发放完美考古全清奖', () => {
    const rng = createRng(999);
    const base = ensureArcheologyBoard(makeBaseSave(7, 0), DAY_1_NOON, rng);
    let save = base;
    const initialCollectionCount = save.collection.length;
    const initialEventsCount = save.events.length;
    const initialExceptionBlocks = save.supplies.blocks.exception;

    const treasureIndices = (save.archeology?.cells ?? [])
      .map((cell, idx) => (isTreasureKind(cell.kind) ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(treasureIndices).toHaveLength(TREASURE_TOTAL);

    let sumCellPoints = 0;
    let dugBlockId: string | undefined;
    let fossilFound = false;

    treasureIndices.forEach((cellIdx, step) => {
      const target = save.archeology?.cells[cellIdx];
      if (target?.kind === 'points') {
        sumCellPoints += target.points ?? 0;
      } else if (target?.kind === 'block' && dugBlockId === undefined) {
        dugBlockId = target.blockId;
      }

      const res = digCell(save, cellIdx, DAY_1_NOON + step * 1000, rng);
      expect(res.error).toBeNull();
      expect(res.outcome).not.toBeNull();

      const isLastTreasure = step === treasureIndices.length - 1;
      expect(res.outcome?.perfectBonus).toBe(isLastTreasure);

      if (res.outcome?.fossil !== undefined) {
        fossilFound = true;
        expect(res.outcome.fossil.level).toBe(archeologyConfig.fossilLevel);
        expect(res.outcome.fossil.stage).toBe('alpha');
        expect(res.outcome.fossil.location).toBe('cobol-vault');
      }
      save = res.save;
    });

    expect(fossilFound).toBe(true);
    expect(save.collection).toHaveLength(initialCollectionCount + 1);
    expect(save.events).toHaveLength(initialEventsCount + 1);
    const lastEvent = save.events[save.events.length - 1];
    expect(lastEvent.type).toBe('caught');
    expect(lastEvent.location).toBe('cobol-vault');

    // 复用点 = 3 格遗物点数之和 + 完美考古奖 25 点
    expect(save.supplies.points).toBe(sumCellPoints + archeologyConfig.perfectReward.points);
    // 完美考古奖至少加了 1 个 exception 块
    expect(save.supplies.blocks.exception).toBeGreaterThanOrEqual(initialExceptionBlocks + 1);
    expect(save.archeology?.perfectClaimed).toBe(true);

    // 继续挖普通空提交不会重复发放完美考古奖
    const emptyIdx = (save.archeology?.cells ?? []).findIndex((c) => c.kind === 'empty');
    const pointsBeforeExtraDig = save.supplies.points;
    const afterEmpty = digCell(save, emptyIdx, DAY_1_NOON + 10_000, rng);
    expect(afterEmpty.outcome?.perfectBonus).toBe(false);
    expect(afterEmpty.save.supplies.points).toBe(pointsBeforeExtraDig);

    // 完整存档必须通过 parseSave 严格校验
    expect(parseSave(afterEmpty.save, DAY_1_NOON + 10_000)).not.toBeNull();

    // 工作台摘要同步反映全清状态
    const summary = archeologyBlockView(afterEmpty.save, DAY_1_NOON + 10_000);
    expect(summary.dugTreasures).toBe(TREASURE_TOTAL);
    expect(summary.perfectClaimed).toBe(true);
  });
});
