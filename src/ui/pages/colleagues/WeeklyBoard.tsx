import { formatMonthDay } from '../../../core/time';
import type { LeaderboardEntry, LeaderboardResponse } from '../../../shared/api';
import { cx } from '../../cx';
import styles from './WeeklyBoard.module.css';

export interface WeeklyBoardProps {
  board: LeaderboardResponse;
  /** 自己的编号；自己那一行加粗。 */
  selfId: number | null;
}

/**
 * 同事页顶部的「本周排行」（C5，2.4）：捕获、PvP 胜场两张小表，电脑端并排，手机端上下排。
 * 标题旁的小字是本周的开始日期（服务器时区的周一，按浏览器本地时间写）。
 */
export function WeeklyBoard({ board, selfId }: WeeklyBoardProps) {
  return (
    <section className={styles.board} aria-labelledby="weekly-board-title">
      <div className={styles.head}>
        <h3 id="weekly-board-title" className={styles.title}>
          本周排行
        </h3>
        {/* TODO(规则待定): 日期按浏览器本地时区写；服务器时区默认 UTC+8，和团队所在时区一致时没有问题。 */}
        <span className={cx('num', styles.since)}>{formatMonthDay(board.weekStart)} 起</span>
      </div>
      <div className={styles.tables}>
        <RankTable title="捕获" rows={board.catches} selfId={selfId} />
        <RankTable title="PvP 胜场" rows={board.pvpWins} selfId={selfId} />
      </div>
    </section>
  );
}

interface RankTableProps {
  title: string;
  rows: LeaderboardEntry[];
  selfId: number | null;
}

function RankTable({ title, rows, selfId }: RankTableProps) {
  return (
    <table className={styles.table}>
      <caption className={styles.caption}>{title}</caption>
      <thead>
        <tr>
          <th className={styles.rank}>名次</th>
          <th>用户名</th>
          <th className={styles.count}>数量</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={3} className={styles.empty}>
              本周还没有记录
            </td>
          </tr>
        )}
        {rows.map((row) => (
          <tr key={row.userId} className={cx(row.userId === selfId && styles.self)}>
            <td className={cx('num', styles.rank)}>{row.rank}</td>
            <td className={styles.name}>{row.name}</td>
            <td className={cx('num', styles.count)}>{row.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
