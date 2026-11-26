import { describe, expect, it } from 'vitest';
import { createRng } from './rng';

describe('createRng', () => {
  it('同一 seed 得到相同的序列', () => {
    const a = createRng(20261126);
    const b = createRng(20261126);
    const seqA = Array.from({ length: 200 }, () => a.next());
    const seqB = Array.from({ length: 200 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('不同 seed 得到不同的序列', () => {
    const a = createRng(1);
    const b = createRng(2);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('next() 始终在 [0, 1) 之间', () => {
    const rng = createRng(7);
    for (let i = 0; i < 10000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int 两端都包含且不越界', () => {
    const rng = createRng(42);
    let sawMin = false;
    let sawMax = false;
    for (let i = 0; i < 10000; i++) {
      const v = rng.int(3, 7);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      if (v === 3) sawMin = true;
      if (v === 7) sawMax = true;
    }
    expect(sawMin).toBe(true);
    expect(sawMax).toBe(true);
  });

  it('int(n, n) 永远返回 n', () => {
    const rng = createRng(9);
    for (let i = 0; i < 100; i++) {
      expect(rng.int(5, 5)).toBe(5);
    }
  });

  it('int 的 max 小于 min 时报错', () => {
    const rng = createRng(1);
    expect(() => rng.int(5, 3)).toThrow(RangeError);
  });

  it('pick 只返回数组里的元素，空数组报错', () => {
    const rng = createRng(11);
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 200; i++) {
      expect(items).toContain(rng.pick(items));
    }
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('chance(0) 恒为 false，chance(1) 恒为 true', () => {
    const rng = createRng(3);
    for (let i = 0; i < 1000; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('不传 seed 也能正常使用', () => {
    const rng = createRng();
    const v = rng.int(1, 6);
    expect(v).toBeGreaterThanOrEqual(1);
    expect(v).toBeLessThanOrEqual(6);
  });
});
