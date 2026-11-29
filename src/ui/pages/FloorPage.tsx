import { useEffect } from 'react';
import { areaOf, isAreaUnlocked } from '../../core/areas';
import { currentSlot, formatCountdown, localParts } from '../../core/time';
import { areas } from '../../data/areas';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { useUiStore } from '../../state/ui-store';
import { useToast } from '../components/toast/useToast';
import { navigate } from '../router';
import { ActivityLog } from './floor/ActivityLog';
import { AreaPlan } from './floor/AreaPlan';
import { AreaTabs } from './floor/AreaTabs';
import { BroadcastBoard } from './floor/BroadcastBoard';
import { CoopBanner } from './floor/CoopBanner';
import { FloorPlan } from './floor/FloorPlan';
import { RoomList } from './floor/RoomList';
import { buildRoomStatuses } from './room-status';

/**
 * 楼层页：最上面是协作求助的横条（有的话），然后是区域标签，下面是平面图（电脑）或地点登记表（手机），
 * 再下面是全楼广播（有的话）和动态日志。3F 研发部用手绘平面图，其他区域用通用平面图。
 */
export function FloorPage() {
  const world = useGame((s) => s.save.world);
  const now = useGame((s) => s.now);
  const log = useGame((s) => s.save.log);
  const caughtCount = useGame((s) => s.save.dex.caught.length);
  const markEncountersViewed = useGame((s) => s.markEncountersViewed);
  const broadcasts = useSession((s) => s.broadcasts);
  const currentArea = useUiStore((s) => s.currentArea);
  const setCurrentArea = useUiStore((s) => s.setCurrentArea);
  const toast = useToast();

  // 楼层页可见时，页面上能看到的遭遇都算已看，标签页标题不再提醒。
  // 切到后台时不记，免得错过「(n) 新遭遇」。
  useEffect(() => {
    if (!document.hidden) {
      markEncountersViewed();
    }
  });

  // 显示的区域：记着的区域如果还没开放（例如调试面板重置了图鉴），回到 3F。
  const picked = areas.find((item) => item.id === currentArea) ?? areas[0];
  const area = isAreaUnlocked(picked, caughtCount) ? picked : areas[0];
  const rooms = buildRoomStatuses(world, now, area.locations);
  const { date } = localParts(now);
  const slot = currentSlot(now).label;

  const openRoom = (location: LocationId) => {
    const status = rooms[location];
    if (status.kind === 'encounter') {
      // 从遭遇回来仍停在这个地点所在的区域（07 E5）
      setCurrentArea(areaOf(location).id);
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
      <AreaTabs world={world} caughtCount={caughtCount} current={area.id} />
      {area.id === 'floor-3' ? (
        <FloorPlan rooms={rooms} date={date} slot={slot} onRoomClick={openRoom} />
      ) : (
        <AreaPlan area={area} rooms={rooms} date={date} slot={slot} onRoomClick={openRoom} />
      )}
      <RoomList locationIds={area.locations} rooms={rooms} onRoomClick={openRoom} />
      <BroadcastBoard items={broadcasts} />
      <ActivityLog entries={log} />
    </>
  );
}
