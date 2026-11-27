import type { FamilyId } from '../../data/types';
import { cx } from '../cx';
import styles from './FamilyDot.module.css';

export interface FamilyDotProps {
  /** 技能的族群；通用技能为 null。 */
  family: FamilyId | null;
}

/** 族群色小圆点（B4）：通用技能用铅笔灰。 */
export function FamilyDot({ family }: FamilyDotProps) {
  return <i aria-hidden="true" className={cx(styles.dot, styles[family ?? 'common'])} />;
}
