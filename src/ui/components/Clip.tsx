import { cx } from '../cx';
import styles from './Clip.module.css';

export interface ClipProps {
  /** 定位用，例如 Modal 里的回形针位置。 */
  className?: string;
}

/** 回形针：灰色线条，夹在纸张上沿。位置由调用方的 className 决定。 */
export function Clip({ className }: ClipProps) {
  return <span aria-hidden="true" className={cx(styles.clip, className)} />;
}
