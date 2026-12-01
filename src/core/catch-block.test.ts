import { describe, expect, it } from 'vitest';
import { captureConfig } from '../data/capture-config';
import { catchBlocks, type CatchBlockDef, type CatchBlockId } from '../data/catch-blocks';
import type { RarityId } from '../data/types';
import {
  blockBlockedReason,
  blockZoneScale,
  canUseBlock,
  captureZoneFactor,
  coversRarity,
  defaultBlock,
  holdChance,
  judgeCatch,
  rollHold,
} from './catch-block';
import { captureZoneWidth, type BattleState } from './battle';
import { createRng, type Rng } from './rng';

const block = (id: CatchBlockId): CatchBlockDef => {
  const found = catchBlocks.find((item) => item.id === id);
  if (found === undefined) throw new Error(`没有捕获块 ${id}`);
  return found;
};

/** 不能越级的捕获块（配置里现在没有这种块，用来测 reachUp 为 false 的规则）。 */
const noReach: CatchBlockDef = { ...block('typo'), reachUp: false };

/** 不允许被调用的随机数：判定区没中或接不住时，不应该掷按住的骰子。 */
const noRoll: Rng = {
  next: () => {
    throw new Error('不应该抽随机数');
  },
  int: () => {
    throw new Error('不应该抽随机数');
  },
  pick: () => {
    throw new Error('不应该抽随机数');
  },
  chance: () => {
    throw new Error('不应该掷按住的骰子');
  },
};

/** 掷骰的结果固定为 value 的随机数。 */
const fixedChance = (value: boolean): Rng => ({
  ...noRoll,
  chance: () => value,
});

describe('coversRarity / canUseBlock / defaultBlock（E20、E21、09 R37、R38）', () => {
  it('等级不低于稀有度序号才够用', () => {
    expect(coversRarity(block('typo'), 'debug')).toBe(true);
    expect(coversRarity(block('typo'), 'info')).toBe(false);
    expect(coversRarity(block('throwable'), 'error')).toBe(true);
    expect(coversRarity(block('throwable'), 'fatal')).toBe(false);
    expect(coversRarity(block('catch-all'), 'fatal')).toBe(true);
  });

  it('五种都能越级硬接（拼写块 2026-12-01 起也能）；reachUp 为 false 的块不能', () => {
    expect(canUseBlock(block('typo'), 'debug')).toBe(true);
    expect(canUseBlock(block('typo'), 'fatal')).toBe(true);
    expect(canUseBlock(block('runtime'), 'fatal')).toBe(true);
    expect(canUseBlock(block('throwable'), 'fatal')).toBe(true);
    expect(canUseBlock(noReach, 'info')).toBe(false);
  });

  it('默认选中刚好够用的那一级', () => {
    const expected: Record<RarityId, CatchBlockId> = {
      debug: 'typo',
      info: 'runtime',
      warn: 'exception',
      error: 'throwable',
      fatal: 'catch-all',
    };
    for (const rarity of Object.keys(expected) as RarityId[]) {
      expect(defaultBlock(rarity).id).toBe(expected[rarity]);
    }
  });
});

describe('blockBlockedReason', () => {
  it('能用（含越级）返回 null', () => {
    expect(blockBlockedReason(block('throwable'), 'error')).toBeNull();
    expect(blockBlockedReason(block('catch-all'), 'debug')).toBeNull();
    expect(blockBlockedReason(block('runtime'), 'error')).toBeNull();
  });

  it('接不住时写出需要的最低一级', () => {
    expect(blockBlockedReason(block('typo'), 'error')).toBeNull();
    expect(blockBlockedReason(noReach, 'error')).toBe(
      '接不住 ERROR 级，需要 catch (Throwable) 以上',
    );
  });
});

