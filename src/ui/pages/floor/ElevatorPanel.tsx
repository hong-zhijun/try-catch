import { Fragment, useState } from 'react';
import { isAreaUnlocked } from '../../../core/areas';
import { areas, type AreaDef, type AreaId } from '../../../data/areas';
import { LockIcon } from '../../components/LockIcon';
import { cx } from '../../cx';
import { useNarrowScreen } from '../../hooks/useNarrowScreen';
import { elevatorGroups, switchArrow, type Arrow } from './elevator-order';
import styles from './ElevatorPanel.module.css';

export interface ElevatorPanelProps {
  /** 楼层页现在画的区域。 */
  current: AreaId;
  /** 图鉴已捕获的种数：决定哪些区域开放，未开放的按钮写进度。 */
  caughtCount: number;
  /** 每个区域的遭遇数（未开放的为 0，见 pages/home/summary.ts）。 */
  encounters: Record<AreaId, number>;
  /** 点了一个区域。已开放的由调用方切换，未开放的由调用方弹提示。 */
  onChoose: (area: AreaDef) => void;
}

/**
 * 楼层页左边的电梯按钮面板（U1 4.2）：显示屏、两组按钮（实体楼层、虚拟空间）、四角螺丝。
 * 电脑端竖排，手机端在页头下面横排（排序见 elevator-order.ts）。点击行为和原来的区域标签一样。
 */
export function ElevatorPanel({ current, caughtCount, encounters, onChoose }: ElevatorPanelProps) {
  const narrow = useNarrowScreen();
  const currentArea = areas.find((area) => area.id === current) ?? areas[0];
  const groups = elevatorGroups(areas, narrow);

  return (
    <nav className={styles.panel} aria-label="电梯">
      <span className={cx(styles.screw, styles.tl)} aria-hidden="true" />
      <span className={cx(styles.screw, styles.tr)} aria-hidden="true" />
      <span className={cx(styles.screw, styles.bl)} aria-hidden="true" />
      <span className={cx(styles.screw, styles.br)} aria-hidden="true" />

      <div className={styles.display}>
        <Lcd area={currentArea} />
        <p className={styles.current}>{currentArea.label}</p>
      </div>

      <div className={styles.groups}>
        {groups.map((group, index) => (
          <Fragment key={group.group}>
            {index > 0 && <div className={styles.divider} aria-hidden="true" />}
            <div className={styles.group} role="group" aria-label={group.title}>
              <p className={styles.groupTitle} aria-hidden="true">
                {group.title}
              </p>
              <ul className={styles.list}>
                {group.areas.map((area) => (
                  <li key={area.id}>
                    <ElevatorButton
                      area={area}
                      on={area.id === currentArea.id}
                      caughtCount={caughtCount}
                      count={encounters[area.id]}
                      onChoose={onChoose}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </Fragment>
        ))}
      </div>
    </nav>
  );
}

interface ElevatorButtonProps {
  area: AreaDef;
  /** 是不是当前区域。 */
  on: boolean;
  caughtCount: number;
  /** 这个区域的遭遇数；未开放时不显示红点。 */
  count: number;
  onChoose: (area: AreaDef) => void;
}

/** 一行：圆形按钮 + 区域名（手机端只留按钮）。整行都可以点。 */
function ElevatorButton({ area, on, caughtCount, count, onChoose }: ElevatorButtonProps) {
  const unlocked = isAreaUnlocked(area, caughtCount);
  const shown = unlocked ? count : 0;
  return (
    <button
      type="button"
      className={cx(styles.row, !unlocked && styles.rowLocked)}
      aria-pressed={on}
      aria-label={labelOf(area, caughtCount, shown)}
      onClick={() => onChoose(area)}
    >
      <span className={cx(styles.btn, on && styles.on, !unlocked && styles.locked)} aria-hidden="true">
        {area.code}
        {!unlocked && <LockIcon className={styles.lock} />}
        {shown > 0 && <span className={styles.dot}>{shown}</span>}
      </span>
      <span className={styles.text}>
        <span className={styles.name}>{area.label}</span>
        {!unlocked && (
          <span className={styles.progress}>{`已收集 ${caughtCount} / ${area.unlockAt} 种`}</span>
        )}
      </span>
    </button>
  );
}

/** 按钮的无障碍名称：名字、遭遇数或未开放的进度。 */
function labelOf(area: AreaDef, caughtCount: number, count: number): string {
  if (!isAreaUnlocked(area, caughtCount)) {
    return `${area.name}，未开放，已收集 ${caughtCount} / ${area.unlockAt} 种`;
  }
  // TODO(规则待定): 文档只给了「有动静」和「未开放」两种无障碍名称的例子；开放但没有遭遇的说法「这会儿没动静」是照工作台的格子补的。
  return count > 0 ? `${area.name}，${count} 处有动静` : `${area.name}，这会儿没动静`;
}

/** 显示屏上的状态：当前区域的编号，以及切换时的箭头。 */
interface LcdView {
  /** 显示的区域。 */
  area: AreaDef;
  /** 正在向上滑出的旧编号；滚动结束后为 null。 */
  from: string | null;
  /** 最近一次切换的方向；第一次进页面为 null。 */
  arrow: Arrow | null;
}

/**
 * 显示屏（U1 4.2）：等宽粗体的编号。切换区域时旧的编号向上滑出、新的从下面滑入（300ms，
 * CSS 里 prefers-reduced-motion 时直接换）；箭头在两次切换之间保留。
 */
function Lcd({ area }: { area: AreaDef }) {
  const [view, setView] = useState<LcdView>({ area, from: null, arrow: null });
  // 换了区域：记下旧的编号和箭头方向。在渲染里更新状态，React 会马上用新状态重新渲染一次
  if (view.area.id !== area.id) {
    setView({ area, from: view.area.code, arrow: switchArrow(view.area, area) });
  }
  // 滚动动画结束后，去掉旧的编号
  const settle = () => setView((prev) => (prev.from === null ? prev : { ...prev, from: null }));

  return (
    <div className={styles.lcd} aria-hidden="true">
      <span className={styles.digits}>
        {view.from !== null && (
          <span key={`out-${area.id}`} className={styles.out}>
            {view.from}
          </span>
        )}
        <span
          key={area.id}
          className={cx(styles.in, view.from !== null && styles.rolling)}
          onAnimationEnd={settle}
        >
          {area.code}
        </span>
      </span>
      {view.arrow !== null && (
        <span className={styles.arrow}>{view.arrow === 'up' ? '▲' : '▼'}</span>
      )}
    </div>
  );
}
