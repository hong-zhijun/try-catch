import { useEffect } from 'react';
import { areaOf, isAreaUnlocked } from '../../core/areas';
import { currentSlot, formatCountdown, localParts } from '../../core/time';
import { areas, type AreaDef } from '../../data/areas';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useUiStore } from '../../state/ui-store';
import { PageHead } from '../components/PageHead';
import { useToast } from '../components/toast/useToast';
import { navigate } from '../router';
import { AreaPlan } from './floor/AreaPlan';
import { CoopBanner } from './floor/CoopBanner';
import { ElevatorPanel } from './floor/ElevatorPanel';
import { FloorPlan } from './floor/FloorPlan';
import { lockedAreaToast } from './floor/area-notice';
import { RoomList } from './floor/RoomList';
import styles from './FloorPage.module.css';
import { buildRoomStatuses } from './room-status';
import { encounterCountByArea } from './home/summary';

/**
 * 楼层页（U1 4.3）：页头，左边电梯按钮面板，右边协作横条、平面图（手机端在页头下面的横条之后）和地点登记表。
 * 广播和动态日志已经挪到工作台。3F 研发部用手绘平面图，其他区域用通用平面图。
 */
export function FloorPage() {
  const world = useGame((s) => s.save.world);
  const now = useGame((s) => s.now);
  const caughtCount = useGame((s) => s.save.dex.caught.length);
  const markEncountersViewed = useGame((s) => s.markEncountersViewed);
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
  const encounters = encounterCountByArea(world, caughtCount);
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

  /** 电梯上点了一个区域：开放的切换，未开放的提示、不切换（和原来的区域标签一样）。 */
  const choose = (target: AreaDef) => {
    if (!isAreaUnlocked(target, caughtCount)) {
      toast(lockedAreaToast(target, caughtCount));
      return;
    }
    setCurrentArea(target.id);
  };

  return (
    <>
      <PageHead title="楼层" />
      <div className={styles.layout}>
        <div className={styles.side}>
          <ElevatorPanel
            current={area.id}
            caughtCount={caughtCount}
            encounters={encounters}
            onChoose={choose}
          />
        </div>
        <div className={styles.main}>
          <div className={styles.coop}>
            <CoopBanner />
          </div>
          <div className={styles.plan}>
            {area.id === 'floor-3' ? (
              <FloorPlan rooms={rooms} date={date} slot={slot} onRoomClick={openRoom} />
            ) : (
              <AreaPlan area={area} rooms={rooms} date={date} slot={slot} onRoomClick={openRoom} />
            )}
          </div>
          <div className={styles.rooms}>
            <RoomList locationIds={area.locations} rooms={rooms} onRoomClick={openRoom} />
          </div>
        </div>
      </div>
    </>
  );
}
