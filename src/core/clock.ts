/**
 * 游戏时钟。业务代码取当前时间只能通过这里。
 * 本文件是唯一允许读取系统时间的地方。
 */
export interface Clock {
  /** 当前时间，毫秒时间戳。 */
  now(): number;
}

/** 系统时钟，读取真实时间。 */
export function createSystemClock(): Clock {
  return {
    now: () => Date.now(),
  };
}

export interface ManualClock extends Clock {
  /** 直接设置当前时间（毫秒时间戳）。 */
  set(ms: number): void;
  /** 在当前时间上前进 ms 毫秒。 */
  advance(ms: number): void;
}

/** 手动时钟，给测试和调试面板用。 */
export function createManualClock(start: number): ManualClock {
  let current = start;
  return {
    now: () => current,
    set: (ms) => {
      current = ms;
    },
    advance: (ms) => {
      current += ms;
    },
  };
}

/**
 * 游戏时钟：在真实时间的基础上，可以被调试面板改时间、改倍速。
 * 不存档，刷新页面后回到真实时间。
 */
export interface GameClock extends Clock {
  /** 把游戏时间设为 ms，之后按倍速继续走。 */
  setTime(ms: number): void;
  /** 游戏时间前进 ms。 */
  advance(ms: number): void;
  setSpeed(speed: number): void;
  getSpeed(): number;
  /** 回到真实时间、倍速 1。 */
  reset(): void;
}

/**
 * 创建游戏时钟。内部记录锚点（真实时间、游戏时间、倍速）：
 * now() = 锚点游戏时间 + (真实时间 - 锚点真实时间) * 倍速。
 * 每次改动前先把锚点更新到当前值，已经走过的时间不会被重算。
 */
export function createGameClock(base: Clock): GameClock {
  let anchorReal = base.now();
  let anchorGame = anchorReal;
  let speed = 1;

  const rebase = (): void => {
    const real = base.now();
    anchorGame += (real - anchorReal) * speed;
    anchorReal = real;
  };

  return {
    now: () => anchorGame + (base.now() - anchorReal) * speed,
    setTime(ms) {
      anchorReal = base.now();
      anchorGame = ms;
    },
    advance(ms) {
      rebase();
      anchorGame += ms;
    },
    setSpeed(next) {
      if (!Number.isFinite(next) || next < 0) {
        throw new RangeError(`倍速必须是不小于 0 的有限数，收到 ${next}`);
      }
      rebase();
      speed = next;
    },
    getSpeed: () => speed,
    reset() {
      anchorReal = base.now();
      anchorGame = anchorReal;
      speed = 1;
    },
  };
}
