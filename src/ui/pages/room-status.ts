import { formatCountdown } from '../../core/time';
import type { LocationState, WorldState } from '../../core/world';
import { spawnConfig } from '../../data/spawn-config';
import type { LocationId } from '../../data/types';

/** 房间的显示状态：有遭遇、等待刷新、这会儿没人。 */
export type RoomStatus =
  | { kind: 'encounter'; key: string; minutesLeft: number }
  | { kind: 'waiting'; refreshInMs: number }
  | { kind: 'empty'; refreshInMs: number };

const MINUTE_MS = 60_000;

/** 从地点状态算出显示状态。还剩几分钟向上取整。 */
export function roomStatus(state: LocationState, now: number): RoomStatus {
  if (state.encounter !== null) {
    const leftMs = state.encounter.createdAt + spawnConfig.encounterLifetimeMs - now;
    return {
      kind: 'encounter',
      key: state.encounter.id,
      minutesLeft: Math.max(0, Math.ceil(leftMs / MINUTE_MS)),
    };
  }
  const refreshInMs = state.nextRefreshAt - now;
  return state.empty ? { kind: 'empty', refreshInMs } : { kind: 'waiting', refreshInMs };
}

/**
 * 传入的地点的显示状态（07 E4：手机登记表和平面图只要当前区域的地点）。
 * 返回的记录只有 ids 里的键，调用方只查自己传入的地点。
 */
export function buildRoomStatuses<L extends LocationId>(
  world: WorldState,
  now: number,
  ids: readonly L[],
): Record<L, RoomStatus> {
  const rooms = {} as Record<L, RoomStatus>;
  for (const location of ids) {
    rooms[location] = roomStatus(world.locations[location], now);
  }
  return rooms;
}

/** 房间状态的文字，供无障碍名称用（与画面上的文字含义一致）。 */
export function roomSummary(status: RoomStatus): string {
  switch (status.kind) {
    case 'encounter':
      return `有动静，还剩 ${status.minutesLeft} 分钟`;
    case 'empty':
      return `这会儿没人 · ${formatCountdown(status.refreshInMs)}`;
    case 'waiting':
      return `下次刷新 ${formatCountdown(status.refreshInMs)}`;
  }
}
