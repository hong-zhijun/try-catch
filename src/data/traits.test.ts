import { describe, expect, it } from 'vitest';
import { creatures } from './creatures';
import { skills } from './skills';
import { editors, traitConfig } from './traits';

describe('个体差异配置（B8）', () => {
  it('editorSkill 的键和 editors 一一对应，每个编辑器技能都在技能表里', () => {
    const keys = Object.keys(traitConfig.editorSkill).sort();
    expect(keys).toEqual([...editors].sort());
    const ids = new Set(skills.map((s) => s.id));
    for (const id of Object.values(traitConfig.editorSkill)) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it('编辑器技能在 Lv.20 学会，族群为 null（通用，不吃克制）', () => {
    expect(traitConfig.editorSkillLevel).toBe(20);
    for (const id of Object.values(traitConfig.editorSkill)) {
      expect(skills.find((s) => s.id === id)?.family, id).toBeNull();
    }
  });

  it('缩进流派：空格派体力、防御 ×1.05，Tab 派攻击、速度 ×1.05', () => {
    expect(traitConfig.indent.space).toEqual({ hp: 1.05, def: 1.05, atk: 1, spd: 1 });
    expect(traitConfig.indent.tab).toEqual({ hp: 1, def: 1, atk: 1.05, spd: 1.05 });
  });

  it('作息：早起型 06:00–12:00、夜猫型 19:00–06:00，都 ×1.1', () => {
    expect(traitConfig.schedule.early).toEqual({
      window: { start: '06:00', end: '12:00' },
      multiplier: 1.1,
    });
    expect(traitConfig.schedule.night).toEqual({
      window: { start: '19:00', end: '06:00' },
      multiplier: 1.1,
    });
  });

  it('缩进蛇（011）和缩进巨蟒（012）是唯一有 indent-exp 的，空格派 ×1.2、Tab 派 ×0.8', () => {
    const withPassive = creatures
      .filter((c) => (c.passives ?? []).some((p) => p.kind === 'indent-exp'))
      .map((c) => c.id);
    expect(withPassive).toEqual(['011', '012']);
    for (const id of withPassive) {
      const passive = creatures.find((c) => c.id === id)?.passives?.[0];
      expect(passive).toEqual({ kind: 'indent-exp', space: 1.2, tab: 0.8 });
    }
  });
});
