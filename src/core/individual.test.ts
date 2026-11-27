import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { editors, indentLabels, scheduleLabels } from '../data/traits';
import { makeId, rollLevel, rollShiny, rollTraits, versionOf } from './individual';
import { createRng } from './rng';

function byId(id: string) {
  const found = creatures.find((c) => c.id === id);
  if (!found) throw new Error(`测试数据缺失 ${id}`);
  return found;
}

function range(values: number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}

describe('rollLevel', () => {
  it('有进化等级的精灵：取 [进化等级, 进化等级 + 5]，两端都能取到', () => {
    // 002 缺陷甲，进化等级 16
    const rng = createRng(1);
    const levels = Array.from({ length: 3000 }, () => rollLevel(byId('002'), rng));
    expect(range(levels)).toEqual([16, 21]);
  });

  it('无进化等级的精灵：按稀有度取野生等级区间', () => {
    const rng = createRng(2);
    // 001 DEBUG Lv.2–6
    expect(range(Array.from({ length: 3000 }, () => rollLevel(byId('001'), rng)))).toEqual([2, 6]);
    // 007 溢出姆没有进化等级（只有 note），按 ERROR 区间 Lv.15–20
    expect(range(Array.from({ length: 3000 }, () => rollLevel(byId('007'), rng)))).toEqual([
      15, 20,
    ]);
  });

  it('等级进化的形态按进化等级计算，即使稀有度不同', () => {
    const rng = createRng(3);
    // 003 事故龙进化等级 36，稀有度 ERROR，取 [36, 41]
    expect(range(Array.from({ length: 3000 }, () => rollLevel(byId('003'), rng)))).toEqual([
      36, 41,
    ]);
  });
});

describe('rollTraits', () => {
  it('缩进、作息、编辑器都在配置的选项里，且每个选项都会出现', () => {
    const rng = createRng(4);
    const seen = {
      indent: new Set<string>(),
      schedule: new Set<string>(),
      editor: new Set<string>(),
    };
    for (let i = 0; i < 3000; i++) {
      const t = rollTraits(rng);
      expect(Object.keys(indentLabels)).toContain(t.indent);
      expect(Object.keys(scheduleLabels)).toContain(t.schedule);
      expect(editors).toContain(t.editor);
      seen.indent.add(t.indent);
      seen.schedule.add(t.schedule);
      seen.editor.add(t.editor);
    }
    expect(seen.indent.size).toBe(2);
    expect(seen.schedule.size).toBe(2);
    expect(seen.editor.size).toBe(editors.length);
  });
});

describe('rollShiny', () => {
  it('闪光概率约为 1/1000', () => {
    const rng = createRng(5);
    let count = 0;
    const trials = 200_000;
    for (let i = 0; i < trials; i++) {
      if (rollShiny(rng)) count++;
    }
    // 期望约 200 次，允许较宽的范围，固定种子下结果稳定
    expect(count).toBeGreaterThan(120);
    expect(count).toBeLessThan(290);
  });
});

describe('makeId', () => {
  it('生成 12 位十六进制字符串', () => {
    const rng = createRng(6);
    const id = makeId(rng);
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(makeId(rng)).not.toBe(id);
  });
});

describe('versionOf', () => {
  it('等级换算成版本号', () => {
    expect(versionOf(5)).toBe('v0.5');
    expect(versionOf(18)).toBe('v1.8');
    expect(versionOf(23)).toBe('v2.3');
    expect(versionOf(60)).toBe('v6.0');
  });

  it('传了阶段就加后缀：alpha、beta、rc、LTS 有后缀，stable 没有（B5）', () => {
    expect(versionOf(5, 'alpha')).toBe('v0.5-alpha');
    expect(versionOf(23, 'beta')).toBe('v2.3-beta');
    expect(versionOf(38, 'rc')).toBe('v3.8-rc');
    expect(versionOf(46, 'stable')).toBe('v4.6');
    expect(versionOf(60, 'lts')).toBe('v6.0-LTS');
  });

  it('不传阶段（野生精灵）不加后缀', () => {
    expect(versionOf(23)).toBe('v2.3');
  });
});
