import { describe, expect, it } from 'vitest';
import { creatures } from './creatures';
import type { FamilyId, RarityId, TimeWindow } from './types';

/** 'HH:MM'，允许 00:00–23:59，以及 24:00。 */
function isValidClock(value: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24) return min === 0;
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

function allWindows(): TimeWindow[] {
  return creatures.flatMap((c) => c.habitats.flatMap((h) => h.windows));
}

describe('精灵配置一致性', () => {
  it('共 34 条，编号从 001 到 034 连续且唯一', () => {
    expect(creatures).toHaveLength(34);
    const ids = creatures.map((c) => c.id);
    expect(new Set(ids).size).toBe(34);
    const expected = Array.from({ length: 34 }, (_, i) => String(i + 1).padStart(3, '0'));
    expect(ids).toEqual(expected);
  });

  it('族群数量为 10 / 10 / 5 / 4 / 5', () => {
    const count = (family: FamilyId) => creatures.filter((c) => c.family === family).length;
    expect(count('bug')).toBe(10);
    expect(count('stack')).toBe(10);
    expect(count('office')).toBe(5);
    expect(count('life')).toBe(4);
    expect(count('mystic')).toBe(5);
  });

  it('稀有度数量为 8 / 7 / 7 / 10 / 2，且编号与 02 文档 2.2 节一致', () => {
    const idsOf = (rarity: RarityId) =>
      creatures
        .filter((c) => c.rarity === rarity)
        .map((c) => c.id)
        .join(' ');
    expect(idsOf('debug')).toBe('001 009 011 015 021 025 026 030');
    expect(idsOf('info')).toBe('002 006 013 017 023 028 031');
    expect(idsOf('warn')).toBe('005 012 016 018 022 027 029');
    expect(idsOf('error')).toBe('003 004 007 008 014 019 020 024 032 033');
    expect(idsOf('fatal')).toBe('010 034');
  });

  it('每条 evolution.from 指向的编号存在', () => {
    const ids = new Set(creatures.map((c) => c.id));
    for (const c of creatures) {
      if (c.evolution) {
        expect(ids.has(c.evolution.from), `${c.id} 的进化来源 ${c.evolution.from}`).toBe(true);
      }
    }
  });

  it('所有时间都是合法的 HH:MM（00:00–24:00）', () => {
    for (const w of allWindows()) {
      expect(isValidClock(w.start), `start ${w.start}`).toBe(true);
      expect(isValidClock(w.end), `end ${w.end}`).toBe(true);
    }
  });

  it('days 只取 0–6', () => {
    for (const w of allWindows()) {
      for (const d of w.days ?? []) {
        expect(Number.isInteger(d) && d >= 0 && d <= 6, `days ${d}`).toBe(true);
      }
    }
  });

  it('wild 为 true 的精灵 habitats 不为空', () => {
    for (const c of creatures) {
      if (c.wild) {
        expect(c.habitats.length, `${c.id} ${c.name}`).toBeGreaterThan(0);
      }
    }
  });

  it('特殊标记只出现在约定的编号上', () => {
    const specials = Object.fromEntries(
      creatures.filter((c) => c.special).map((c) => [c.id, c.special]),
    );
    expect(specials).toEqual({
      '004': 'heisenberg',
      '005': 'race-twins',
      '006': 'tick-slime',
      '007': 'overflow',
      '008': 'deadlock',
      '009': 'off-by-one',
      '010': 'null-pointer',
      '030': 'starter',
    });
  });

  it('review 只出现在有 level 的进化上（C4，S27）', () => {
    for (const c of creatures) {
      if (c.evolution?.review !== undefined) {
        expect(c.evolution.level, `${c.id} 的 review 需要 level`).toBeDefined();
        expect(c.evolution.review, `${c.id} 的 review`).toBe(true);
      }
    }
  });
});
