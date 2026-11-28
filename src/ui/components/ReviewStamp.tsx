import { cx } from '../cx';
import styles from './ReviewStamp.module.css';

export interface ReviewStampProps {
  /** reviewed：已经被交换过（蓝笔章）；pending：等级够了还没交换过（荧光笔黄底章，悬停写原因）。 */
  state: 'reviewed' | 'pending';
  className?: string;
}

/**
 * Code Review 章（C4，4.5）：样式照阶段章 StageStamp（等宽粗体、方框、旋转）。
 * 颜色只用样式变量：已 Review 用蓝笔色，待 Review 用荧光笔黄底墨色字。
 */
export function ReviewStamp({ state, className }: ReviewStampProps) {
  const pending = state === 'pending';
  return (
    <span
      className={cx(styles.stamp, styles[state], className)}
      title={pending ? '需要交换给同事一次才能进化' : undefined}
    >
      {pending ? '待 Review' : '已 Review'}
    </span>
  );
}
