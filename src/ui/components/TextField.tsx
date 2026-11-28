import { useId, type InputHTMLAttributes } from 'react';
import { cx } from '../cx';
import styles from './TextField.module.css';

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  /** 左边的标签（手机端在输入框上面）。 */
  label: string;
}

/**
 * 表格上的填写横线（C2 3.5）：透明底，只有底边一条墨色线，标签在左；聚焦时底线换成蓝笔色。
 * 之后的里程碑的表单也用它。
 */
export function TextField({ label, className, ...rest }: TextFieldProps) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input id={id} className={cx(styles.input, className)} {...rest} />
    </div>
  );
}
