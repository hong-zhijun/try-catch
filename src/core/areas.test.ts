import { describe, expect, it } from 'vitest';
import { areas, type AreaId } from '../data/areas';
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import type { CreatureDef } from '../data/types';
import { rollLevel } from './individual';
import { createRng } from './rng';
import { findCreature } from './spawn';
import {
  activeLocations,
  areaOf,
  creatureAreaIds,
  encounterLevel,
  isAreaUnlocked,
  newlyUnlocked,
  unlockedAreas,
} from './areas';

const FLOOR_3 = ['meeting-room', 'workspace', 'pantry', 'server-room', 'rooftop'];
const IDE = ['editor', 'terminal', 'debugger', 'plugin-market'];

function areaById(id: AreaId) {
  const area = areas.find((item) => item.id === id);
  if (area === undefined) {
    throw new Error(`没有区域 ${id}`);
  }
  return area;
}

describe('areaOf', () => {
  it('地点属于正确的区域', () => {
    expect(areaOf('workspace').id).toBe('floor-3');
    expect(areaOf('editor').id).toBe('ide');
    expect(areaOf('monolith-core').id).toBe('legacy');
  });
});

describe('解锁门槛（E1）', () => {
  it('刚好等于门槛算解锁，差一个不算', () => {
    const ide = areaById('ide');
    expect(isAreaUnlocked(ide, 4)).toBe(false);
    expect(isAreaUnlocked(ide, 5)).toBe(true);
  });

  it('开局只有 3F，种数够了才依次解锁', () => {
    expect(unlockedAreas(0).map((area) => area.id)).toEqual(['floor-3']);
    expect(unlockedAreas(5).map((area) => area.id)).toEqual(['floor-3', 'ide']);
    expect(unlockedAreas(42)).toHaveLength(areas.length);
  });

  it('activeLocations 只含已解锁区域的地点', () => {
    expect(activeLocations(0)).toEqual(FLOOR_3);
    expect(activeLocations(4)).toEqual(FLOOR_3);
    expect(activeLocations(5)).toEqual([...FLOOR_3, ...IDE]);
  });

  it('newlyUnlocked 只报告这次新解锁的区域', () => {
    expect(newlyUnlocked(4, 5).map((area) => area.id)).toEqual(['ide']);
    expect(newlyUnlocked(0, 12).map((area) => area.id)).toEqual(['ide', 'browser']);
    expect(newlyUnlocked(5, 5)).toEqual([]);
    expect(newlyUnlocked(5, 4)).toEqual([]);
    expect(newlyUnlocked(0, 0)).toEqual([]);
  });
});

describe('遭遇等级（E3）', () => {
  const base = findCreature('001');

  it('原野生等级加上所在区域的加成', () => {
    const bonus = areaById('legacy').levelBonus;
    for (let seed = 1; seed <= 20; seed++) {
      const expected = Math.min(battleConfig.maxLevel, rollLevel(base, createRng(seed)) + bonus);
      expect(encounterLevel(base, 'monolith-core', createRng(seed))).toBe(expected);
    }
  });

  it('3F 没有加成，等级和原来一样', () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect(encounterLevel(base, 'workspace', createRng(seed))).toBe(
        rollLevel(base, createRng(seed)),
      );
    }
  });

  it('加上加成也不超过等级上限', () => {
    const high = { ...base, evolution: { from: '000', level: 58 } };
    for (let seed = 1; seed <= 10; seed++) {
      expect(encounterLevel(high, 'monolith-core', createRng(seed))).toBe(battleConfig.maxLevel);
    }
  });
});

describe('精灵的区域归属（图鉴区域筛选，E2 第 5 节）', () => {
  const ALL_DAY = [{ start: '00:00', end: '24:00' }];
  const byId = (id: string): CreatureDef => {
    const found = creatures.find((c) => c.id === id);
    if (found === undefined) {
      throw new Error(`没有精灵 ${id}`);
    }
    return found;
  };
  const make = (overrides: Partial<CreatureDef> & { id: string }): CreatureDef => ({
    name: '测试精灵',
    family: 'bug',
    rarity: 'debug',
    size: 'small',
    description: '',
    habitats: [],
    wild: false,
    weight: 1,
    ...overrides,
  });

  it('有出没地点的，属于地点所在的区域', () => {
    expect(creatureAreaIds(byId('035'), creatures)).toEqual(['ide']);
    expect(creatureAreaIds(byId('117'), creatures)).toEqual(['legacy']);
  });

  it('出没地点跨区域的，属于每个区域，按区域顺序，同一区域只算一次', () => {
    const c = make({
      id: 'x',
      habitats: [
        { location: 'devtools-console', windows: ALL_DAY },
        { location: 'editor', windows: ALL_DAY },
        { location: 'terminal', windows: ALL_DAY },
      ],
    });
    expect(creatureAreaIds(c, [c])).toEqual(['ide', 'browser']);
  });

  it('没有出没地点的，按进化来源的区域算', () => {
    // 007 溢出姆：没有出没地点，来源 006 在机房（3F）
    expect(creatureAreaIds(byId('007'), creatures)).toEqual(['floor-3']);
    const source = make({ id: 'a', habitats: [{ location: 'cache', windows: ALL_DAY }] });
    const evolved = make({ id: 'b', evolution: { from: 'a', level: 10 } });
    expect(creatureAreaIds(evolved, [source, evolved])).toEqual(['browser']);
  });

  it('来源也没有出没地点的，继续往前找', () => {
    const root = make({ id: 'a', habitats: [{ location: 'monolith-core', windows: ALL_DAY }] });
    const mid = make({ id: 'b', evolution: { from: 'a', level: 10 } });
    const top = make({ id: 'c', evolution: { from: 'b', level: 20 } });
    expect(creatureAreaIds(top, [root, mid, top])).toEqual(['legacy']);
  });

  it('开局赠送和空指针没有进化来源，算 3F 研发部', () => {
    expect(creatureAreaIds(byId('030'), creatures)).toEqual(['floor-3']);
    expect(creatureAreaIds(byId('010'), creatures)).toEqual(['floor-3']);
  });

  it('来源不存在或进化链成环时停在 3F，不死循环', () => {
    const dangling = make({ id: 'd', evolution: { from: '999', level: 5 } });
    expect(creatureAreaIds(dangling, [dangling])).toEqual(['floor-3']);
    const p = make({ id: 'p', evolution: { from: 'q', level: 5 } });
    const q = make({ id: 'q', evolution: { from: 'p', level: 5 } });
    expect(creatureAreaIds(p, [p, q])).toEqual(['floor-3']);
  });

  it('全部 120 只都有归属；选「浏览器」只剩 055–073', () => {
    for (const c of creatures) {
      expect(creatureAreaIds(c, creatures).length, c.id).toBeGreaterThan(0);
    }
    const browser = creatures
      .filter((c) => creatureAreaIds(c, creatures).includes('browser'))
      .map((c) => c.id);
    expect(browser).toEqual(Array.from({ length: 19 }, (_, i) => String(i + 55).padStart(3, '0')));
  });
});
