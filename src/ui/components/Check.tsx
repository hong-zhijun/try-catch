import type { ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Check.module.css';

export interface CheckProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 不能改（B4：换技能时超过 4 个或只剩 1 个，其余或这一个不能再动）。 */
  disabled?: boolean;
  children?: ReactNode;
}

/** 勾选框：☐ / ☑，选中时变蓝笔色。底下是原生 checkbox，键盘可用。 */
export function Check({ checked, onChange, disabled = false, children }: CheckProps) {
  return (
    <label className={cx(styles.check, checked && styles.on, disabled && styles.off)}>
      <input
        className={styles.native}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      {children}
    </label>
  );
}
