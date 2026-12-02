import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { ProgressBar } from '../../components/ProgressBar';
import { cx } from '../../cx';
import { remainingText } from '../iteration/iteration-view';
import styles from './IterationBanner.module.css';

const DAY_MS = 24 * 60 * 60_000;

/**
 * 工作台最上面的迭代横条（v0.4）：本周标签、全楼进度、剩余时间；已发版时写「已发版」。
 * 整条是链接，点进迭代页。没有周期数据（没登录、离线第一次进）时不显示。
 */
export function IterationBanner() {
  const iteration = useSession((s) => s.iteration);
  const now = useGame((s) => s.now);
  if (iteration === null) {
    return null;
  }
  const open = iteration.status === 'open';
  const left = Math.max(0, (open ? iteration.endsAt : iteration.startsAt + 7 * DAY_MS) - now);
  return (
    <a className={cx(styles.banner, !open && styles.ended)} href="#/iteration">
      <span className={styles.label}>{iteration.label}</span>
      <ProgressBar
        value={iteration.commits}
        max={iteration.target}
        label="本周迭代进度"
        className={styles.bar}
      />
      <span className={styles.count}>
        {iteration.commits}
        <small> / {iteration.target}</small>
      </span>
      <span className={cx(styles.meta, open && styles.live)}>
        {open ? `还剩 ${remainingText(left)}` : '已发版'}
      </span>
    </a>
  );
}
