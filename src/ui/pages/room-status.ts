import type { LocationState, WorldState } from '../../core/world';
import { spawnConfig } from '../../data/spawn-config';
import type { LocationId } from '../../data/types';

/** 楼层上房间的显示顺序，与样张的地点登记表一致。 */
export const ROOM_ORDER: readonly LocationId[] = [
  'meeting-room',
  'workspace',
  'pantry',
  'server-room',
  'rooftop',
];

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

/** 全部房间的显示状态。 */
export function buildRoomStatuses(world: WorldState, now: number): Record<LocationId, RoomStatus> {
  const rooms = {} as Record<LocationId, RoomStatus>;
  for (const location of ROOM_ORDER) {
    rooms[location] = roomStatus(world.locations[location], now);
  }
  return rooms;
}