describe('blockZoneScale（2026-12-01：拼写块越级断点变小）', () => {
  it('拼写块每差一级 × 0.3，够用时为 1', () => {
    expect(blockZoneScale(block('typo'), 'debug')).toBe(1);
    expect(blockZoneScale(block('typo'), 'info')).toBeCloseTo(0.3);
    expect(blockZoneScale(block('typo'), 'fatal')).toBeCloseTo(0.3 ** 4);
  });

  it('其余捕获块越级也不缩（代价在按住概率上）', () => {
    expect(blockZoneScale(block('runtime'), 'fatal')).toBe(1);
    expect(blockZoneScale(block('catch-all'), 'debug')).toBe(1);
  });
});

describe('captureZoneFactor（E24）', () => {
  it('满血 0.6，半血 1.1，残血接近 1.6', () => {
    expect(captureZoneFactor(1)).toBeCloseTo(0.6);
    expect(captureZoneFactor(0.5)).toBeCloseTo(1.1);
    expect(captureZoneFactor(0.025)).toBeCloseTo(1.575);
    expect(captureZoneFactor(0)).toBeCloseTo(1.6);
  });

  it('剩余体力比例裁到 0–1', () => {
    expect(captureZoneFactor(1.5)).toBeCloseTo(0.6);
    expect(captureZoneFactor(-0.5)).toBeCloseTo(1.6);
  });
});

describe('holdChance（E25）', () => {
  const chance = (rarity: RarityId, id: CatchBlockId, hpRatio: number, hasStatus = false): number =>
    holdChance({ rarity, hpRatio, hasStatus, block: block(id) });

  it('拼写块越级：按住概率每差一级 × 0.3（断点也变小）；不能越级的块为 0', () => {
    expect(chance('error', 'typo', 1)).toBeCloseTo(0.3 * 0.3 ** 3);
    // (0.5 + 0.5 + 0.1) × 0.3 = 0.33
    expect(chance('info', 'typo', 0, true)).toBeCloseTo(0.33);
    expect(holdChance({ rarity: 'info', hpRatio: 1, hasStatus: false, block: noReach })).toBe(0);
  });

  it('越级硬接每差一级 × 0.2（09 R37）', () => {
    expect(chance('warn', 'runtime', 1)).toBeCloseTo(0.4 * 0.2);
    expect(chance('fatal', 'runtime', 1)).toBeCloseTo(0.2 * 0.2 ** 3);
    // (0.2 + 0.5 × 0.9 + 0.1) × 0.2 = 0.15
    expect(chance('fatal', 'throwable', 0.1, true)).toBeCloseTo(0.15);
  });

  it('满血、刚好够用：就是稀有度的基础按住率', () => {
    expect(chance('debug', 'typo', 1)).toBeCloseTo(0.6);
    expect(chance('info', 'runtime', 1)).toBeCloseTo(0.5);
    expect(chance('warn', 'exception', 1)).toBeCloseTo(0.4);
    expect(chance('error', 'throwable', 1)).toBeCloseTo(0.3);
    expect(chance('fatal', 'catch-all', 1)).toBeCloseTo(0.2);
  });

  it('残血加成：剩余体力越少越容易按住（+0.5 × 已损失比例）', () => {
    // ERROR 三成血：0.3 + 0.5 × 0.7 = 0.65
    expect(chance('error', 'throwable', 0.3)).toBeCloseTo(0.65);
  });

  it('有状态加 0.1', () => {
    expect(chance('error', 'throwable', 1, true)).toBeCloseTo(0.4);
  });

  it('每高出一级 × 0.9', () => {
    expect(chance('debug', 'runtime', 1)).toBeCloseTo(0.54);
    expect(chance('debug', 'catch-all', 1)).toBeCloseTo(0.6 * 0.9 ** 4);
  });

  it('残血、有状态、高级别一起算，再乘 0.9^高出的等级', () => {
    // (0.3 + 0.5 × 0.7 + 0.1) × 0.9 = 0.675
    expect(chance('error', 'catch-all', 0.3, true)).toBeCloseTo(0.675);
  });

  it('上限 0.95：空血、有状态、刚好够用的 DEBUG 也不会超过', () => {
    expect(chance('debug', 'typo', 0, true)).toBe(0.95);
  });

  it('剩余体力比例超出 0–1 时裁到 0–1', () => {
    expect(chance('error', 'throwable', 2)).toBeCloseTo(0.3);
    expect(chance('error', 'throwable', -1)).toBeCloseTo(0.8);
  });
});

