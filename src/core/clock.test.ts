import { describe, expect, it } from 'vitest';
import { createGameClock, createManualClock, createSystemClock } from './clock';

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

describe('createGameClock', () => {
  it('没有改动时跟随底层时钟', () => {
    const base = createManualClock(1_000);
    const game = createGameClock(base);
    expect(game.now()).toBe(1_000);
    base.advance(500);
    expect(game.now()).toBe(1_500);
  });

  it('setTime 把游戏时间设到指定值，之后继续走', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    base.advance(5_000);
    game.setTime(100_000);
    expect(game.now()).toBe(100_000);
    base.advance(2_000);
    expect(game.now()).toBe(102_000);
  });

  it('advance 让游戏时间前进指定毫秒', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    game.advance(60 * 60_000);
    expect(game.now()).toBe(60 * 60_000);
    base.advance(1_000);
    expect(game.now()).toBe(60 * 60_000 + 1_000);
  });

  it('倍速影响游戏时间的流速，改倍速前已经走过的时间不重算', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    base.advance(500);
    game.setSpeed(60);
    expect(game.getSpeed()).toBe(60);
    expect(game.now()).toBe(500);
    base.advance(100);
    expect(game.now()).toBe(500 + 100 * 60);
    game.setSpeed(1);
    base.advance(10);
    expect(game.now()).toBe(500 + 100 * 60 + 10);
  });

  it('倍速 600 时真实 1 秒对应游戏 10 分钟', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    game.setSpeed(600);
    base.advance(1_000);
    expect(game.now()).toBe(600_000);
  });

  it('在倍速下 advance 仍按游戏时间前进', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    game.setSpeed(60);
    base.advance(1_000);
    game.advance(10 * 60_000);
    expect(game.now()).toBe(60_000 + 10 * 60_000);
    base.advance(1_000);
    expect(game.now()).toBe(60_000 + 10 * 60_000 + 60_000);
  });

  it('reset 回到真实时间、倍速 1', () => {
    const base = createManualClock(0);
    const game = createGameClock(base);
    game.setTime(5_000_000);
    game.setSpeed(600);
    base.advance(1_000);
    game.reset();
    expect(game.getSpeed()).toBe(1);
    expect(game.now()).toBe(base.now());
    base.advance(250);
    expect(game.now()).toBe(base.now());
  });

  it('倍速不能是负数或非有限数', () => {
    const game = createGameClock(createManualClock(0));
    expect(() => game.setSpeed(-1)).toThrow(RangeError);
    expect(() => game.setSpeed(Number.NaN)).toThrow(RangeError);
    expect(() => game.setSpeed(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
