import { cx } from '../cx';
import styles from './ProgressBar.module.css';

export interface ProgressBarProps {
  value: number;
  max: number;
  /** 无障碍名称，例如「收集进度」。 */
  label: string;
  /** 额外的类名：页面里要换宽度时用。 */
  className?: string;
}

/** 荧光笔进度条（样张 3 的 .prog .bar）：白底墨线框，里面一条荧光笔底，宽度按已收集的比例。 */
export function ProgressBar({ value, max, label, className }: ProgressBarProps) {
  const percent = max === 0 ? 0 : (value / max) * 100;
  return (
    <span
      className={cx(styles.bar, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <i style={{ width: `${percent}%` }} />
    </span>
  );
}
