import { useState } from 'react';
import type { SkillDef } from '../../data/types';
import { cx } from '../cx';
import { skillIconUrl } from '../skill-icon';
import styles from './SkillIcon.module.css';

export interface SkillIconProps {
  skill: SkillDef;
  /** sm 为战斗按钮、弹窗、队伍页用的小号；md 为较大的位置。 */
  size?: 'sm' | 'md';
}

/**
 * 技能图标（G1，K3、K4）：放在技能名字左边。普通技能没有图标，渲染 null；
 * 图片缺了或加载失败也渲染 null，界面照常。图标是彩色的，原样显示，不染色。
 * 图片的 alt 为空、aria-hidden：技能名由旁边的文字给出。
 */
export function SkillIcon({ skill, size = 'sm' }: SkillIconProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = skillIconUrl(skill);
  if (url === null || failed === url) {
    return null;
  }
  return (
    <img
      className={cx(styles.icon, size === 'md' ? styles.md : styles.sm)}
      src={url}
      alt=""
      aria-hidden="true"
      draggable={false}
      onError={() => setFailed(url)}
    />
  );
}
