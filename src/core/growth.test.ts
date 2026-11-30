import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { learnsetOf } from '../data/learnsets';
import { createRng } from './rng';
import { applyBattleGrowth, evolutionTarget, evolve, learnForLevels } from './growth';
import { newSave, type Individual, type SaveV10 } from './save';
import { defaultLoadout, expToNext, skillsKnownAt } from './stats';

/** 本地时间。2026-11-27 是周五，2026-11-26 是周四。 */
function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}
const FRIDAY_1300 = at(11, 27, 13);
const THURSDAY_1300 = at(11, 26, 13);
/** 结算的时间：周五下午（只有带 winWindow 的进化会看时间）。 */
const SETTLE_AT = FRIDAY_1300;

/** 手填一只个体；技能字段按等级算出来，除非覆盖。 */
function individual(overrides: Partial<Individual> = {}): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 3;
  return {
    uid: 'aaaaaaaaaaaa',
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: 0,
    location: 'workspace',
    reviewed: false,
    learned: skillsKnownAt(creatureId, level),
    loadout: defaultLoadout(creatureId, level),
    ...overrides,
  };
}

/** 收藏里放这些个体的存档（其余是新存档）。 */
function saveOf(...collection: Individual[]): SaveV10 {
  return {
    ...newSave(0, createRng(1)),
    collection,
    team: collection.slice(0, 3).map((item) => item.uid),
  };
}

describe('learnForLevels 学会新技能（D17）', () => {
  it('升到 9 级学会 bug-memory-leak，出战技能跟着换成最近学会的 4 个', () => {
    const ind = individual({ level: 8 });
    expect(ind.learned).toEqual(['common-poke', 'bug-typo', 'common-spare']);
    expect(ind.loadout).toEqual(['common-poke', 'bug-typo', 'common-spare']);

    const result = learnForLevels(ind, [9]);

    expect(result.newSkills).toEqual(['bug-memory-leak']);
    expect(result.individual.learned).toEqual([
      'common-poke',
      'bug-typo',
      'common-spare',
      'bug-memory-leak',
    ]);
    expect(result.individual.loadout).toEqual(result.individual.learned);
    expect(result.individual.uid).toBe(ind.uid);
  });

  it('跨好几级一次学多个，按学会顺序，出战只取最后 4 个', () => {
    const ind = individual({ level: 8 });
    const result = learnForLevels(ind, [9, 14]);

    expect(result.newSkills).toEqual(['bug-memory-leak', 'common-slack']);
    expect(result.individual.learned).toEqual([
      'common-poke',
      'bug-typo',
      'common-spare',
      'bug-memory-leak',
      'common-slack',
    ]);
    expect(result.individual.loadout).toEqual([
      'bug-typo',
      'common-spare',
      'bug-memory-leak',
      'common-slack',
    ]);
  });

  it('等级乱序传入也按等级顺序学', () => {
    const result = learnForLevels(individual({ level: 8 }), [14, 9]);
    expect(result.newSkills).toEqual(['bug-memory-leak', 'common-slack']);
  });

  it('已经学过的不重复；没有学习条目的等级什么都不变，原样返回', () => {
    const ind = individual({ level: 9 });
    const again = learnForLevels(ind, [5, 9]);
    expect(again.newSkills).toEqual([]);
    expect(again.individual).toBe(ind);

    const none = learnForLevels(ind, [2, 3]);
    expect(none.individual).toBe(ind);
  });

  it('学会的技能和学习表一致（不是随便加的）', () => {
    const entries = learnsetOf('001').filter((entry) => entry.level <= 14);
    const result = learnForLevels(individual({ level: 1, learned: [] }), [1, 5, 9, 14]);
    expect(result.individual.learned).toEqual(
      entries.map((entry) => entry.skill).filter((id, i, all) => all.indexOf(id) === i),
    );
  });
});

