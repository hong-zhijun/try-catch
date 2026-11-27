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
});

describe('expToNext', () => {
  it('expToNext(5) = 91，满级返回 Infinity', () => {
    expect(expToNext(5)).toBe(91);
    expect(expToNext(60)).toBe(Infinity);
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
