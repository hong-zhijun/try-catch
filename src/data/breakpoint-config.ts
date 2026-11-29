import type { FamilyId } from './types';

/** 打断点（U3）的表现参数。判定区宽度和速度仍然来自 captureParams，这里只管长相。 */
export const breakpointConfig = {
  /** 一圈代码有多少行：判定区宽度 × 这个数 = 报错段占几行。 */
  trackLines: 24,
  /** 可见行数：电脑端、手机端。 */
  visibleLines: { desktop: 7, mobile: 6 },
  /**
   * 断点行是可见区的第几行（从 0 数）。放在靠上的位置，下面多露几行，报错段过来之前能早点看到
   * （U3 补充：只露两行半时满血 DEBUG 也只能提前约 0.17 秒看到，基本在拼反应）。
   */
  cursorRow: { desktop: 1, mobile: 1 },
  /** 行号从几开始（纯装饰）。 */
  firstLineNo: 41,
} as const;

/** 普通代码行，按顺序循环铺满一圈（纯装饰）。 */
export const fillerLines: readonly string[] = [
  'const user = await getUser(id);',
  'if (!user) return null;',
  'for (let i = 0; i <= list.length; i++) {',
  '  render(list[i]);',
  '}',
  'const total = items.reduce(sum, 0);',
  'cache.set(key, value);',
  '// TODO: 以后再优化',
  'await sleep(1000); // 别删',
  'config.retry = config.retry ?? 3;',
  'logger.info("到这里了");',
  'return { ok: true, data };',
];

/**
 * 报错段：第一行是 throw，后面是调用栈（按顺序循环，报错段有几行就取几行）。
 * 按族群写通用的（负责人 2026-11-29 定的）；以后要每只精灵单独写再加字段。
 */
export const errorLines: Record<FamilyId, { throwLine: string; stack: readonly string[] }> = {
  bug: {
    throwLine: 'throw new Bug("works on my machine");',
    stack: ['  at fixLater (todo.js:404)', '  at deploy (friday.js:17)'],
  },
  stack: {
    throwLine: 'throw new DependencyError("node_modules 又炸了");',
    stack: ['  at install (package.json:1)', '  at resolve (lockfile.js:9001)'],
  },
  office: {
    throwLine: 'throw new MeetingError("这个会可以发邮件");',
    stack: ['  at syncUp (calendar.js:15)', '  at alignAgain (meeting.js:30)'],
  },
  life: {
    throwLine: 'throw new BurnoutError("咖啡余额不足");',
    stack: ['  at overtime (night.js:23)', '  at refill (pantry.js:3)'],
  },
  mystic: {
    throwLine: 'throw new HeisenError("加了日志就好了");',
    stack: ['  at Math.random (luck.js:7)', '  at retry (prayer.js:42)'],
  },
};
