import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { dexStatus, evolutionChains, hasShiny } from './dex';
import { createRng } from './rng';
import { newSave, type SaveV2 } from './save';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function withDex(seen: string[], caught: string[]): SaveV2 {
  return { ...newSave(NOW, createRng(1)), dex: { seen, caught } };
}

describe('dexStatus', () => {
  it('抓到 > 遇到 > 未遇到', () => {
    const save = withDex(['001', '002'], ['001']);
    expect(dexStatus(save, '001')).toBe('caught');
    expect(dexStatus(save, '002')).toBe('seen');
    expect(dexStatus(save, '003')).toBe('unseen');
  });
});

describe('hasShiny', () => {
  it('只要有闪光个体就为真', () => {
    const save = newSave(NOW, createRng(2));
    expect(hasShiny(save, '001')).toBe(false);
    const withShiny: SaveV2 = {
      ...save,
      collection: [
        ...save.collection,
        {
          uid: 'aaaaaaaaaaaa',
          creatureId: '001',
          level: 3,
          exp: 0,
          stage: 'alpha',
          traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
          shiny: true,
          caughtAt: NOW,
          location: 'workspace',
          learned: ['common-poke'],
          loadout: ['common-poke'],
        },
      ],
    };
    expect(hasShiny(withShiny, '001')).toBe(true);
    expect(hasShiny(withShiny, '002')).toBe(false);
  });
});

describe('evolutionChains', () => {
  const chains = evolutionChains();

  it('警告虫 → 缺陷甲 → 事故龙 在同一条链上', () => {
    expect(chains.find((chain) => chain.includes('001'))).toEqual(['001', '002', '003']);
  });

  it('咖啡因精 → 浓缩咖啡魔 在同一条链上', () => {
    expect(chains.find((chain) => chain.includes('026'))).toEqual(['026', '027']);
  });

  it('没有进化关系的精灵单独成链', () => {
    expect(chains.find((chain) => chain.includes('004'))).toEqual(['004']);
    expect(chains.find((chain) => chain.includes('010'))).toEqual(['010']);
  });

  it('每条链按根的编号排序', () => {
    const roots = creatures
      .filter((creature) => creature.evolution?.from === undefined)
      .map((creature) => creature.id)
      .sort();
    expect(chains.map((chain) => chain[0])).toEqual(roots);
  });

  it('34 只精灵每只恰好出现在一条链里', () => {
    const ids = chains.flat();
    expect(new Set(ids).size).toBe(creatures.length);
    expect(ids).toHaveLength(creatures.length);
  });
});
