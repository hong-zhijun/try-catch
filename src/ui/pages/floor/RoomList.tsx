import { formatCountdown } from '../../../core/time';
import { locations } from '../../../data/locations';
import type { LocationId } from '../../../data/types';
import { cx } from '../../cx';
import type { RoomStatus } from '../room-status';
import styles from './RoomList.module.css';

export interface RoomListProps {
  /** 当前区域的地点，顺序即登记表的顺序。 */
  locationIds: readonly LocationId[];
  rooms: Record<LocationId, RoomStatus>;
  onRoomClick: (location: LocationId) => void;
}

/** 手机端的地点登记表：每行一个地点，左边名称、右边状态，整行可点。电脑端隐藏。 */
export function RoomList({ locationIds, rooms, onRoomClick }: RoomListProps) {
  return (
    <nav className={styles.rooms} aria-label="地点">
      {locationIds.map((location) => {
        const status = rooms[location];
        return (
          <button
            key={location}
            type="button"
            className={cx(
              styles.row,
              status.kind === 'encounter' && styles.hot,
              status.kind === 'empty' && styles.idle,
            )}
            onClick={() => onRoomClick(location)}
          >
            <span className={styles.rn}>{locations[location].name}</span>
            <span className={styles.rs}>
              <RoomState status={status} />
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function RoomState({ status }: { status: RoomStatus }) {
  switch (status.kind) {
    case 'encounter':
      return (
        <>
          <mark>有动静</mark> 还剩 <span className="num">{status.minutesLeft}</span> 分
        </>
      );
    case 'empty':
      return (
        <>
          这会儿没人 <span className="num">{formatCountdown(status.refreshInMs)}</span>
        </>
      );
    case 'waiting':
      return (
        <>
          下次刷新 <span className="num">{formatCountdown(status.refreshInMs)}</span>
        </>
      );
  }
}
