import { useEffect } from 'react';
import { currentSlot, formatCountdown, localParts } from '../../core/time';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { useToast } from '../components/toast/useToast';
import { navigate } from '../router';
import { ActivityLog } from './floor/ActivityLog';
import { BroadcastBoard } from './floor/BroadcastBoard';
import { CoopBanner } from './floor/CoopBanner';
import { FloorPlan } from './floor/FloorPlan';
import { RoomList } from './floor/RoomList';
import { buildRoomStatuses } from './room-status';

/** 楼层页：最上面是协作求助的横条（有的话），然后是平面图（电脑）或地点登记表（手机），下方是全楼广播（有的话）和动态日志。 */
export function FloorPage() {
  const world = useGame((s) => s.save.world);
  const now = useGame((s) => s.now);
  const log = useGame((s) => s.save.log);
  const markEncountersViewed = useGame((s) => s.markEncountersViewed);
  const broadcasts = useSession((s) => s.broadcasts);
  const toast = useToast();

  // 楼层页可见时，页面上能看到的遭遇都算已看，标签页标题不再提醒。
  // 切到后台时不记，免得错过「(n) 新遭遇」。
  useEffect(() => {
    if (!document.hidden) {
      markEncountersViewed();
    }
  });

  const rooms = buildRoomStatuses(world, now);
  const { date } = localParts(now);
  const slot = currentSlot(now).label;

  const openRoom = (location: LocationId) => {
    const status = rooms[location];
    if (status.kind === 'encounter') {
      navigate(`/encounter/${location}`);
      return;
    }
    toast({
      type: 'info',
      title: '这会儿没有动静',
      text: `${locations[location].name} · 下次刷新 ${formatCountdown(status.refreshInMs)}`,
    });
  };

  return (
    <>
      <CoopBanner />
      <FloorPlan rooms={rooms} date={date} slot={slot} onRoomClick={openRoom} />
      <RoomList rooms={rooms} onRoomClick={openRoom} />
      <BroadcastBoard items={broadcasts} />
      <ActivityLog entries={log} />
    </>
  );
}
