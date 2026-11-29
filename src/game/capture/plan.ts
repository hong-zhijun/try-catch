/**
 * 捕捉演出的计划（U3 B1）：一场演出分几段、每段多长。纯函数，不依赖 Phaser，可以单元测试。
 * Phaser 部分（show.ts、styles/）照这里的时长播，保证每种捕获块、每种结果都不超过 U3 B2 的上限。
 */
import type { CatchResult } from '../../core/catch-block';
import type { CatchBlockId } from '../../data/catch-blocks';

/** 一段演出的名字。 */
export type CapturePhase =
  | 'throw' // 出手：飞到精灵那里
  | 'open' // 两半分开，精灵被吸进去
  | 'close' // 两半合上
  | 'wobble' // 晃一下（共三次）
  | 'celebrate' // 抓到：这个块自己的那一下
  | 'seal' // 抓到：公章、caught 文字、粒子
  | 'break' // 挣脱 / 接不住：这个块怎么坏掉，同时精灵弹回来
  | 'miss' // 断错行：擦着飞过去
  | 'fade-in' // 减少动态：块淡入、精灵淡出
  | 'result'; // 减少动态：结果

/** 每个块各段的时长（毫秒）。open + close 合起来是 U3 B2 的「收入」。 */
export interface BlockTiming {
  throw: number;
  open: number;
  close: number;
  wobble: number;
  celebrate: number;
  break: number;
  miss: number;
}

/** U3 B2 的上限。 */
export const CAPTURE_LIMITS = {
  throw: 550,
  take: 500, // open + close
  wobble: 450,
  caught: 1100, // celebrate + seal
  broke: 900,
  miss: 1200,
  reduced: 1000,
} as const;

/** 晃几下。 */
export const WOBBLE_COUNT = 3;
/** 公章那一段（所有块共用）：落章、停一拍。 */
export const SEAL_MS = 650;

/**
 * 五个块的节奏：纸板飘得慢、晃得软；红钢砸得快、晃得沉；水晶的出手是闪现，合上和收尾最长。
 * 改这里就改了演出，plan.test.ts 会检查有没有超过上限。
 */
export const blockTimings: Record<CatchBlockId, BlockTiming> = {
  typo: { throw: 550, open: 200, close: 260, wobble: 420, celebrate: 250, break: 700, miss: 1000 },
  runtime: {
    throw: 540,
    open: 180,
    close: 300,
    wobble: 400,
    celebrate: 420,
    break: 820,
    miss: 1000,
  },
  exception: {
    throw: 480,
    open: 180,
    close: 300,
    wobble: 420,
    celebrate: 400,
    break: 850,
    miss: 1000,
  },
  throwable: {
    throw: 430,
    open: 160,
    close: 330,
    wobble: 450,
    celebrate: 420,
    break: 880,
    miss: 1100,
  },
  'catch-all': {
    throw: 550,
    open: 150,
    close: 320,
    wobble: 420,
    celebrate: 440,
    break: 880,
    miss: 1150,
  },
};

/** 减少动态时的时长：淡入、停一拍、结果。 */
export const REDUCED_TIMING = { fadeIn: 250, result: 600 } as const;

export interface CaptureStep {
  phase: CapturePhase;
  ms: number;
}

export interface CapturePlan {
  steps: CaptureStep[];
  totalMs: number;
}

/**
 * 一场捕捉演出的计划。
 * - 断错行（zone-miss）：只有一段 miss。
 * - 抓到：出手 → 分开 → 合上 → 晃三下 → 这个块的庆祝 → 公章。
 * - 挣脱 / 接不住：出手 → 分开 → 合上 → 晃三下 → 坏掉。
 * - 减少动态：淡入 → 结果，没有飞、晃、震、闪。
 */
export function captureShowPlan(
  block: CatchBlockId,
  result: CatchResult,
  reducedMotion: boolean,
): CapturePlan {
  const steps: CaptureStep[] = [];
  if (reducedMotion) {
    steps.push({ phase: 'fade-in', ms: REDUCED_TIMING.fadeIn });
    steps.push({ phase: 'result', ms: REDUCED_TIMING.result });
  } else if (result === 'zone-miss') {
    steps.push({ phase: 'miss', ms: blockTimings[block].miss });
  } else {
    const t = blockTimings[block];
    steps.push({ phase: 'throw', ms: t.throw });
    steps.push({ phase: 'open', ms: t.open });
    steps.push({ phase: 'close', ms: t.close });
    for (let i = 0; i < WOBBLE_COUNT; i++) {
      steps.push({ phase: 'wobble', ms: t.wobble });
    }
    if (result === 'caught') {
      steps.push({ phase: 'celebrate', ms: t.celebrate });
      steps.push({ phase: 'seal', ms: SEAL_MS });
    } else {
      steps.push({ phase: 'break', ms: t.break });
    }
  }
  return { steps, totalMs: steps.reduce((sum, step) => sum + step.ms, 0) };
}
