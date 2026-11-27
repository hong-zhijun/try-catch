import type { RarityId } from './types';

/**
 * 捕捉参数（01 文档 3.2 的初始值）。
 * zoneWidth：判定区宽度占尺子长度的比例；oneWayMs：指针从一头走到另一头的毫秒数。
 * 界面和 Phaser 场景只能通过 src/core/specials.ts 的 captureParams 读取，不要直接引用这里。
 */
export const captureConfig: Record<RarityId, { zoneWidth: number; oneWayMs: number }> = {
  debug: { zoneWidth: 0.3, oneWayMs: 1600 },
  info: { zoneWidth: 0.24, oneWayMs: 1400 },
  warn: { zoneWidth: 0.18, oneWayMs: 1200 },
  error: { zoneWidth: 0.12, oneWayMs: 1000 },
  fatal: { zoneWidth: 0.08, oneWayMs: 800 },
};
