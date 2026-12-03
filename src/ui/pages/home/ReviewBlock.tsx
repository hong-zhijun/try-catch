import { reviewConfig } from '../../../data/review-config';
import { useSession } from '../../../state/session-store';
import { DeskBlock } from './DeskBlock';
import styles from './ReviewBlock.module.css';

/**
 * 工作台上的评审台区块（v0.6）：待审红数字徽标、今日待审或已审过单数。
 */
export function ReviewBlock({ className }: { className?: string }) {
  const review = useSession((s) => s.review);
  return (
    <DeskBlock
      className={className}
      title="评审台"
      badge={review?.pending}
      href="#/review"
      hint="打开 →"
    >
      {review === null && <p className={styles.line}>—</p>}
      {review !== null && review.pending > 0 && (
        <p className={styles.line}>
          待审 {review.pending} 单
          {review.passedToday > 0 && (
            <span className={styles.meta}>已审过 {review.passedToday} 单</span>
          )}
        </p>
      )}
      {review !== null && review.pending === 0 && (
        <p className={styles.line}>
          今日已审完
          <span className={styles.meta}>
            审过 {review.passedToday} / {reviewConfig.dailyCount} 单
          </span>
        </p>
      )}
    </DeskBlock>
  );
}
