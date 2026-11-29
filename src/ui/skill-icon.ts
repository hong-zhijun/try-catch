import type { SkillDef } from '../data/types';

/**
 * 技能图标的地址（G1，K2）：只有有 highlight 的技能（必杀、专属）有图标，文件是 public/assets/skills/{技能 id}.webp。
 * 界面（SkillIcon）和 Phaser（预加载）共用这一个规则。普通技能返回 null。
 * 图标缺图时（K4）由调用方处理：界面不显示，演出跳过。
 */
export function skillIconUrl(skill: Pick<SkillDef, 'id' | 'highlight'>): string | null {
  if (skill.highlight === undefined) {
    return null;
  }
  return `/assets/skills/${skill.id}.webp`;
}
