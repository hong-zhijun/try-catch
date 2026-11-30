import { describe, expect, it } from 'vitest';
import { supplyConfig } from '../data/supply-config';
import { createRng } from './rng';
import { migrate, newSave, parseSave, SAVE_VERSION, type Individual, type SaveV9 } from './save';
import { skillFieldsOf } from './stats';
import {
  archive,
  archiveBlockedReason,
  batchArchivePlan,
  blockCount,
  bundleText,
  claimableDays,
  claimSupplies,
  daysToBonus,
  exchange,
  gameDay,
  preciousReasons,
  spendBlock,
  streakAfterClaim,
} from './supply';

/** 2026-11-30 是周一。 */
function at(day: number, hour: number, minute = 0): number {
  return new Date(2026, 10, day, hour, minute).getTime();
}
const NOW = at(30, 9);

function ind(overrides: Partial<Individual> & Pick<Individual, 'uid'>): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 5;
  return {
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    ...skillFieldsOf(creatureId, level),
    ...overrides,
  };
}

function fresh(): SaveV9 {
  return newSave(NOW, createRng(7));
}

function withSupplies(save: SaveV9, patch: Partial<SaveV9['supplies']>): SaveV9 {
  return { ...save, supplies: { ...save.supplies, ...patch } };
}

describe('gameDay（R9）', () => {
  it('6:00 之前算前一天，6:00 起算新的一天', () => {
    expect(gameDay(at(30, 5, 59))).toBe(gameDay(at(29, 23)));
    expect(gameDay(at(30, 6))).toBe(gameDay(at(29, 23)) + 1);
    expect(gameDay(at(30, 23, 59))).toBe(gameDay(at(30, 6)));
  });
});

describe('入职礼包（R12）', () => {
  it('新存档带入职礼包、没领过', () => {
    const save = fresh();
    expect(save.supplies.blocks).toEqual({
      typo: 0,
      runtime: 10,
      exception: 5,
      throwable: 2,
      'catch-all': 0,
    });
    expect(save.supplies.points).toBe(0);
    expect(save.supplies.lastClaimDay).toBeNull();
  });

  it('v6 存档升级时补上入职礼包', () => {
    const v6 = { ...fresh(), version: 6 } as Record<string, unknown>;
    delete v6.supplies;
    const migrated = migrate(v6, NOW, createRng(1));
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.supplies.blocks.runtime).toBe(10);
    expect(migrated.collection).toHaveLength(1);
  });

  it('数量不是非负整数的存档是坏档', () => {
    const bad = withSupplies(fresh(), { points: -1 });
    expect(parseSave(bad, NOW)).toBeNull();
    const bad2 = withSupplies(fresh(), { blocks: { ...fresh().supplies.blocks, runtime: 1.5 } });
    expect(parseSave(bad2, NOW)).toBeNull();
  });
});

describe('每日领用（R4、R5、R10、R11、R17、R18）', () => {
  it('第一次领 1 份，连续第 1 天，写日志', () => {
    const result = claimSupplies(fresh(), NOW);
    expect(result).not.toBeNull();
    const { save, report } = result!;
    expect(report).toMatchObject({ days: 1, streak: 1, bonuses: 0 });
    expect(save.supplies.blocks.runtime).toBe(10 + 5);
    expect(save.supplies.blocks.exception).toBe(5 + 2);
    expect(save.supplies.lastClaimDay).toBe(gameDay(NOW));
    expect(save.log[0].text).toBe('领用：Runtime ×5、Exception ×2');
  });

  it('同一天不能再领；时钟拨回到上次之前也不能领', () => {
    const once = claimSupplies(fresh(), NOW)!.save;
    expect(claimableDays(once, at(30, 23))).toBe(0);
    expect(claimSupplies(once, at(30, 23))).toBeNull();
    expect(claimableDays(once, at(28, 10))).toBe(0);
  });

  it('周五领了，周一补领周六、周日、周一三份，连续不断', () => {
    const friday = withSupplies(fresh(), { lastClaimDay: gameDay(at(27, 9)), streak: 2 });
    expect(claimableDays(friday, NOW)).toBe(3);
    const { save, report } = claimSupplies(friday, NOW)!;
    expect(report).toMatchObject({ days: 3, streak: 5, bonuses: 1 });
    expect(save.supplies.blocks.runtime).toBe(10 + 15);
    expect(save.supplies.blocks.throwable).toBe(2 + 1);
    expect(save.log[0].text).toBe('领用：Runtime ×15、Exception ×6，连续第 5 天：Throwable ×1');
  });

  it('隔了超过 3 天：只补 3 份，连续断掉，今天算第 1 天，没有奖励', () => {
    const old = withSupplies(fresh(), { lastClaimDay: gameDay(NOW) - 10, streak: 4 });
    expect(claimableDays(old, NOW)).toBe(supplyConfig.maxBackfillDays);
    expect(streakAfterClaim(old, NOW)).toBe(1);
    const { report } = claimSupplies(old, NOW)!;
    expect(report).toMatchObject({ days: 3, streak: 1, bonuses: 0 });
  });

  it('第 5、10 天有奖励；daysToBonus 算还差几天', () => {
    const day4 = withSupplies(fresh(), { lastClaimDay: gameDay(NOW) - 1, streak: 9 });
    expect(claimSupplies(day4, NOW)!.report.bonuses).toBe(1);
    expect(daysToBonus(5)).toBe(0);
    expect(daysToBonus(3)).toBe(2);
    expect(daysToBonus(6)).toBe(4);
  });
});

