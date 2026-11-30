import type { Rng } from './rng';
import type { Encounter } from './world';

/** 尺子上的判定区，start 和 width 都是 0–1 的比例。 */
export interface Zone {
  start: number;
  width: number;
}

export type AttemptOutcome = 'caught' | 'miss' | 'escaped';

/**
 * 指针位置：0 → 1 → 0 的三角波往返，elapsed = 0 时为 0。
 * oneWayMs 是单程时间；负数的时间按往回绕处理。
 */
export function pointerPos(elapsedMs: number, oneWayMs: number): number {
  if (!(oneWayMs > 0)) {
    throw new RangeError(`oneWayMs 必须是正数，收到 ${oneWayMs}`);
  }
  const period = oneWayMs * 2;
  const t = ((elapsedMs % period) + period) % period;
  return t <= oneWayMs ? t / oneWayMs : 2 - t / oneWayMs;
}

/**
 * 打断点的滚动位置（U3）：0 → 1 单向循环（锯齿波），elapsed = 0 时为 0。
 * oneWayMs 是滚完一圈的时间；负数的时间按往回绕处理。
 * 和 pointerPos 的往返相比，同样的速度、同样频率地经过判定区，难度不变。
 */
export function scrollPos(elapsedMs: number, oneWayMs: number): number {
  if (!(oneWayMs > 0)) {
    throw new RangeError(`oneWayMs 必须是正数，收到 ${oneWayMs}`);
  }
  const t = ((elapsedMs % oneWayMs) + oneWayMs) % oneWayMs;
  return t / oneWayMs;
}

/** 随机判定区：start 在 [0, 1 - width] 上均匀分布。 */
export function rollZone(width: number, rng: Rng): Zone {
  if (!(width > 0) || width > 1) {
    throw new RangeError(`判定区宽度必须在 (0, 1] 之间，收到 ${width}`);
  }
  return { start: rng.next() * (1 - width), width };
}

/** 停在 pos 是否算命中。判定区两端都算在内。 */
export function judge(pos: number, zone: Zone): boolean {
  return pos >= zone.start && pos <= zone.start + zone.width;
}

/**
 * 一次尝试的结果：命中就抓到；没中则剩余次数减 attemptsCost（默认 1），减到 0 就逃跑。
 * attemptsCost 为 0 时这次没中不扣机会（回滚鼹鼠、Vim 隐士，由 core/specials.ts 的 missCost 算好传进来）。
 * 不修改入参，返回新的遭遇。
 */
export function applyAttempt(
  encounter: Encounter,
  hit: boolean,
  attemptsCost: 0 | 1 = 1,
): { encounter: Encounter; outcome: AttemptOutcome } {
  if (hit) {
    return { encounter, outcome: 'caught' };
  }
  const attemptsLeft = Math.max(0, encounter.attemptsLeft - attemptsCost);
  return {
    encounter: { ...encounter, attemptsLeft },
    outcome: attemptsLeft === 0 ? 'escaped' : 'miss',
  };
}
