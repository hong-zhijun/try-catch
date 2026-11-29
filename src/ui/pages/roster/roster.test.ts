import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { newSave, type Individual, type SaveV7 } from '../../../core/save';
import { skillFieldsOf } from '../../../core/stats';
import {
  defaultRosterFilter,
  liveSelection,
  rosterGroups,
  selectBlockedReason,
  speciesCount,
} from './roster';

const NOW = new Date(2026, 10, 30, 9).getTime();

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

// 001 DEBUG、002 INFO、003 ERROR
const collection = [
  ind({ uid: 'a', creatureId: '003', level: 16, caughtAt: NOW }),
  ind({ uid: 'b', creatureId: '001', level: 3, caughtAt: NOW + 3 }),
  ind({ uid: 'c', creatureId: '001', level: 6, caughtAt: NOW + 1 }),
  ind({ uid: 'd', creatureId: '002', level: 10, caughtAt: NOW + 2 }),
  ind({ uid: 'e', creatureId: '001', level: 6, caughtAt: NOW }),
];

describe('rosterGroups（R30、R31）', () => {
  it('同种叠成一组，组内等级从高到低、同等级先抓到的在前；默认按编号排组', () => {
    const groups = rosterGroups(collection, defaultRosterFilter());
    expect(groups.map((g) => g.creatureId)).toEqual(['001', '002', '003']);
    expect(groups[0].items.map((i) => i.uid)).toEqual(['e', 'c', 'b']);
  });

  it('按稀有度、等级、最近抓到排序', () => {
    const f = defaultRosterFilter();
    expect(rosterGroups(collection, { ...f, sort: 'rarity' }).map((g) => g.creatureId)).toEqual([
      '003',
      '002',
      '001',
    ]);
    expect(rosterGroups(collection, { ...f, sort: 'level' }).map((g) => g.creatureId)).toEqual([
      '003',
      '002',
      '001',
    ]);
    expect(rosterGroups(collection, { ...f, sort: 'recent' }).map((g) => g.creatureId)).toEqual([
      '001',
      '002',
      '003',
    ]);
  });

  it('按稀有度和编号筛', () => {
    const f = defaultRosterFilter();
    expect(rosterGroups(collection, { ...f, rarity: 'info' }).map((g) => g.creatureId)).toEqual([
      '002',
    ]);
    expect(rosterGroups(collection, { ...f, query: '#003' }).map((g) => g.creatureId)).toEqual([
      '003',
    ]);
  });

  it('speciesCount 数种类', () => {
    expect(speciesCount(collection)).toBe(3);
  });
});

describe('勾选（R33）', () => {
  const save: SaveV7 = { ...newSave(NOW, createRng(1)), collection, team: ['a'], defense: [] };

  it('出战队伍里的、交换中的不能勾', () => {
    expect(selectBlockedReason(save, [], 'a', [])).toBe('在出战队伍里');
    expect(selectBlockedReason(save, [], 'c', ['c'])).toBe('交换中');
  });

  it('勾了会让一种一只不剩的不能勾；已经勾着的总能取消', () => {
    expect(selectBlockedReason(save, ['b', 'c'], 'e', [])).toBe('每种至少要留一只');
    expect(selectBlockedReason(save, [], 'd', [])).toBe('每种至少要留一只');
    expect(selectBlockedReason(save, ['b'], 'c', [])).toBeNull();
    expect(selectBlockedReason(save, ['b'], 'b', [])).toBeNull();
  });

  it('liveSelection 去掉已经不在收藏里的', () => {
    expect(liveSelection(save, ['b', 'gone'])).toEqual(['b']);
  });
});
