import { cx } from '../cx';
import styles from './SecretStamp.module.css';

export interface SecretStampProps {
  /** error 显示「机密」，fatal 显示「绝密」。 */
  level: 'error' | 'fatal';
  className?: string;
}

/** 密级章：宋体，印章红边框，旋转 -6°。 */
export function SecretStamp({ level, className }: SecretStampProps) {
  return (
    <span className={cx(styles.secret, className)}>{level === 'error' ? '机密' : '绝密'}</span>
  );
}
