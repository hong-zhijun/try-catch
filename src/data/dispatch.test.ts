import { describe, expect, it } from 'vitest';
import { creatures } from './creatures';
import { families } from './families';
import {
  dispatchCombos,
  dispatchConfig,
  dispatchEvents,
  dispatchTemplates,
  dispatchTitles,
  type DispatchDifficulty,
} from './dispatch';

const DIFFICULTIES: DispatchDifficulty[] = ['easy', 'normal', 'hard'];
const CREATURE_IDS = new Set(creatures.map((c) => c.id));

describe('工单模板（11 文档第 7 节）', () => {
  it('模板 id 不重复', () => {
    const ids = dispatchTemplates.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每个难度的模板够每天抽的张数，简单至少 2 个', () => {
    for (const difficulty of DIFFICULTIES) {
      const count = dispatchTemplates.filter((item) => item.difficulty === difficulty).length;
      expect(count).toBeGreaterThanOrEqual(dispatchConfig.ticketsPerDay[difficulty]);
    }
    expect(dispatchConfig.ticketsPerDay.easy).toBeGreaterThanOrEqual(2);
  });

  it('人数 1–3；族群要求的个数加起来不超过人数；族群编号都认识', () => {
    for (const item of dispatchTemplates) {
      expect(item.slots).toBeGreaterThanOrEqual(1);
      expect(item.slots).toBeLessThanOrEqual(3);
      const total = Object.values(item.families).reduce((sum, count) => sum + (count ?? 0), 0);
      expect(total).toBeLessThanOrEqual(item.slots);
      for (const family of Object.keys(item.families)) {
        expect(Object.hasOwn(families, family)).toBe(true);
      }
    }
  });
});

describe('组合彩蛋（11 文档第 8 节）', () => {
  it('组合 id 不重复；成员 2–3 项，每项都有编号，编号都存在', () => {
    const ids = dispatchCombos.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const combo of dispatchCombos) {
      expect(combo.members.length).toBeGreaterThanOrEqual(2);
      expect(combo.members.length).toBeLessThanOrEqual(3);
      for (const slot of combo.members) {
        expect(slot.length).toBeGreaterThan(0);
        for (const id of slot) {
          expect(CREATURE_IDS.has(id)).toBe(true);
        }
      }
    }
  });
});

describe('随机事件（11 文档第 9 节）', () => {
  it('事件权重都大于 0；概率在 0 到 1 之间', () => {
    for (const event of dispatchEvents) {
      expect(event.weight).toBeGreaterThan(0);
    }
    expect(dispatchConfig.eventChance).toBeGreaterThan(0);
    expect(dispatchConfig.eventChance).toBeLessThan(1);
  });
});

describe('称号（11 文档 W29）', () => {
  it('同一条线里按 need 从小到大排，id 不重复', () => {
    const ids = dispatchTitles.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const line of new Set(dispatchTitles.map((item) => item.line))) {
      const needs = dispatchTitles.filter((item) => item.line === line).map((item) => item.need);
      expect(needs).toEqual([...needs].sort((a, b) => a - b));
    }
  });
});
