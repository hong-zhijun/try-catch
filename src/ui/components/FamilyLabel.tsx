import { families } from '@/data/families';
import type { FamilyId } from '@/data/types';
import { cx } from '../cx';
import styles from './FamilyLabel.module.css';

export interface FamilyLabelProps {
  family: FamilyId;
}

/** 族群标签：白底细边框，左侧族群色条。 */
export function FamilyLabel({ family }: FamilyLabelProps) {
  return <span className={cx(styles.fam, styles[family])}>{families[family].name}</span>;
}