describe('rollHold', () => {
  it('概率 0 必定失败，概率 1 必定成功', () => {
    const rng = createRng(7);
    for (let i = 0; i < 50; i += 1) {
      expect(rollHold(0, rng)).toBe(false);
      expect(rollHold(1, rng)).toBe(true);
    }
  });

  it('同一个种子的结果一样', () => {
    const first = Array.from({ length: 20 }, (_, i) => rollHold(0.5, createRng(42 + i)));
    const second = Array.from({ length: 20 }, (_, i) => rollHold(0.5, createRng(42 + i)));
    expect(second).toEqual(first);
  });
});

describe('judgeCatch（E23 两步判定）', () => {
  const base = { rarity: 'debug' as RarityId, hpRatio: 1, hasStatus: false };

  it('判定区没中：不掷骰，直接没接住', () => {
    expect(judgeCatch({ ...base, zoneHit: false, block: block('typo') }, noRoll)).toBe('zone-miss');
  });

  it('越级硬接：照常掷按住', () => {
    const input = { zoneHit: true, rarity: 'error' as RarityId, hpRatio: 1, hasStatus: false };
    expect(judgeCatch({ ...input, block: block('exception') }, fixedChance(true))).toBe('caught');
    expect(judgeCatch({ ...input, block: block('runtime') }, fixedChance(false))).toBe(
      'broke-free',
    );
  });

  it('接不住（不能越级的块等级不够）：不掷骰，按住直接失败', () => {
    expect(
      judgeCatch(
        { zoneHit: true, rarity: 'error', hpRatio: 1, hasStatus: false, block: noReach },
        noRoll,
      ),
    ).toBe('too-small');
  });

  it('拼写块越级：照常掷按住', () => {
    const input = { zoneHit: true, rarity: 'error' as RarityId, hpRatio: 1, hasStatus: false };
    expect(judgeCatch({ ...input, block: block('typo') }, fixedChance(true))).toBe('caught');
  });

  it('接住且按住：抓到；没按住：挣脱了', () => {
    expect(judgeCatch({ ...base, zoneHit: true, block: block('typo') }, fixedChance(true))).toBe(
      'caught',
    );
    expect(judgeCatch({ ...base, zoneHit: true, block: block('typo') }, fixedChance(false))).toBe(
      'broke-free',
    );
  });

  it('调试的「按住判定必定成功」：不掷骰，直接抓到；接不住的仍然不行', () => {
    expect(judgeCatch({ ...base, zoneHit: true, block: block('typo'), forced: true }, noRoll)).toBe(
      'caught',
    );
    expect(
      judgeCatch(
        {
          zoneHit: true,
          rarity: 'error',
          hpRatio: 1,
          hasStatus: false,
          block: noReach,
          forced: true,
        },
        noRoll,
      ),
    ).toBe('too-small');
  });
});

describe('拼写块越级比运行时捕获块难抓（2026-12-01）', () => {
  it('INFO 到 FATAL，满血直接捕捉时每次打断点的成功率（命中率按 判定区 × 3 粗算）都低于运行时', () => {
    const perTry = (rarity: RarityId, id: CatchBlockId): number => {
      const b = block(id);
      const zone = captureConfig[rarity].zoneWidth * captureZoneFactor(1) * blockZoneScale(b, rarity);
      const hold = holdChance({ rarity, hpRatio: 1, hasStatus: false, block: b });
      return Math.min(1, zone * 3) * hold;
    };
    for (const rarity of ['info', 'warn', 'error', 'fatal'] as const) {
      expect(perTry(rarity, 'typo')).toBeLessThan(perTry(rarity, 'runtime'));
    }
  });
});

