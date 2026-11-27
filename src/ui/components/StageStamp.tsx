import { stageConfig } from '@/data/stage-config';
import type { StageId } from '@/data/types';
import { cx } from '../cx';
import styles from './StageStamp.module.css';

export interface StageStampProps {
  stage: StageId;
  className?: string;
}

/**
 * 阶段章（B5）：样式照稀有度章，等宽粗体、2px 边框、旋转 −3°。alpha、beta 用铅笔灰，rc 用蓝笔，LTS 用牛皮纸深色。
 * stable 不盖章，直接不渲染。
 */
export function StageStamp({ stage, className }: StageStampProps) {
  const text = stageConfig.stampText[stage];
  if (text === null) {
    return null;
  }
  return <span className={cx(styles.stamp, styles[stage], className)}>{text}</span>;
}