describe('evolutionTarget 进化条件（D22–D24）', () => {
  it('警告虫 Lv.15 不进化，Lv.16 进化成缺陷甲', () => {
    expect(evolutionTarget(individual({ level: 15 }), null)).toBeNull();
    expect(evolutionTarget(individual({ level: 16 }), null)).toBe('002');
  });

  it('缺陷甲 Lv.36 要周五下午赢一场：不是周五、或者没赢都不进化', () => {
    const lv36 = individual({ creatureId: '002', level: 36 });
    expect(evolutionTarget(lv36, null)).toBeNull();
    expect(evolutionTarget(lv36, THURSDAY_1300)).toBeNull();
    expect(evolutionTarget(lv36, at(11, 27, 11, 59))).toBeNull();
    expect(evolutionTarget(lv36, at(11, 27, 12, 0))).toBe('003');
    expect(evolutionTarget(lv36, FRIDAY_1300)).toBe('003');
    expect(evolutionTarget(lv36, at(11, 27, 19, 0))).toBeNull();
  });

  it('咖啡因精 Lv.30 上午 10 点前赢一场才进化成浓缩咖啡魔', () => {
    const lv30 = individual({ creatureId: '026', level: 30 });
    expect(evolutionTarget(lv30, at(11, 27, 9, 0))).toBe('027');
    expect(evolutionTarget(lv30, at(11, 27, 11, 0))).toBeNull();
    expect(evolutionTarget(lv30, null)).toBeNull();
  });

  it('没有等级的进化（滴答姆 → 溢出姆）不在这里处理', () => {
    expect(evolutionTarget(individual({ creatureId: '006', level: 99 }), FRIDAY_1300)).toBeNull();
  });

  it('没有进化关系的精灵返回 null', () => {
    expect(evolutionTarget(individual({ creatureId: '034', level: 60 }), FRIDAY_1300)).toBeNull();
  });
});

describe('evolve 进化（D22）', () => {
  it('换编号，其他字段全部保留', () => {
    const ind = individual({
      creatureId: '002',
      level: 36,
      exp: 120,
      shiny: true,
      learned: ['bug-typo', 'common-spare'],
      loadout: ['bug-typo'],
    });
    const next = evolve(ind, '003');
    expect(next).toEqual({ ...ind, creatureId: '003' });
    expect(next.uid).toBe(ind.uid);
    expect(next.level).toBe(36);
    expect(next.exp).toBe(120);
    expect(next.shiny).toBe(true);
    expect(next.learned).toEqual(ind.learned);
    expect(next.loadout).toEqual(ind.loadout);
    expect(next.traits).toEqual(ind.traits);
  });
});

