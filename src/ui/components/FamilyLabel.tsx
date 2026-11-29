import { families } from '@/data/families';
import type { FamilyId } from '@/data/types';
import { cx } from '../cx';
import styles from './FamilyLabel.module.css';

export interface FamilyLabelProps {
  family: FamilyId;
  /** 给了 onToggle 就变成按钮（图鉴检索栏用）：pressed 为 true 时是选中的样子，false 时文字和色条变灰、边框虚线。 */
  pressed?: boolean;
  onToggle?: () => void;
}

/** 族群标签：白底细边框，左侧族群色条。给了 onToggle 时是可以按的标签（aria-pressed）。 */
export function FamilyLabel({ family, pressed, onToggle }: FamilyLabelProps) {
  const name = families[family].name;
  if (onToggle !== undefined) {
    return (
      <button
        type="button"
        aria-pressed={pressed ?? false}
        className={cx(styles.fam, styles[family], styles.toggle, pressed === false && styles.off)}
        onClick={onToggle}
      >
        {name}
      </button>
    );
  }
  return <span className={cx(styles.fam, styles[family])}>{name}</span>;
}
