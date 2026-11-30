import { cx } from '../cx';
import styles from './TitleChip.module.css';

export interface TitleChipProps {
  /** 称号的名字，例如「正式员工」。 */
  name: string;
  className?: string;
}

/** 称号小章（11 文档 W29、W31）：样式照阶段章 StageStamp（方框、旋转、细边框），蓝笔色。履历表、派人弹窗、结果弹窗共用。 */
export function TitleChip({ name, className }: TitleChipProps) {
  return <span className={cx(styles.chip, className)}>{name}</span>;
}
