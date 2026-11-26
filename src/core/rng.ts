/** 随机数源。业务代码统一通过这里取随机数，测试里传入固定 seed。 */
export interface Rng {
  /** [0, 1) 之间的随机小数。 */
  next(): number;
  /** [min, max] 之间的随机整数，两端都包含。 */
  int(min: number, max: number): number;
  /** 从非空数组里随机取一项。 */
  pick<T>(items: readonly T[]): T;
  /** 以概率 p 返回 true，p 在 0 到 1 之间。 */
  chance(p: number): boolean;
}

/** mulberry32：小而快的 32 位伪随机数生成器，结果只依赖 seed。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 创建随机数源。
 * 不传 seed 时自行生成一个。本文件是业务代码唯一允许调用 Math.random 的地方。
 */
export function createRng(seed?: number): Rng {
  const source = mulberry32(seed ?? Math.floor(Math.random() * 4294967296));

  const next = (): number => source();

  const int = (min: number, max: number): number => {
    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      throw new RangeError(`int 需要整数参数，收到 ${min}, ${max}`);
    }
    if (max < min) {
      throw new RangeError(`int 的 max 不能小于 min，收到 ${min}, ${max}`);
    }
    return min + Math.floor(next() * (max - min + 1));
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new RangeError('pick 不能用于空数组');
    }
    return items[int(0, items.length - 1)];
  };

  const chance = (p: number): boolean => next() < p;

  return { next, int, pick, chance };
}
