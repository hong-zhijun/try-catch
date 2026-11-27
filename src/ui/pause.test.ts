import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPaused, setPaused, subscribePause } from './pause';

/** 每个用例结束后清掉两个原因，模块级状态不串到下一个用例。 */
afterEach(() => {
  setPaused('boss', false);
  setPaused('hidden', false);
});

describe('暂停总线', () => {
  it('两个原因任意一个为真就暂停，全部清掉才恢复', () => {
    expect(isPaused()).toBe(false);

    setPaused('boss', true);
    expect(isPaused()).toBe(true);

    setPaused('hidden', true);
    expect(isPaused()).toBe(true);

    setPaused('boss', false);
    expect(isPaused()).toBe(true);

    setPaused('hidden', false);
    expect(isPaused()).toBe(false);
  });

  it('重复设置同一个原因不会重复通知订阅者', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePause(listener);

    setPaused('boss', true);
    setPaused('boss', true);
    setPaused('boss', false);
    setPaused('boss', false);

    expect(listener.mock.calls).toEqual([[true], [false]]);
    unsubscribe();
  });

  it('订阅拿到整体暂停状态的变化，取消订阅后不再收到通知', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePause(listener);

    setPaused('boss', true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(true);

    // 整体仍然暂停：再来一个原因不算状态变化
    setPaused('hidden', true);
    expect(listener).toHaveBeenCalledTimes(1);

    setPaused('boss', false);
    expect(listener).toHaveBeenCalledTimes(1);

    setPaused('hidden', false);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(false);

    unsubscribe();
    setPaused('boss', true);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
