import { rarities } from '@/data/rarities';
import type { RarityId } from '@/data/types';
import { cx } from '../cx';
import styles from './RarityStamp.module.css';

export interface RarityStampProps {
  rarity: RarityId;
  /** 覆盖显示文字，例如空指针的 undefined。 */
  text?: string;
  className?: string;
}

/** 稀有度章：等宽粗体，同色边框，旋转 -3°。 */
export function RarityStamp({ rarity, text, className }: RarityStampProps) {
  return (
    <span className={cx(styles.chop, styles[rarity], className)}>
      {text ?? rarities[rarity].label}
    </span>
  );
}
