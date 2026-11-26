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