describe('applyBattleGrowth 战斗结算', () => {
  it('经验分给每个 uid；没有奖励时原样返回存档', () => {
    const a = individual({ uid: 'aaaaaaaaaaaa', creatureId: '001', level: 5 });
    const b = individual({ uid: 'bbbbbbbbbbbb', creatureId: '012', level: 5 });
    const save = saveOf(a, b);

    const result = applyBattleGrowth(
      save,
      [
        { uid: 'aaaaaaaaaaaa', exp: 10 },
        { uid: 'bbbbbbbbbbbb', exp: 20 },
      ],
      true,
      FRIDAY_1300,
    );

    expect(result.save.collection[0]).toMatchObject({ uid: 'aaaaaaaaaaaa', level: 5, exp: 10 });
    // 012 是缩进巨蟒，空格派经验 × 1.2（B8，D43）：20 → 24
    expect(result.save.collection[1]).toMatchObject({ uid: 'bbbbbbbbbbbb', level: 5, exp: 24 });
    expect(result.reports).toEqual([
      {
        uid: 'aaaaaaaaaaaa',
        expGained: 10,
        levelsGained: [],
        newSkills: [],
        evolvedFrom: null,
        evolvedTo: null,
      },
      {
        uid: 'bbbbbbbbbbbb',
        expGained: 24,
        levelsGained: [],
        newSkills: [],
        evolvedFrom: null,
        evolvedTo: null,
      },
    ]);
    expect(applyBattleGrowth(save, [], true, FRIDAY_1300).save).toBe(save);
  });

  it('找不到的 uid 跳过，不报错', () => {
    const save = saveOf(individual());
    const result = applyBattleGrowth(save, [{ uid: 'zzzzzzzzzzzz', exp: 5 }], true, 0);
    expect(result.reports).toEqual([]);
    expect(result.save.collection).toEqual(save.collection);
  });

  it('升级 + 进化一起发生：报告正确，图鉴记为已捕获，有 evolved 事件和日志', () => {
    const ind = individual({ creatureId: '001', level: 15 });
    const save = saveOf(ind);
    // 从 15 级升到 16 级刚好需要的经验，正好触发警告虫 → 缺陷甲（Lv.16）
    const gain = expToNext(15);

    const result = applyBattleGrowth(save, [{ uid: ind.uid, exp: gain }], false, SETTLE_AT);

    const after = result.save.collection[0];
    expect(after).toMatchObject({ uid: ind.uid, creatureId: '002', level: 16, exp: 0 });
    expect(result.reports).toEqual([
      {
        uid: ind.uid,
        expGained: gain,
        levelsGained: [16],
        newSkills: [],
        evolvedFrom: '001',
        evolvedTo: '002',
      },
    ]);
    expect(result.save.dex.seen).toContain('002');
    expect(result.save.dex.caught).toContain('002');
    expect(result.save.events.at(-1)).toMatchObject({
      type: 'evolved',
      creatureId: '002',
      uid: ind.uid,
      shiny: false,
      location: 'workspace',
    });
    expect(result.save.log[0]).toEqual({
      at: SETTLE_AT,
      text: 'evolved: 警告虫 → 缺陷甲',
      tone: 'ok',
    });
  });

  it('进化不影响入参：原存档不变', () => {
    const ind = individual({ creatureId: '001', level: 15 });
    const save = saveOf(ind);
    const snapshot = structuredClone(save);
    applyBattleGrowth(save, [{ uid: ind.uid, exp: expToNext(15) }], true, SETTLE_AT);
    expect(save).toEqual(snapshot);
  });

  it('周五下午赢一场：缺陷甲 Lv.36 进化成事故龙；同样的等级不赢或者在别的时间就不进化', () => {
    const ind = individual({ creatureId: '002', level: 36 });
    const save = saveOf(ind);

    const won = applyBattleGrowth(save, [{ uid: ind.uid, exp: 1 }], true, FRIDAY_1300);
    expect(won.save.collection[0].creatureId).toBe('003');
    expect(won.reports[0]).toMatchObject({ evolvedFrom: '002', evolvedTo: '003' });
    expect(won.save.dex.caught).toContain('003');

    const thursday = applyBattleGrowth(save, [{ uid: ind.uid, exp: 1 }], true, THURSDAY_1300);
    expect(thursday.save.collection[0].creatureId).toBe('002');
    expect(thursday.reports[0].evolvedTo).toBeNull();

    // 调试给经验不算赢（won 为 false），即使是周五下午也不进化
    const notWon = applyBattleGrowth(save, [{ uid: ind.uid, exp: 1 }], false, FRIDAY_1300);
    expect(notWon.save.collection[0].creatureId).toBe('002');
  });

  it('每只个体每场最多进化一次：36 级的警告虫只进化到缺陷甲，不会一路变成事故龙', () => {
    const ind = individual({ creatureId: '001', level: 36 });
    const result = applyBattleGrowth(saveOf(ind), [{ uid: ind.uid, exp: 1 }], true, FRIDAY_1300);
    expect(result.save.collection[0].creatureId).toBe('002');
    expect(result.reports[0]).toMatchObject({ evolvedFrom: '001', evolvedTo: '002' });
    expect(result.save.events.filter((event) => event.type === 'evolved')).toHaveLength(1);
  });

  it('多只同时进化：每只各一份报告，依次写进事件和日志', () => {
    const first = individual({ uid: 'aaaaaaaaaaaa', creatureId: '001', level: 15 });
    const second = individual({ uid: 'bbbbbbbbbbbb', creatureId: '001', level: 15 });
    const gain = expToNext(15);
    const result = applyBattleGrowth(
      saveOf(first, second),
      [
        { uid: first.uid, exp: gain },
        { uid: second.uid, exp: gain },
      ],
      true,
      SETTLE_AT,
    );
    expect(result.reports.map((r) => r.evolvedTo)).toEqual(['002', '002']);
    expect(result.save.collection.map((item) => item.creatureId)).toEqual(['002', '002']);
    expect(result.save.events.filter((event) => event.type === 'evolved')).toHaveLength(2);
    expect(result.save.log.filter((entry) => entry.text.startsWith('evolved:'))).toHaveLength(2);
  });

  it('进化前学到的技能保留：出战技能不会因为进化被重置', () => {
    const ind = individual({
      creatureId: '001',
      level: 15,
      loadout: ['bug-typo', 'common-spare'],
    });
    const result = applyBattleGrowth(
      saveOf(ind),
      [{ uid: ind.uid, exp: expToNext(15) }],
      true,
      SETTLE_AT,
    );
    expect(result.save.collection[0].loadout).toEqual(['bug-typo', 'common-spare']);
    expect(result.save.collection[0].learned).toEqual(ind.learned);
  });
});

