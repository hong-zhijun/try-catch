import type { SkillDef } from '../data/types';

/**
 * 技能的一行说明：有威力写「威力 · 命中」，威力为 0 的按效果写（分身、拖会、回复）。
 * 战斗按钮、队伍页、换技能弹窗共用，写法保持一致。
 */
export function skillMetaText(skill: SkillDef): string {
  if (skill.power > 0) return `威力 ${skill.power} · 命中 ${skill.accuracy}`;
  const effects = skill.effects ?? [];
  if (effects.some((e) => e.kind === 'decoy')) return '分身';
  if (effects.some((e) => e.kind === 'field-drain')) return '拖会';
  return '回复';
}