describe('E28 设计目标（按每次停笔命中率 = min(1, 判定区宽度 × 3) 粗算）', () => {
  /** 三次机会里至少抓到一次的概率：每次 = 命中率 × 按住概率，按刚好够用的捕获块算。 */
  const threeTries = (zoneWidth: number, rarity: RarityId, hpRatio: number): number => {
    const hit = Math.min(1, zoneWidth * 3);
    const hold = holdChance({ rarity, hpRatio, hasStatus: false, block: defaultBlock(rarity) });
    return 1 - (1 - hit * hold) ** 3;
  };

  /** 直接捕捉按满血算：判定区 = 基础宽度 × 满血时的体力系数。 */
  const direct = (rarity: RarityId): number =>
    threeTries(captureConfig[rarity].zoneWidth * captureZoneFactor(1), rarity, 1);

  /** 战斗里野生方剩 hpRatio 的体力时的判定区（captureZoneWidth）。 */
  const battleZone = (rarity: RarityId, hpRatio: number): number => {
    const state = {
      wild: { hp: hpRatio * 100, stats: { hp: 100 } },
    } as BattleState;
    return captureZoneWidth(captureConfig[rarity].zoneWidth, state);
  };

  it('满血直接抓 DEBUG：三次大约七成（0.55–0.85）', () => {
    const p = direct('debug');
    expect(p).toBeGreaterThan(0.55);
    expect(p).toBeLessThan(0.85);
  });

  it('满血直接抓 WARN：大约三成（0.2–0.45）', () => {
    const p = direct('warn');
    expect(p).toBeGreaterThan(0.2);
    expect(p).toBeLessThan(0.45);
  });

  it('满血直接抓 ERROR：低于两成', () => {
    expect(direct('error')).toBeLessThan(0.2);
  });

  it('ERROR 打到三成血，用刚好够用的捕获块：六成以上', () => {
    expect(threeTries(battleZone('error', 0.3), 'error', 0.3)).toBeGreaterThan(0.6);
  });
});

describe('09 R40 越级硬接的数字核对（同 E28 粗算，打残到一成血、三次机会）', () => {
  const battleZone = (rarity: RarityId, hpRatio: number): number => {
    const state = { wild: { hp: hpRatio * 100, stats: { hp: 100 } } } as BattleState;
    return captureZoneWidth(captureConfig[rarity].zoneWidth, state);
  };
  const hold = (rarity: RarityId, id: CatchBlockId): number =>
    holdChance({ rarity, hpRatio: 0.1, hasStatus: false, block: block(id) });
  const threeTries = (rarity: RarityId, id: CatchBlockId): number => {
    const hit = Math.min(1, battleZone(rarity, 0.1) * 3);
    return 1 - (1 - hit * hold(rarity, id)) ** 3;
  };
  /** 复用点兑换价（09 R14）：抓一只平均扣的块 = 1 ÷ 接住后按住的概率。 */
  const price: Record<CatchBlockId, number> = {
    typo: 0,
    runtime: 4,
    exception: 10,
    throwable: 40,
    'catch-all': 120,
  };
  const costPerCatch = (rarity: RarityId, id: CatchBlockId): number => price[id] / hold(rarity, id);

  it('运行时抓 WARN 约四成，异常抓 ERROR 两到三成，全量抓 FATAL 一到两成', () => {
    expect(threeTries('warn', 'runtime')).toBeGreaterThan(0.3);
    expect(threeTries('warn', 'runtime')).toBeLessThan(0.5);
    expect(threeTries('error', 'exception')).toBeGreaterThan(0.2);
    expect(threeTries('error', 'exception')).toBeLessThan(0.3);
    expect(threeTries('fatal', 'throwable')).toBeGreaterThan(0.1);
    expect(threeTries('fatal', 'throwable')).toBeLessThan(0.2);
  });

  it('越级抓一只比用刚好够用的块更贵', () => {
    const pairs: [RarityId, CatchBlockId][] = [
      ['warn', 'runtime'],
      ['error', 'exception'],
      ['error', 'runtime'],
      ['fatal', 'throwable'],
      ['fatal', 'exception'],
    ];
    for (const [rarity, id] of pairs) {
      expect(costPerCatch(rarity, id)).toBeGreaterThan(
        costPerCatch(rarity, defaultBlock(rarity).id),
      );
    }
  });
});
