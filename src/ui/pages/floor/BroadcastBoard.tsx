import { formatClock } from '../../../core/time';
import type { BroadcastItem } from '../../../shared/api';
import { useGame } from '../../../state/game-store';
import { cx } from '../../cx';
import { broadcastText } from '../../broadcast-text';
import styles from './BroadcastBoard.module.css';

/**
 * 工作台的楼层巡查里的「全楼广播」栏（C5，2.3）：动态日志上方一张贴在公告栏上的便条，最近的几条，新的在前。
 * 每行 HH:mm + 文案，最新一条前面一个印章红小点。没有广播时整栏不显示。
 */
export function BroadcastBoard({ items }: { items: BroadcastItem[] }) {
  // 空指针的名字按看的人自己的图鉴决定（broadcastText）
  const caughtIds = useGame((s) => s.save.dex.caught);
  if (items.length === 0) {
    return null;
  }
  return (
    <section className={styles.board} aria-label="全楼广播">
      <h3 className={styles.cap}>全楼广播</h3>
      <ol className={styles.list}>
        {items.map((item, index) => (
          <li key={item.id} className={styles.row}>
            <span className={cx(styles.dot, index === 0 && styles.latest)} aria-hidden="true" />
            <time className={styles.time}>{formatClock(item.at)}</time>
            <span className={styles.text}>{broadcastText(item, caughtIds)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
