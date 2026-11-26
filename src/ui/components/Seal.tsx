import { cx } from '../cx';
import styles from './Seal.module.css';

export interface SealProps {
  /** 章上的字，默认「已捕获」。 */
  text?: string;
  /** 直径（px），默认 74。 */
  size?: number;
  className?: string;
}

/** 圆形双圈公章，旋转 -16°，正片叠底。 */
export function Seal({ text = '已捕获', size, className }: SealProps) {
  return (
    <span
      className={cx(styles.seal, className)}
      style={size === undefined ? undefined : { width: size, height: size }}
    >
      <span>
        <small>TRY·CATCH</small>
        <b>{text}</b>
        <i>★</i>
      </span>
    </span>
  );
}
