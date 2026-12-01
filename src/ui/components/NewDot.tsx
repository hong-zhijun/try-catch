import styles from './NewDot.module.css';

/**
 * 「有新的」小红点：印章红实心圆点，压在外层的右上角（外层要是 position: relative）。
 * label 给读屏用（例如「有新的更新」）。
 */
export function NewDot({ label }: { label: string }) {
  return <i className={styles.dot} role="status" aria-label={label} />;
}
