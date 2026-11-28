import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { dexStatus, evolutionChains, hasShiny, ltsCollected } from './dex';
import { createRng } from './rng';
import { newSave, type SaveV6 } from './save';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function withDex(seen: string[], caught: string[]): SaveV6 {
  return { ...newSave(NOW, createRng(1)), dex: { seen, caught, bestStage: {} } };
}

describe('dexStatus', () => {
  it('抓到 > 遇到 > 未遇到', () => {
    const save = withDex(['001', '002'], ['001']);
    expect(dexStatus(save, '001')).toBe('caught');
    expect(dexStatus(save, '002')).toBe('seen');
    expect(dexStatus(save, '003')).toBe('unseen');
  });
});

describe('ltsCollected（B5：图鉴的 LTS 收集数）', () => {
  it('只数最高阶段是 LTS 的种数，其他阶段不算', () => {
    const save = withDex(['001', '002', '003'], ['001', '002', '003']);
    const withStages: SaveV6 = {
      ...save,
      dex: {
        ...save.dex,
        bestStage: { '001': 'lts', '002': 'rc', '003': 'lts' },
      },
    };
    expect(ltsCollected(withStages)).toBe(2);
    expect(ltsCollected(save)).toBe(0);
  });
});

describe('hasShiny', () => {
  it('只要有闪光个体就为真', () => {
    const save = newSave(NOW, createRng(2));
    expect(hasShiny(save, '001')).toBe(false);
    const withShiny: SaveV6 = {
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
          reviewed: false,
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
