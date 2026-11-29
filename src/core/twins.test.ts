import { describe, expect, it } from 'vitest';
import { battleWildSpecs, rollSecondTwin } from './twins';
import { createRng } from './rng';
import { createEncounter, type Encounter } from './world';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

/** 一只竞态双子的遭遇（先出现的那只），作息可指定。 */
function twinEncounter(schedule: 'early' | 'night', left = 2): Encounter {
  return {
    ...createEncounter('005', 'workspace', NOW, createRng(7)),
    traits: { indent: 'space', schedule, editor: 'Vim' },
    twins: { left },
  };
}

describe('竞态双子的另一只（B8，D42）', () => {
  it('作息和先抓的那只相反；个体差异和等级重新生成', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const early = rollSecondTwin('005', 'early', createRng(seed), 'workspace');
      expect(early.traits.schedule).toBe('night');
      const night = rollSecondTwin('005', 'night', createRng(seed), 'workspace');
      expect(night.traits.schedule).toBe('early');
    }
  });

  it('等级按野生等级区间取（005 是 WARN，Lv.10–15）', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { level } = rollSecondTwin('005', 'early', createRng(seed), 'workspace');
      expect(level).toBeGreaterThanOrEqual(10);
      expect(level).toBeLessThanOrEqual(15);
    }
  });

  it('等级加上所在区域的加成（E3）：同一个随机数源下，浏览器（+4）比 3F 高 4', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const floor = rollSecondTwin('005', 'early', createRng(seed), 'workspace').level;
      const browser = rollSecondTwin('005', 'early', createRng(seed), 'cache').level;
      expect(browser - floor).toBe(4);
    }
  });

  it('同一个随机数源给出同样的结果（可复现）', () => {
    expect(rollSecondTwin('005', 'early', createRng(3), 'workspace')).toEqual(
      rollSecondTwin('005', 'early', createRng(3), 'workspace'),
    );
  });
});

describe('开战时的野生方（battleWildSpecs）', () => {
  it('两只都在（left 为 2）时：当前显示的那只在前，另一只在后，作息相反', () => {
    const specs = battleWildSpecs(twinEncounter('early'), '竞态双子', createRng(5));
    expect(specs).toHaveLength(2);
    expect(specs[0]).toEqual({
      creatureId: '005',
      level: twinEncounter('early').level,
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      name: '竞态双子',
    });
    expect(specs[1].creatureId).toBe('005');
    expect(specs[1].traits.schedule).toBe('night');
    expect(specs[1].name).toBe('竞态双子');
  });

  it('只剩一只（left 为 1）时只有一只；普通遭遇也只有一只', () => {
    expect(battleWildSpecs(twinEncounter('early', 1), undefined, createRng(5))).toHaveLength(1);
    const plain = createEncounter('001', 'workspace', NOW, createRng(7));
    expect(battleWildSpecs(plain, undefined, createRng(5))).toEqual([
      {
        creatureId: '001',
        level: plain.level,
        traits: plain.traits,
        name: undefined,
      },
    ]);
  });
});
