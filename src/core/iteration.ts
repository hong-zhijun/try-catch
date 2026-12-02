/**
 * 迭代周期（v0.4）：全楼每周一个目标，周一 10:00 开、周五 18:00 结算发版。
 * 纯函数：时间由调用方给，时区偏移由参数传入；奖励只通过交付单改存档。规则见 docs/v0.4-iteration-prd.md。
 */
import { iterationConfig } from '../data/iteration-config';
import type { BlockBundle } from '../data/supply-config';
import {
  addBundle,
  APPLIED_DELIVERY_LIMIT,
  LOG_LIMIT,
  type LogEntry,
  type SaveV10,
} from './save';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/** 一个周期的时间范围。 */
export interface IterationWindow {
  /** 周期起点：本周一 10:00。 */
  startsAt: number;
  /** 结算时刻：本周五 18:00。 */
  endsAt: number;
  /** 下个周期的起点：下周一 10:00。 */
  nextStartsAt: number;
}

/** 服务器时区下，now 所在这一周的周一 00:00。 */
function mondayOf(now: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * MINUTE_MS;
  const day = Math.floor((now + offset) / DAY_MS);
  const weekday = (((day + 4) % 7) + 7) % 7; // 0 周日 … 6 周六
  const sinceMonday = (weekday + 6) % 7; // 周一 0，周日 6
  return (day - sinceMonday) * DAY_MS - offset;
}

/**
 * now 所属的周期：周一 10:00 开始，周五 18:00 结束。
 * 周一 10:00 之前算上一周（那周的周五已经结算，显示已发版）；周六周日也算这一周。
 */
export function iterationWindow(now: number, utcOffsetMinutes: number): IterationWindow {
  const monday = mondayOf(now, utcOffsetMinutes);
  const weekOffsetDays = iterationConfig.endWeekday - iterationConfig.startWeekday;
  let startsAt = monday + iterationConfig.startHour * HOUR_MS;
  if (now < startsAt) {
    startsAt -= WEEK_MS;
  }
  const startsMonday = startsAt - iterationConfig.startHour * HOUR_MS;
  const endsAt = startsMonday + weekOffsetDays * DAY_MS + iterationConfig.endHour * HOUR_MS;
  return { startsAt, endsAt, nextStartsAt: startsAt + WEEK_MS };
}

/** 周期标签 v{ISO 年}.W{ISO 周}，例如 2026-11-30 那一周是 v2026.W49。 */
export function iterationLabel(startsAt: number, utcOffsetMinutes: number): string {
  const local = new Date(startsAt + utcOffsetMinutes * MINUTE_MS);
  const date = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const weekday = (new Date(date).getUTCDay() + 6) % 7; // 周一 0
  const thursday = date - weekday * DAY_MS + 3 * DAY_MS;
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return `v${year}.W${String(week).padStart(2, '0')}`;
}

/** 结算发下去的一张交付单：参与者和前三名都有，靠名次区分额外奖励。 */
export interface IterationDelivery {
  id: string;
  kind: 'iteration';
  at: number;
  iterationId: number;
  /** 周期标签，例如 v2026.W49。 */
  label: string;
  /** 全楼有没有达成目标。 */
  achieved: boolean;
  /** 我的名次（参与过就有，从 1 开始）。 */
  rank: number;
  /** 我这周一共贡献了几次提交。 */
  commits: number;
  blocks: BlockBundle;
  points: number;
}

/**
 * 应用一张迭代奖励单：加捕获块和复用点，写一条日志 `released: v2026.W49 发版奖励（第 3 名）`。
 * 同一张单（id 已在 appliedDeliveries 里）直接原样返回。
 */
export function applyIterationDelivery(
  save: SaveV10,
  delivery: IterationDelivery,
  now: number,
): SaveV10 {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return save;
  }
  const entry: LogEntry = {
    at: now,
    text: delivery.achieved
      ? `released: ${delivery.label} 发版奖励（第 ${delivery.rank} 名）`
      : `released: ${delivery.label} 参与奖`,
    tone: 'ok',
  };
  return {
    ...save,
    supplies: {
      ...save.supplies,
      blocks: addBundle(save.supplies.blocks, delivery.blocks),
      points: save.supplies.points + delivery.points,
    },
    log: [entry, ...save.log].slice(0, LOG_LIMIT),
    appliedDeliveries: [...save.appliedDeliveries, delivery.id].slice(-APPLIED_DELIVERY_LIMIT),
  };
}
