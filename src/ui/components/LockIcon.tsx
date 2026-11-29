import { cx } from '../cx';
import styles from './LockIcon.module.css';

export interface LockIconProps {
  /** 定位用，例如电梯按钮右下角。 */
  className?: string;
}

/** 挂锁：矢量画，颜色跟着文字色走。电梯按钮和楼层巡查里未开放的区域用。 */
export function LockIcon({ className }: LockIconProps) {
  return (
    <svg className={cx(styles.lock, className)} viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}
