import type { ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Check.module.css';

export interface CheckProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}

/** 勾选框：☐ / ☑，选中时变蓝笔色。底下是原生 checkbox，键盘可用。 */
export function Check({ checked, onChange, children }: CheckProps) {
  return (
    <label className={cx(styles.check, checked && styles.on)}>
      <input
        className={styles.native}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      {children}
    </label>
  );
}
