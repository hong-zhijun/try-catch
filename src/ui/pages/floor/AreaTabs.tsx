import { isAreaUnlocked } from '../../../core/areas';
import type { WorldState } from '../../../core/world';
import { areas, type AreaDef, type AreaId } from '../../../data/areas';
import { useUiStore } from '../../../state/ui-store';
import { useToast } from '../../components/toast/useToast';
import { cx } from '../../cx';
import styles from './AreaTabs.module.css';

export interface AreaTabsProps {
  world: WorldState;
  /** 图鉴已捕获的种数，决定哪些区域已经开放。 */
  caughtCount: number;
  /** 当前显示的区域。 */
  current: AreaId;
}

/**
 * 楼层页顶部的区域标签（07 E4）：每个区域一个档案袋页签。
 * 已开放的点了切换区域；未开放的挂锁、写「已收集 N / 门槛 种」，点了弹提示、不切换。
 * 已开放的区域有遭遇时右上角标红点，数字是遭遇数；未开放的不提示（调试面板能在未开放的地点强刷，这时不冒红点）。
 */
export function AreaTabs({ world, caughtCount, current }: AreaTabsProps) {
  const setCurrentArea = useUiStore((s) => s.setCurrentArea);
  const toast = useToast();

  const choose = (area: AreaDef) => {
    if (!isAreaUnlocked(area, caughtCount)) {
      toast({
        type: 'info',
        title: '还没开放',
        text: `再收集 ${area.unlockAt - caughtCount} 种精灵解锁 ${area.name}`,
      });
      return;
    }
    setCurrentArea(area.id);
  };

  return (
    <nav className={styles.tabs} aria-label="区域">
      {areas.map((area) => {
        const unlocked = isAreaUnlocked(area, caughtCount);
        const encounters = unlocked ? encounterCount(world, area) : 0;
        const on = area.id === current;
        return (
          <button
            key={area.id}
            type="button"
            className={cx(styles.tab, on && styles.on, !unlocked && styles.locked)}
            aria-pressed={on}
            onClick={() => choose(area)}
          >
            <span className={styles.head}>
              {!unlocked && <LockIcon />}
              {area.name}
            </span>
            {!unlocked && (
              <span className={styles.progress}>
                已收集 {caughtCount} / {area.unlockAt} 种
              </span>
            )}
            {encounters > 0 && <span className={styles.dot}>{encounters}</span>}
          </button>
        );
      })}
    </nav>
  );
}

/** 区域里现在有几个遭遇。 */
function encounterCount(world: WorldState, area: AreaDef): number {
  return area.locations.filter((location) => world.locations[location].encounter !== null).length;
}

/** 挂锁：矢量画，不用图片。 */
function LockIcon() {
  return (
    <svg className={styles.lock} viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}
