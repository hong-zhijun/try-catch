import { isAreaUnlocked } from '../../../core/areas';
import type { LogEntry } from '../../../core/save';
import { areas, type AreaDef, type AreaId } from '../../../data/areas';
import type { BroadcastItem } from '../../../shared/api';
import { useUiStore } from '../../../state/ui-store';
import { LockIcon } from '../../components/LockIcon';
import { useToast } from '../../components/toast/useToast';
import { cx } from '../../cx';
import { navigate } from '../../router';
import { ActivityLog } from '../floor/ActivityLog';
import { lockedAreaToast } from '../floor/area-notice';
import { BroadcastBoard } from '../floor/BroadcastBoard';
import { DeskBlock } from './DeskBlock';
import styles from './FloorBlock.module.css';
import { totalEncounters } from './summary';

export interface FloorBlockProps {
  caughtCount: number;
  /** 每个区域的遭遇数（未开放为 0）。 */
  encounters: Record<AreaId, number>;
  broadcasts: BroadcastItem[];
  log: LogEntry[];
  className?: string;
}

/**
 * 工作台的「楼层巡查」（U1 3.3）：每个区域一格，已开放的写遭遇数，未开放的挂锁写进度。
 * 点开放的格子进楼层页并停在那个区域；点未开放的弹提示、不跳转。下面是全楼广播和动态日志。
 * 这一块不是链接（里面有按钮），「进楼层 →」是头部右边的链接。
 */
export function FloorBlock({ caughtCount, encounters, broadcasts, log, className }: FloorBlockProps) {
  const toast = useToast();
  const setCurrentArea = useUiStore((s) => s.setCurrentArea);
  const total = totalEncounters(encounters);

  const choose = (area: AreaDef) => {
    if (!isAreaUnlocked(area, caughtCount)) {
      toast(lockedAreaToast(area, caughtCount));
      return;
    }
    setCurrentArea(area.id);
    navigate('/floor');
  };

  return (
    <DeskBlock
      className={className}
      title="楼层巡查"
      badge={total}
      aside={
        <>
          {total === 0 && <span>暂时没动静</span>}
          <a className={styles.enter} href="#/floor">
            进楼层 →
          </a>
        </>
      }
    >
      <div className={styles.cells}>
        {areas.map((area) => {
          const unlocked = isAreaUnlocked(area, caughtCount);
          const count = encounters[area.id];
          return (
            <button
              key={area.id}
              type="button"
              className={cx(styles.cell, !unlocked && styles.locked)}
              onClick={() => choose(area)}
            >
              <span className={styles.name}>{area.name}</span>
              {unlocked ? (
                <span className={count > 0 ? styles.hot : styles.quiet}>
                  {count > 0 ? (
                    <>
                      {`${count} 处`}
                      <mark>有动静</mark>
                    </>
                  ) : (
                    '这会儿没动静'
                  )}
                </span>
              ) : (
                <span className={styles.progress}>
                  <LockIcon />
                  <span className={styles.wide}>已收集 </span>
                  {`${caughtCount} / ${area.unlockAt} 种`}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <BroadcastBoard items={broadcasts} />
      <ActivityLog entries={log} />
    </DeskBlock>
  );
}
