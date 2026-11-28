import { BROADCAST_LIST, type BroadcastItem, type FirstCatchEntry } from '../shared/api';
import type { FirstCatchInfo } from '../state/session-store';
import { broadcastText } from '../ui/broadcast-text';
import type { SyncNotice } from './sync';

/**
 * 稀有广播和首抓的小工具（C5，S30、S31），给同步引擎（sync.ts）轮询时用：
 * 合并广播、拼 Toast 的内容、整理首抓表。拉取和弹出的时机在 sync.ts 里判断（登录后第一批不弹、自己的不弹、页面可见时才弹）。
 */

/** 把新拿到的广播合并进手里的：按编号去重，新的在前，最多 BROADCAST_LIST 条。 */
export function mergeBroadcasts(
  current: readonly BroadcastItem[],
  incoming: readonly BroadcastItem[],
): BroadcastItem[] {
  const byId = new Map<number, BroadcastItem>();
  for (const item of [...current, ...incoming]) {
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, BROADCAST_LIST);
}

/** 一条广播的 Toast（S30）：info 类型，文案见 broadcastText。caughtIds 是看的人图鉴里抓到过的编号。 */
export function broadcastNoticeOf(item: BroadcastItem, caughtIds: readonly string[]): SyncNotice {
  return { type: 'info', title: broadcastText(item, caughtIds) };
}

/** 首抓表（S31）：精灵编号 → 首抓的人和时间，履历表按编号查。 */
export function firstCatchRecord(
  entries: readonly FirstCatchEntry[],
): Record<string, FirstCatchInfo> {
  const record: Record<string, FirstCatchInfo> = {};
  for (const entry of entries) {
    record[entry.creatureId] = { userName: entry.userName, at: entry.at };
  }
  return record;
}
