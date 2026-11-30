import { describe, expect, it } from 'vitest';
import { applyAttempt, judge, pointerPos, rollZone, scrollPos } from './capture';
import type { Rng } from './rng';
import type { Encounter } from './world';

/** 只用于 rollZone 的假随机数源，其他地方调用直接报错。 */
function fakeRng(next: number): Rng {
  return {
    next: () => next,
    int: () => {
      throw new Error('这个测试不该用 int');
    },
    pick: () => {
      throw new Error('这个测试不该用 pick');
    },
    chance: () => {
      throw new Error('这个测试不该用 chance');
    },
  };
}

function encounter(attemptsLeft = 3): Encounter {
  return {
    id: '0123456789ab',
    creatureId: '001',
    location: 'workspace',
    level: 3,
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    createdAt: 1_000,
    attemptsLeft,
  };
}

describe('pointerPos', () => {
  it('0 → 1 → 0 的三角波，elapsed = 0 时为 0', () => {
    expect(pointerPos(0, 1600)).toBe(0);
    expect(pointerPos(800, 1600)).toBe(0.5);
    expect(pointerPos(1600, 1600)).toBe(1);
    expect(pointerPos(2400, 1600)).toBe(0.5);
    expect(pointerPos(3200, 1600)).toBe(0);
  });

  it('超过一个来回后从头再来', () => {
    expect(pointerPos(4000, 1600)).toBe(0.5);
    expect(pointerPos(4800, 1600)).toBe(1);
  });

  it('负数时间按往回绕处理', () => {
    expect(pointerPos(-800, 1600)).toBe(0.5);
    expect(pointerPos(-1600, 1600)).toBe(1);
  });

  it('oneWayMs 不是正数时报错', () => {
    expect(() => pointerPos(0, 0)).toThrow(RangeError);
    expect(() => pointerPos(0, -1)).toThrow(RangeError);
  });
});

describe('rollZone', () => {
  it('start 在 [0, 1 - width] 上均匀随机', () => {
    expect(rollZone(0.3, fakeRng(0))).toEqual({ start: 0, width: 0.3 });
    expect(rollZone(0.3, fakeRng(0.5))).toEqual({ start: 0.35, width: 0.3 });
    expect(rollZone(0.3, fakeRng(0.999999)).start).toBeCloseTo(0.7, 5);
    expect(rollZone(1, fakeRng(0.7))).toEqual({ start: 0, width: 1 });
  });

  it('宽度不在 (0, 1] 之间时报错', () => {
    expect(() => rollZone(0, fakeRng(0.5))).toThrow(RangeError);
    expect(() => rollZone(1.2, fakeRng(0.5))).toThrow(RangeError);
  });
});

describe('judge', () => {
  const zone = { start: 0.3, width: 0.2 };

  it('判定区两端都算命中', () => {
    expect(judge(0.3, zone)).toBe(true);
    expect(judge(0.4, zone)).toBe(true);
    expect(judge(0.5, zone)).toBe(true);
  });

  it('判定区外不算命中', () => {
    expect(judge(0.2999, zone)).toBe(false);
    expect(judge(0.5001, zone)).toBe(false);
    expect(judge(0, zone)).toBe(false);
  });
});

describe('applyAttempt', () => {
  it('命中就抓到，剩余次数不变', () => {
    const before = encounter(3);
    const result = applyAttempt(before, true);
    expect(result.outcome).toBe('caught');
    expect(result.encounter.attemptsLeft).toBe(3);
    expect(before.attemptsLeft).toBe(3);
  });

  it('没中则剩余次数减一，还没减完是 miss', () => {
    const result = applyAttempt(encounter(3), false);
    expect(result.outcome).toBe('miss');
    expect(result.encounter.attemptsLeft).toBe(2);
  });

  it('减到 0 就是 escaped', () => {
    const result = applyAttempt(encounter(1), false);
    expect(result.outcome).toBe('escaped');
    expect(result.encounter.attemptsLeft).toBe(0);
  });

  it('剩余次数已经是 0 时也不会变成负数', () => {
    const result = applyAttempt(encounter(0), false);
    expect(result.outcome).toBe('escaped');
    expect(result.encounter.attemptsLeft).toBe(0);
  });

  it('attemptsCost 为 0 时没中不扣机会，剩 1 次也不逃跑（回滚鼹鼠、Vim 隐士）', () => {
    const kept = applyAttempt(encounter(3), false, 0);
    expect(kept.outcome).toBe('miss');
    expect(kept.encounter.attemptsLeft).toBe(3);
    const stuck = applyAttempt(encounter(1), false, 0);
    expect(stuck.outcome).toBe('miss');
    expect(stuck.encounter.attemptsLeft).toBe(1);
  });

  it('attemptsCost 为 0 时抓到照常抓到', () => {
    expect(applyAttempt(encounter(1), true, 0).outcome).toBe('caught');
  });
});

describe('scrollPos', () => {
  it('0 → 1 单向循环，elapsed = 0 时为 0', () => {
    expect(scrollPos(0, 1600)).toBe(0);
    expect(scrollPos(800, 1600)).toBe(0.5);
    expect(scrollPos(1200, 1600)).toBe(0.75);
  });

  it('滚完一圈回到 0，接着再滚', () => {
    expect(scrollPos(1600, 1600)).toBe(0);
    expect(scrollPos(2000, 1600)).toBe(0.25);
  });

  it('负数时间往回绕', () => {
    expect(scrollPos(-400, 1600)).toBe(0.75);
  });

  it('oneWayMs 不是正数时抛错', () => {
    expect(() => scrollPos(0, 0)).toThrow(RangeError);
    expect(() => scrollPos(0, -1)).toThrow(RangeError);
  });
});
