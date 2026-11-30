import { describe, expect, it } from 'vitest';
import { areas } from './areas';
import { creatures } from './creatures';
import type { CreatureDef, FamilyId, LocationId, RarityId, TimeWindow } from './types';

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

/** 全天：00:00–24:00，没有星期限制（E2 第 4 节「全天出没」）。 */
function isAllDay(w: TimeWindow): boolean {
  return w.start === '00:00' && w.end === '24:00' && w.days === undefined;
}

/** 首批 001–034（02 文档）。 */
const FIRST_BATCH = creatures.filter((c) => c.id <= '034');
/** 第二批 035–120（08 文档）。 */
const SECOND_BATCH = creatures.filter((c) => c.id >= '035');
/** 从低到高的稀有度，用来比较进化前后。 */
const RARITY_ORDER: RarityId[] = ['debug', 'info', 'warn', 'error', 'fatal'];

function familyCounts(list: CreatureDef[]): Record<FamilyId, number> {
  const count = (family: FamilyId) => list.filter((c) => c.family === family).length;
  return {
    bug: count('bug'),
    stack: count('stack'),
    office: count('office'),
    life: count('life'),
    mystic: count('mystic'),
  };
}

function rarityCounts(list: CreatureDef[]): Record<RarityId, number> {
  const count = (rarity: RarityId) => list.filter((c) => c.rarity === rarity).length;
  return {
    debug: count('debug'),
    info: count('info'),
    warn: count('warn'),
    error: count('error'),
    fatal: count('fatal'),
  };
}

describe('精灵配置一致性', () => {
  it('共 120 条，编号从 001 到 120 连续且唯一', () => {
    expect(creatures).toHaveLength(120);
    const ids = creatures.map((c) => c.id);
    expect(new Set(ids).size).toBe(120);
    const expected = Array.from({ length: 120 }, (_, i) => String(i + 1).padStart(3, '0'));
    expect(ids).toEqual(expected);
  });

  it('族群数量：首批为 10 / 10 / 5 / 4 / 5，第二批为 21 / 22 / 11 / 13 / 19', () => {
    expect(familyCounts(FIRST_BATCH)).toEqual({
      bug: 10,
      stack: 10,
      office: 5,
      life: 4,
      mystic: 5,
    });
    expect(familyCounts(SECOND_BATCH)).toEqual({
      bug: 21,
      stack: 22,
      office: 11,
      life: 13,
      mystic: 19,
    });
  });

  it('稀有度：首批数量为 8 / 7 / 7 / 10 / 2，编号与 02 文档 2.2 节一致；第二批为 24 / 26 / 23 / 11 / 2', () => {
    const idsOf = (rarity: RarityId) =>
      FIRST_BATCH.filter((c) => c.rarity === rarity)
        .map((c) => c.id)
        .join(' ');
    expect(idsOf('debug')).toBe('001 009 011 015 021 025 026 030');
    expect(idsOf('info')).toBe('002 006 013 017 023 028 031');
    expect(idsOf('warn')).toBe('005 012 016 018 022 027 029');
    expect(idsOf('error')).toBe('003 004 007 008 014 019 020 024 032 033');
    expect(idsOf('fatal')).toBe('010 034');
    expect(rarityCounts(SECOND_BATCH)).toEqual({
      debug: 24,
      info: 26,
      warn: 23,
      error: 11,
      fatal: 2,
    });
  });

  it('每条 evolution.from 指向的编号存在，且来源的稀有度不高于进化形态（E2 第 4 节）', () => {
    const byId = new Map(creatures.map((c) => [c.id, c]));
    for (const c of creatures) {
      if (c.evolution) {
        const source = byId.get(c.evolution.from);
        expect(source, `${c.id} 的进化来源 ${c.evolution.from}`).toBeDefined();
        if (source === undefined) continue;
        expect(
          RARITY_ORDER.indexOf(source.rarity) <= RARITY_ORDER.indexOf(c.rarity),
          `${c.id} 的进化来源 ${source.id} 稀有度更高`,
        ).toBe(true);
      }
    }
  });

  it('所有新地点（E1 的 20 个）至少有 2 种全天出没的精灵（E2 第 4 节），已知例外见下', () => {
    // 闹钟鸡（103）改成只在整点前后出没（11 文档 2.2），nap-pod 原来的两种全天出没里它占了一种，
    // 所以 nap-pod 只剩 1 种全天出没。这里明确写成例外，待主会话决定要不要给 nap-pod 补一只全天精灵。
    const exceptions: Partial<Record<LocationId, number>> = { 'nap-pod': 1 };
    for (const area of areas) {
      if (area.id === 'floor-3') continue;
      for (const location of area.locations) {
        const allDay = creatures.filter((c) =>
          c.habitats.some((h) => h.location === location && h.windows.some(isAllDay)),
        );
        expect(allDay.length, `${location} 全天出没的精灵`).toBeGreaterThanOrEqual(
          exceptions[location] ?? 2,
        );
      }
    }
  });

  it('第二批：有被动或特殊机制的写 mechanicNote，都没有的不写（E2 第 1 节；特殊捕捉的精灵也写一句）', () => {
    for (const c of SECOND_BATCH) {
      const hasPassive = (c.passives?.length ?? 0) > 0;
      const hasSpecial = c.special !== undefined;
      expect(c.mechanicNote !== undefined, `${c.id} ${c.name}`).toBe(hasPassive || hasSpecial);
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
      // 第二批特殊捕捉（11 文档第 2 节）
      '035': 'cursor-blink',
      '046': 'single-step',
      '054': 'vim',
      '058': 'tab-litter',
      '060': 'popup',
      '067': 'lost-sheep',
      '070': 'white-screen',
      '073': 'nan',
      '077': 'zombie',
      '081': 'horn',
      '084': 'dirty-read',
      '085': 'rollback',
      '103': 'alarm',
      '114': 'commented',
      '117': 'magic-number',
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
