import { describe, expect, it } from 'vitest';
import { coopConfig } from './coop-config';
import { creatures } from './creatures';
import { dexHintOf, encounterHintsOf, specialConfig, specialHints } from './special-config';
import type { SpecialId } from './types';

describe('specialHints', () => {
  it('每条暗示文案对应的特殊机制都有精灵在用', () => {
    const used = new Set(creatures.map((c) => c.special));
    for (const special of Object.keys(specialHints.encounter)) {
      expect(used.has(special as (typeof creatures)[number]['special'])).toBe(true);
    }
  });

  it('有配置的机制返回文案，没有的返回空数组', () => {
    expect(encounterHintsOf('off-by-one').length).toBeGreaterThan(0);
    expect(encounterHintsOf('starter')).toEqual([]);
    expect(encounterHintsOf(undefined)).toEqual([]);
  });

  it('11 文档第 2 节的 15 种都有遭遇提示', () => {
    const added: SpecialId[] = [
      'cursor-blink',
      'single-step',
      'magic-number',
      'nan',
      'white-screen',
      'commented',
      'popup',
      'rollback',
      'vim',
      'zombie',
      'tab-litter',
      'lost-sheep',
      'dirty-read',
      'alarm',
      'horn',
    ];
    for (const special of added) {
      expect(encounterHintsOf(special).length, special).toBeGreaterThan(0);
    }
  });
});

describe('图鉴提示（dexHintOf）', () => {
  it('每条图鉴文案对应的特殊机制都有精灵在用', () => {
    const used = new Set(creatures.map((c) => c.special));
    for (const special of Object.keys(specialHints.dex)) {
      expect(used.has(special as SpecialId)).toBe(true);
    }
  });

  it('有特殊机制的精灵都有图鉴文案，只有 starter 没有', () => {
    for (const creature of creatures) {
      if (creature.special === undefined) continue;
      expect(dexHintOf(creature.special) !== null, creature.name).toBe(
        creature.special !== 'starter',
      );
    }
  });

  it('普通精灵和没有文案的机制返回 null', () => {
    expect(dexHintOf(undefined)).toBeNull();
    expect(dexHintOf('starter')).toBeNull();
  });

  it('文案里的数字从配置拼出来', () => {
    expect(dexHintOf('tick-slime')).toContain(
      `放满 ${specialConfig.tickSlime.overflowAfterMs / 60_000} 分钟`,
    );
    expect(dexHintOf('deadlock')).toContain(`${coopConfig.windowMs / 60_000} 分钟内`);
    expect(dexHintOf('magic-number')).toContain(
      `${Math.round(specialConfig.magicNumber.zoneStart * 100)}%`,
    );
    expect(dexHintOf('zombie')).toContain(`最多回来 ${specialConfig.zombie.maxReturns} 次`);
    expect(dexHintOf('tab-litter')).toContain(`一窝最多 ${specialConfig.tabLitter.maxLitter} 只`);
    expect(dexHintOf('alarm')).toContain(`整点前后 ${specialConfig.alarm.aroundMs / 60_000} 分钟`);
  });
});
