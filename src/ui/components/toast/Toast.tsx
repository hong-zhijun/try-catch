import { useEffect, useState } from 'react';
import { cx } from '../../cx';
import type { ToastInput, ToastType } from './toast-bus';
import styles from './Toast.module.css';

export interface ToastEntry extends ToastInput {
  id: number;
}

/** 显示多久后开始收起（毫秒）。 */
const LIFETIME_MS = 3000;
/** 收起动画时长（毫秒），与样张 toast-out 一致。 */
const EXIT_MS = 200;

const ICON: Record<ToastType, string> = {
  info: 'i',
  success: '捕',
  warn: '!',
  error: '✕',
};

/** 单条便签条。3 秒后带退出动画收起，然后通知 Provider 移除。 */
export function Toast({ entry, onRemove }: { entry: ToastEntry; onRemove: (id: number) => void }) {
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setClosing(true), LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => onRemove(entry.id), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [closing, entry.id, onRemove]);

  return (
    <div className={cx(styles.toast, styles[entry.type], closing && styles.out)}>
      <span className={styles.ico}>{ICON[entry.type]}</span>
      <div>
        <div className={styles.tt}>{entry.title}</div>
        {entry.text && <div className={styles.tx}>{entry.text}</div>}
      </div>
    </div>
  );
}