describe('扣块（R3）', () => {
  it('有数量的减一；不限量的、已经是 0 的不变', () => {
    const save = fresh();
    expect(spendBlock(save, 'runtime').supplies.blocks.runtime).toBe(9);
    expect(spendBlock(save, 'typo')).toBe(save);
    expect(spendBlock(save, 'catch-all')).toBe(save);
    expect(blockCount(save, 'typo')).toBe(Infinity);
    expect(blockCount(save, 'throwable')).toBe(2);
  });
});

describe('兑换（R14）', () => {
  it('扣复用点、加捕获块、写日志', () => {
    const save = exchange(withSupplies(fresh(), { points: 45 }), 'throwable', 1, NOW);
    expect(save.supplies.points).toBe(5);
    expect(save.supplies.blocks.throwable).toBe(3);
    expect(save.log[0].text).toContain('Throwable ×1');
  });

  it('点数不够、拼写捕获块、数量不对时抛错', () => {
    const save = withSupplies(fresh(), { points: 3 });
    expect(() => exchange(save, 'runtime', 1, NOW)).toThrow('复用点不够');
    expect(() => exchange(save, 'typo', 1, NOW)).toThrow();
    expect(() => exchange(save, 'runtime', 0, NOW)).toThrow();
  });
});

describe('归档（R6、R7、R13、R25）', () => {
  const base = (): SaveV9 => {
    const save = fresh();
    return {
      ...save,
      collection: [
        ...save.collection,
        ind({ uid: 'a1', creatureId: '001' }),
        ind({ uid: 'a2', creatureId: '001' }),
        ind({ uid: 'b1', creatureId: '002' }),
        ind({ uid: 'c1', creatureId: '003' }),
        ind({ uid: 'c2', creatureId: '003' }),
      ],
    };
  };

  it('按稀有度加复用点，个体从收藏里消失，写一条合并的日志', () => {
    const { save, points } = archive(base(), ['a1', 'c1'], NOW);
    expect(points).toBe(supplyConfig.archivePoints.debug + supplyConfig.archivePoints.error);
    expect(save.supplies.points).toBe(points);
    expect(save.collection.map((item) => item.uid)).not.toContain('a1');
    expect(save.log[0].text).toMatch(/^archived: .+ ×1、.+ ×1 → \+21 复用点$/);
  });

  it('每种至少留一只', () => {
    expect(archiveBlockedReason(base(), ['b1'])).toBe('每种至少要留一只');
    expect(archiveBlockedReason(base(), ['a1', 'a2'])).toBe('每种至少要留一只');
    expect(() => archive(base(), ['b1'], NOW)).toThrow();
  });

  it('队伍、防守队、交换中的不能归档', () => {
    const save = { ...base(), team: ['a1'], defense: ['c1'] };
    expect(archiveBlockedReason(save, ['a1'])).toBe('在出战队伍里');
    expect(archiveBlockedReason(save, ['c1'])).toBe('在防守队里');
    expect(archiveBlockedReason(save, ['a2'], ['a2'])).toBe('交换中');
    expect(archiveBlockedReason(save, ['a2'])).toBeNull();
  });

  it('珍贵的原因：闪光、升过阶、Lv.20 以上', () => {
    expect(preciousReasons(ind({ uid: 'x' }))).toEqual([]);
    expect(preciousReasons(ind({ uid: 'x', shiny: true, stage: 'beta', level: 20 }))).toEqual([
      '闪光',
      '升过阶',
      'Lv.20',
    ]);
  });
});

describe('一键归档重复（R24）', () => {
  it('每种留等级最高的一只；队伍里有一只时普通的全归档；珍贵的不进清单', () => {
    const save = fresh();
    const plan = batchArchivePlan({
      ...save,
      team: ['t1'],
      collection: [
        ind({ uid: 'low', creatureId: '001', level: 3 }),
        ind({ uid: 'high', creatureId: '001', level: 6 }),
        ind({ uid: 'mid', creatureId: '001', level: 4 }),
        ind({ uid: 't1', creatureId: '002' }),
        ind({ uid: 'p1', creatureId: '002' }),
        ind({ uid: 'shiny', creatureId: '002', shiny: true }),
        ind({ uid: 'solo', creatureId: '003' }),
      ],
    });
    expect(plan.map((item) => item.uid)).toEqual(['low', 'mid', 'p1']);
  });

  it('同等级留先抓到的', () => {
    const save = fresh();
    const plan = batchArchivePlan({
      ...save,
      team: [],
      collection: [
        ind({ uid: 'late', creatureId: '001', caughtAt: NOW + 1000 }),
        ind({ uid: 'early', creatureId: '001', caughtAt: NOW }),
      ],
    });
    expect(plan.map((item) => item.uid)).toEqual(['late']);
  });
});

describe('bundleText', () => {
  it('按等级排、不写 0', () => {
    expect(bundleText({ exception: 2, runtime: 5, typo: 0 })).toBe('Runtime ×5、Exception ×2');
  });
});
