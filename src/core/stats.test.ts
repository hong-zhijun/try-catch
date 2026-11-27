import { describe, expect, it } from 'vitest';
import {
  addExp,
  calcStats,
  defaultLoadout,
  expGain,
  expToNext,
  findSkill,
  skillsKnownAt,
} from './stats';

describe('calcStats', () => {
  it('001 Lv.5 = { hp: 19, atk: 10, def: 9, spd: 11 }', () => {
    expect(calcStats('001', 5)).toEqual({ hp: 19, atk: 10, def: 9, spd: 11 });
  });

  it('034 Lv.60 = { hp: 178, atk: 113, def: 113, spd: 113 }', () => {
    expect(calcStats('034', 60)).toEqual({ hp: 178, atk: 113, def: 113, spd: 113 });
  });

  it('不传阶段按 alpha，和原来一样', () => {
    expect(calcStats('034', 60, 'alpha')).toEqual(calcStats('034', 60));
  });

  it('阶段倍率：每升一阶四项 +5%，四项都乘完再向下取整（B5，D34）', () => {
    // 034 Lv.60 的攻击原本是 113：beta 113 × 1.05 = 118.65 → 118；LTS 113 × 1.2 = 135.6 → 135
    expect(calcStats('034', 60, 'beta').atk).toBe(118);
    expect(calcStats('034', 60, 'rc').atk).toBe(124);
    expect(calcStats('034', 60, 'stable').atk).toBe(129);
    expect(calcStats('034', 60, 'lts').atk).toBe(135);
    expect(calcStats('034', 60, 'lts')).toEqual({ hp: 213, atk: 135, def: 135, spd: 135 });
  });
});

describe('expToNext', () => {
  it('expToNext(5) = 91，满级返回 Infinity', () => {
    expect(expToNext(5)).toBe(91);
    expect(expToNext(60)).toBe(Infinity);
  });

  it('传了上限（阶段上限）时，到上限返回 Infinity，没到还是照常算（B5）', () => {
    expect(expToNext(19, 20)).toBe(1141);
    expect(expToNext(20, 20)).toBe(Infinity);
    expect(expToNext(25, 20)).toBe(Infinity);
  });
});

describe('expGain', () => {
  it('ERROR 精灵（003）Lv.20 = 285', () => {
    expect(expGain('003', 20)).toBe(285);
  });

  it('DEBUG 精灵（001）Lv.2 = 14', () => {
    expect(expGain('001', 2)).toBe(14);
  });

  it('至少 1 点经验', () => {
    expect(expGain('001', 0)).toBe(1);
  });
});

describe('addExp', () => {
  it('Lv.5、经验 0、加 91 → Lv.6、经验 0、levelsGained [6]', () => {
    expect(addExp(5, 0, 91)).toEqual({ level: 6, exp: 0, levelsGained: [6] });
  });

  it('带着已有经验加，不够升级时留在当前等级', () => {
    expect(addExp(5, 50, 40)).toEqual({ level: 5, exp: 90, levelsGained: [] });
  });

  it('一次加很多能连升几级，剩余经验留在当前等级', () => {
    // Lv.1 → Lv.2 需要 7，Lv.2 → Lv.3 需要 19，合计 26，剩 4
    expect(addExp(1, 0, 30)).toEqual({ level: 3, exp: 4, levelsGained: [2, 3] });
  });

  it('到 60 级封顶，经验为 0', () => {
    expect(addExp(55, 0, 1_000_000_000)).toEqual({
      level: 60,
      exp: 0,
      levelsGained: [56, 57, 58, 59, 60],
    });
  });

  it('已经满级时经验不再增长', () => {
    expect(addExp(60, 0, 500)).toEqual({ level: 60, exp: 0, levelsGained: [] });
  });

  it('到阶段上限（cap）停下，经验清零，超出的部分不加（B5，D32）', () => {
    // alpha 上限 20：Lv.19 → Lv.20 需要 1141，剩下的 3859 不加
    expect(addExp(19, 0, 5000, 20)).toEqual({ level: 20, exp: 0, levelsGained: [20] });
  });

  it('已经在上限或以上（野生抓来的高等级个体）：等级不变，经验不变，不获得经验（D32）', () => {
    expect(addExp(20, 0, 500, 20)).toEqual({ level: 20, exp: 0, levelsGained: [] });
    expect(addExp(25, 0, 500, 20)).toEqual({ level: 25, exp: 0, levelsGained: [] });
    expect(addExp(25, 3, 500, 20)).toEqual({ level: 25, exp: 3, levelsGained: [] });
  });

  it('上限提高后（升阶）照常加经验：Lv.20 的 beta 上限 30', () => {
    expect(addExp(20, 0, 1261, 30)).toEqual({ level: 21, exp: 0, levelsGained: [21] });
  });
});

describe('skillsKnownAt / defaultLoadout', () => {
  it("skillsKnownAt('001', 1) = ['common-poke', 'bug-typo']", () => {
    expect(skillsKnownAt('001', 1)).toEqual(['common-poke', 'bug-typo']);
  });

  it("skillsKnownAt('012', 40) 含额外的 4 个技能", () => {
    const known = skillsKnownAt('012', 40);
    for (const id of ['office-stamp', 'bug-null-ref', 'mystic-legacy-curse', 'life-sugar-high']) {
      expect(known, id).toContain(id);
    }
  });

  it("defaultLoadout('001', 10) = ['common-poke', 'bug-typo', 'common-spare', 'bug-memory-leak']", () => {
    expect(defaultLoadout('001', 10)).toEqual([
      'common-poke',
      'bug-typo',
      'common-spare',
      'bug-memory-leak',
    ]);
  });
});

describe('findSkill', () => {
  it('按 id 查到技能', () => {
    expect(findSkill('bug-typo').name).toBe('拼写错误');
  });

  it('找不到时抛错', () => {
    expect(() => findSkill('no-such-skill')).toThrow();
  });
});
