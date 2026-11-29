import { formatCountdown } from '../../../core/time';
import { cx } from '../../cx';
import type { RoomStatus } from '../room-status';
import styles from './FloorPlan.module.css';
import type { PenShape, PlanBox, PlanPoint } from './plan-geometry';

/* 3F 平面图和区域平面图共用的小部件，样式都在 FloorPlan.module.css 里。 */

/** 房间热区：透明矩形。键盘也能用：Tab 聚焦后按 Enter 或空格。 */
export function PlanHit({
  box,
  label,
  onOpen,
}: {
  box: PlanBox;
  label: string;
  onOpen: () => void;
}) {
  return (
    <rect
      className={styles.hit}
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    />
  );
}

/**
 * 有遭遇时的「有动静」荧光笔底。宽度跟着字号走：「有动静」三个字加一点余量。
 * fontPx 是状态文字的字号（3F 主图 20px，天台图纸 16px）。没有遭遇时不画。
 */
export function PlanMarker({
  at,
  fontPx,
  status,
}: {
  at: PlanPoint;
  fontPx: number;
  status: RoomStatus;
}) {
  if (status.kind !== 'encounter') {
    return null;
  }
  return (
    <rect
      className={styles.marker}
      x={at.x - 3}
      y={at.y - 13}
      width={fontPx * 3 + 4}
      height={13}
      rx={3}
    />
  );
}

/**
 * 房间状态文字：有遭遇、等待刷新、这会儿没人三种写法。
 * sheet 为 true 是天台图纸上的写法：更短，字号 16px，保证完整落在纸面内。
 */
export function PlanStatus({
  at,
  status,
  sheet = false,
}: {
  at: PlanPoint;
  status: RoomStatus;
  sheet?: boolean;
}) {
  switch (status.kind) {
    case 'encounter':
      return sheet ? (
        <text x={at.x} y={at.y} className={cx(styles.hot, styles.sheetText)}>
          有动静 · 还剩 <tspan className={styles.n}>{status.minutesLeft}</tspan> 分
        </text>
      ) : (
        <text x={at.x} y={at.y} className={styles.hot}>
          有动静，还剩 <tspan className={styles.n}>{status.minutesLeft}</tspan> 分钟
        </text>
      );
    case 'empty':
      return (
        <text x={at.x} y={at.y} className={cx(styles.dim, sheet && styles.sheetText)}>
          这会儿没人 · <tspan className={styles.n}>{formatCountdown(status.refreshInMs)}</tspan>
        </text>
      );
    case 'waiting':
      return (
        <text x={at.x} y={at.y} className={sheet ? styles.sheetText : undefined}>
          下次刷新 <tspan className={styles.n}>{formatCountdown(status.refreshInMs)}</tspan>
        </text>
      );
  }
}

/**
 * 有遭遇时的红笔圈（+「!」）。遭遇编号（status.key）变了就重新挂载，画圈动画会再播一次。
 * 没有遭遇时不画。
 */
export function PlanPen({ pen, status }: { pen: PenShape; status: RoomStatus }) {
  if (status.kind !== 'encounter') {
    return null;
  }
  return (
    <g
      key={status.key}
      className={cx(styles.redpen, pen.size && styles[pen.size])}
      transform={pen.transform}
    >
      <path className={styles.draw} d={pen.loop} />
      <text x={pen.bang.x} y={pen.bang.y}>
        !
      </text>
    </g>
  );
}
