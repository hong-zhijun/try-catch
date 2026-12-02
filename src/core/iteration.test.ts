import { describe, expect, it } from 'vitest';
import { iterationConfig } from '../data/iteration-config';
import { createRng } from './rng';
import { newSave } from './save';
import {
  applyIterationDelivery,
  iterationLabel,
  iterationWindow,
  type IterationDelivery,
} from './iteration';

/** 北京时间（UTC+8）。 */
const OFFSET = 480;

/** 北京时间 2026-11-30（周一）10:00。 */
const MONDAY_10 = Date.UTC(2026, 10, 30, 10 - 8, 0);
const WEEK_START = MONDAY_10;
/** 北京时间 2026-12-04（周五）18:00。 */
const FRIDAY_18 = Date.UTC(2026, 11, 4, 18 - 8, 0);
/** 北京时间 2026-12-07（下周一）10:00。 */
const NEXT_MONDAY_10 = Date.UTC(2026, 11, 7, 10 - 8, 0);

describe('iterationWindow', () => {
  it('周一 10:00 开新周期，到周五 18:00 结束', () => {
    expect(iterationWindow(MONDAY_10, OFFSET)).toEqual({
      startsAt: WEEK_START,
      endsAt: FRIDAY_18,
      nextStartsAt: NEXT_MONDAY_10,
    });
  });

  it('周一 10:00 之前还算上一周（显示已发版）', () => {
    const monday0910 = Date.UTC(2026, 10, 30, 9 - 8, 10);
    const window = iterationWindow(monday0910, OFFSET);
    expect(window.startsAt).toBe(Date.UTC(2026, 10, 23, 10 - 8, 0));
    expect(window.endsAt).toBe(Date.UTC(2026, 10, 27, 18 - 8, 0));
    expect(window.nextStartsAt).toBe(WEEK_START);
  });

  it('周五 17:59 还在本周，过了 18:00 还是这一周（已经结束）', () => {
    const friday1759 = Date.UTC(2026, 11, 4, 17 - 8, 59);
    expect(iterationWindow(friday1759, OFFSET).startsAt).toBe(WEEK_START);
    expect(iterationWindow(FRIDAY_18, OFFSET).startsAt).toBe(WEEK_START);
  });

  it('周六周日还是这一周，下周一 10:00 才换', () => {
    const saturday = Date.UTC(2026, 11, 5, 12 - 8, 0);
    expect(iterationWindow(saturday, OFFSET)).toEqual({
      startsAt: WEEK_START,
      endsAt: FRIDAY_18,
      nextStartsAt: NEXT_MONDAY_10,
    });
    expect(iterationWindow(NEXT_MONDAY_10, OFFSET).startsAt).toBe(NEXT_MONDAY_10);
  });

  it('周期长度按配置算：周一起点到现在是 4 天 8 小时', () => {
    const window = iterationWindow(MONDAY_10, OFFSET);
    expect(window.endsAt - window.startsAt).toBe(
      (iterationConfig.endWeekday - iterationConfig.startWeekday) * 24 * 60 * 60_000 +
        (iterationConfig.endHour - iterationConfig.startHour) * 60 * 60_000,
    );
  });
});

describe('iterationLabel', () => {
  it('2026-11-30 那一周是 v2026.W49', () => {
    expect(iterationLabel(WEEK_START, OFFSET)).toBe('v2026.W49');
  });

  it('跨年的那一周按 ISO 年算：2025-12-29 是 v2026.W01', () => {
    const monday = Date.UTC(2025, 11, 29, 10 - 8, 0);
    expect(iterationLabel(monday, OFFSET)).toBe('v2026.W01');
  });

  it('一周里的每一天标签一样', () => {
    const friday = Date.UTC(2026, 11, 4, 18 - 8, 0);
    expect(iterationLabel(friday, OFFSET)).toBe(iterationLabel(WEEK_START, OFFSET));
  });
});

function deliveryOf(over: Partial<IterationDelivery> = {}): IterationDelivery {
  return {
    id: 'iteration-1-7',
    kind: 'iteration',
    at: FRIDAY_18,
    iterationId: 1,
    label: 'v2026.W49',
    achieved: true,
    rank: 3,
    commits: 42,
    blocks: { runtime: 5, exception: 3 },
    points: 30,
    ...over,
  };
}

describe('applyIterationDelivery', () => {
  it('加捕获块和复用点，写一条发版日志', () => {
    const save = newSave(MONDAY_10, createRng(1));
    const next = applyIterationDelivery(save, deliveryOf(), FRIDAY_18);
    expect(next.supplies.blocks.runtime).toBe(save.supplies.blocks.runtime + 5);
    expect(next.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 3);
    expect(next.supplies.points).toBe(save.supplies.points + 30);
    expect(next.log[0]?.text).toBe('released: v2026.W49 发版奖励（第 3 名）');
    expect(next.appliedDeliveries.at(-1)).toBe('iteration-1-7');
  });

  it('没达成时日志写参与奖', () => {
    const save = newSave(MONDAY_10, createRng(1));
    const next = applyIterationDelivery(
      save,
      deliveryOf({ id: 'iteration-1-8', achieved: false, blocks: { runtime: 2 }, points: 10 }),
      FRIDAY_18,
    );
    expect(next.log[0]?.text).toBe('released: v2026.W49 参与奖');
    expect(next.supplies.points).toBe(save.supplies.points + 10);
  });

  it('同一张单不重复应用', () => {
    const save = newSave(MONDAY_10, createRng(1));
    const once = applyIterationDelivery(save, deliveryOf(), FRIDAY_18);
    expect(applyIterationDelivery(once, deliveryOf(), FRIDAY_18)).toBe(once);
  });
});
