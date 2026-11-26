import { describe, expect, it } from 'vitest';
import { createManualClock, createSystemClock } from './clock';

describe('createManualClock', () => {
  it('返回起始时间', () => {
    const clock = createManualClock(1_000);
    expect(clock.now()).toBe(1_000);
  });

  it('advance 按毫秒推进', () => {
    const clock = createManualClock(0);
    clock.advance(60_000);
    expect(clock.now()).toBe(60_000);
    clock.advance(1);
    expect(clock.now()).toBe(60_001);
  });

  it('set 直接设置时间', () => {
    const clock = createManualClock(0);
    clock.advance(500);
    clock.set(10_000);
    expect(clock.now()).toBe(10_000);
    clock.advance(250);
    expect(clock.now()).toBe(10_250);
  });
});

describe('createSystemClock', () => {
  it('返回毫秒时间戳，且与系统时间接近', () => {
    const clock = createSystemClock();
    const before = Date.now();
    const now = clock.now();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});