describe('发布阶段的等级上限（B5，D31、D32）', () => {
  it('alpha 个体 Lv.20 打赢不再获得经验：等级、经验不变，expGained 记 0', () => {
    const ind = individual({ creatureId: '034', level: 20 });
    const result = applyBattleGrowth(saveOf(ind), [{ uid: ind.uid, exp: 50 }], true, SETTLE_AT);
    expect(result.save.collection[0]).toMatchObject({ level: 20, exp: 0 });
    expect(result.reports[0]).toMatchObject({ expGained: 0, levelsGained: [], newSkills: [] });
  });

  it('野生抓来的高等级 alpha（Lv.25）保留原等级，不降级，也不获得经验', () => {
    const ind = individual({ creatureId: '002', level: 25 });
    const result = applyBattleGrowth(saveOf(ind), [{ uid: ind.uid, exp: 500 }], false, SETTLE_AT);
    expect(result.save.collection[0].level).toBe(25);
    expect(result.reports[0].expGained).toBe(0);
  });

  it('同一场跨过上限：只升到上限，超出的经验清掉，expGained 只记攒进去的部分', () => {
    // alpha 在 Lv.19，上限 20：升到 20 只需要 1141
    const ind = individual({ creatureId: '034', level: 19 });
    const result = applyBattleGrowth(saveOf(ind), [{ uid: ind.uid, exp: 5000 }], false, SETTLE_AT);
    expect(result.save.collection[0]).toMatchObject({ level: 20, exp: 0 });
    expect(result.reports[0]).toMatchObject({ expGained: expToNext(19), levelsGained: [20] });
  });

  it('升到 beta 后上限是 30：Lv.20 的 beta 照常加经验、升级', () => {
    const ind = individual({ creatureId: '034', level: 20, stage: 'beta' });
    const result = applyBattleGrowth(
      saveOf(ind),
      [{ uid: ind.uid, exp: expToNext(20) }],
      false,
      SETTLE_AT,
    );
    expect(result.save.collection[0]).toMatchObject({ level: 21, exp: 0 });
    expect(result.reports[0]).toMatchObject({ expGained: expToNext(20), levelsGained: [21] });
  });

  it('LTS 的上限是 60：Lv.59 的 LTS 能升到满级', () => {
    const ind = individual({ creatureId: '034', level: 59, stage: 'lts' });
    const result = applyBattleGrowth(saveOf(ind), [{ uid: ind.uid, exp: 10_000_000 }], false, SETTLE_AT);
    expect(result.save.collection[0]).toMatchObject({ level: 60, exp: 0 });
  });
});

describe('数据一致性（进化关系）', () => {
  it('每个有等级的进化都能在 creatures 里找到来源', () => {
    for (const c of creatures) {
      if (c.evolution?.level !== undefined) {
        expect(creatures.some((from) => from.id === c.evolution?.from)).toBe(true);
      }
    }
  });
});

