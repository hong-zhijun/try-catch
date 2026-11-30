import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { newSave, type Individual, type SaveV10 } from '../../../core/save';
import { skillFieldsOf } from '../../../core/stats';
import {
  defaultRosterFilter,
  groupMarks,
  mergeableSpecies,
  rosterGroups,
  rosterTags,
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

describe('宫格标记（09 R52、R53）', () => {
  const save: SaveV10 = { ...newSave(NOW, createRng(1)), collection, team: ['a'], defense: [] };
  const groupOf = (id: string) => {
    const group = rosterGroups(collection, defaultRosterFilter()).find((g) => g.creatureId === id);
    if (group === undefined) throw new Error(`没有 ${id}`);
    return group;
  };

  it('组里有在队伍、交换中的就标出来', () => {
    expect(groupMarks(groupOf('003'), save, []).tags).toEqual(['出战']);
    expect(groupMarks(groupOf('001'), save, ['c']).tags).toEqual(['交换中']);
    expect(groupMarks(groupOf('002'), save, []).tags).toEqual([]);
  });

  it('打工中的也标出来，排在交换中后面（11 文档 W37）', () => {
    const job = {
      ticket: { id: 't', templateId: 'hotfix', difficulty: 'easy' as const, slots: 1, level: 5, reqs: [] },
      uids: ['d'],
      startedAt: NOW,
      endsAt: NOW + 3_600_000,
      chance: 0.9,
    };
    const busy: SaveV10 = { ...save, dispatch: { dayKey: null, board: [], jobs: [job], found: [] } };
    expect(groupMarks(groupOf('002'), busy, []).tags).toEqual(['打工中']);
    expect(groupMarks(groupOf('001'), busy, ['c']).tags).toEqual(['交换中']);
    expect(rosterTags('d', [], [], [], ['d'])).toEqual(['打工中']);
  });

  it('凑够材料才标可合并：001 三只 alpha 能合并，002、003 只有一只不能', () => {
    expect(groupMarks(groupOf('001'), save, []).mergeable).toBe(true);
    expect(groupMarks(groupOf('002'), save, []).mergeable).toBe(false);
    expect(groupMarks(groupOf('003'), save, []).mergeable).toBe(false);
    expect(mergeableSpecies(save, [])).toBe(1);
  });

  it('交换中的不能当目标也不能当材料：001 只剩一只能用时不可合并', () => {
    expect(groupMarks(groupOf('001'), save, ['b', 'c']).mergeable).toBe(false);
  });
});