describe('个体差异的成长（B8）', () => {
  it('升到 Lv.20 时学会编辑器技能（和普通学习表一样进 learned）', () => {
    const ind = individual({ creatureId: '001', level: 19, exp: 0 });
    const { individual: next, newSkills } = learnForLevels(ind, [20]);
    expect(newSkills).toContain('editor-vim');
    expect(next.learned).toContain('editor-vim');
    // 已经学会了就不重复
    expect(learnForLevels(next, [20]).newSkills).toEqual([]);
  });

  it('越过 Lv.20（一次升好几级）也会学会；不同编辑器学的是各自的技能', () => {
    const ind = individual({ creatureId: '001', level: 18, traits: { indent: 'space', schedule: 'early', editor: 'VS Code' } });
    const { individual: next, newSkills } = learnForLevels(ind, [19, 20, 21]);
    expect(newSkills).toContain('editor-vscode');
    expect(newSkills).not.toContain('editor-vim');
    expect(next.learned.filter((s) => s === 'editor-vscode')).toHaveLength(1);
  });

  it('缩进蛇：空格派经验 ×1.2、Tab 派 ×0.8（向下取整）；其他精灵不受影响', () => {
    const space = individual({ uid: 'aaaaaaaaaaaa', creatureId: '011', level: 5 });
    const tab = individual({
      uid: 'bbbbbbbbbbbb',
      creatureId: '011',
      level: 5,
      traits: { indent: 'tab', schedule: 'early', editor: 'Vim' },
    });
    const other = individual({
      uid: 'cccccccccccc',
      creatureId: '001',
      level: 5,
      traits: { indent: 'tab', schedule: 'early', editor: 'Vim' },
    });
    const result = applyBattleGrowth(
      saveOf(space, tab, other),
      [
        { uid: 'aaaaaaaaaaaa', exp: 10 },
        { uid: 'bbbbbbbbbbbb', exp: 10 },
        { uid: 'cccccccccccc', exp: 10 },
      ],
      false,
      SETTLE_AT,
    );
    const byUid = (uid: string) => result.save.collection.find((item) => item.uid === uid);
    expect(byUid('aaaaaaaaaaaa')?.exp).toBe(12);
    expect(byUid('bbbbbbbbbbbb')?.exp).toBe(8);
    expect(byUid('cccccccccccc')?.exp).toBe(10);
  });
});

describe('Code Review 进化（C4，S5、S27）', () => {
  it('锈甲蟹 Lv.40 没被交换过：不进化；交换过：进化成借用检查蟹', () => {
    expect(evolutionTarget(individual({ creatureId: '013', level: 40, reviewed: false }), null)).toBeNull();
    expect(evolutionTarget(individual({ creatureId: '013', level: 40, reviewed: true }), null)).toBe(
      '014',
    );
  });

  it('等级不够，即使被交换过也不进化', () => {
    expect(evolutionTarget(individual({ creatureId: '013', level: 39, reviewed: true }), null)).toBeNull();
  });

  it('缩进蛇 Lv.30：没交换过不进化，交换过进化成缩进巨蟒', () => {
    expect(evolutionTarget(individual({ creatureId: '011', level: 30, reviewed: false }), null)).toBeNull();
    expect(evolutionTarget(individual({ creatureId: '011', level: 30, reviewed: true }), null)).toBe(
      '012',
    );
  });

  it('没有 review 的进化不受影响：警告虫 Lv.16 没被交换过照样进化成缺陷甲', () => {
    expect(evolutionTarget(individual({ creatureId: '001', level: 16, reviewed: false }), null)).toBe(
      '002',
    );
  });

  it('战斗结算：Lv.40 锈甲蟹没交换过不进化，交换过则进化并记事件', () => {
    const now = at(11, 26, 12);
    const before = saveOf(individual({ uid: 'rrrrrrrrrrrr', creatureId: '013', level: 40, reviewed: false }));
    const kept = applyBattleGrowth(before, [{ uid: 'rrrrrrrrrrrr', exp: 0 }], true, now);
    expect(kept.reports[0].evolvedTo).toBeNull();
    expect(kept.save.collection[0].creatureId).toBe('013');

    const reviewed = saveOf(individual({ uid: 'rrrrrrrrrrrr', creatureId: '013', level: 40, reviewed: true }));
    const done = applyBattleGrowth(reviewed, [{ uid: 'rrrrrrrrrrrr', exp: 0 }], true, now);
    expect(done.reports[0].evolvedTo).toBe('014');
    expect(done.save.collection[0].creatureId).toBe('014');
  });
});
