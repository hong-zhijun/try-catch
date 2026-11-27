import type { ReactNode } from 'react';
import type { SkillDef } from '../../../data/types';
import { Button } from '../../components/Button';
import { cx } from '../../cx';
import styles from './BattleControls.module.css';

/** 借用检查（B6b，014 在场）禁止的技能：按钮置灰，悬停时说明原因。 */
const BANNED_TITLE = '借用检查：不能连续使用同一个技能';

export interface BattleControlsProps {
  /** 控制区显示捕捉时机条（true）还是技能按钮（false）。 */
  aiming: boolean;
  /** 演出或结算中：所有按钮都不可用。 */
  busy: boolean;
  /** 在场精灵的出战技能。 */
  skills: readonly SkillDef[];
  /** 能不能换人（队伍里还有没倒下的后备）。 */
  canSwitch: boolean;
  /** 借用检查禁止的技能（B6b）：这一个按钮置灰。 */
  banned?: string | null;
  /** 直尺时机条，只在 aiming 时显示。 */
  ruler: ReactNode;
  onSkill: (skill: string) => void;
  onSwitch: () => void;
  onCapture: () => void;
  onFlee: () => void;
  /** 捕捉时机条的「停笔」。 */
  onStop: () => void;
  /** 捕捉时机条的「返回」：回到技能按钮，不占回合。 */
  onBack: () => void;
}

/** 按钮下面的小字：威力为 0 的技能按效果说明（回复、分身、拖会）。 */
function metaText(skill: SkillDef): string {
  if (skill.power > 0) return `威力 ${skill.power} · 命中 ${skill.accuracy}`;
  const effects = skill.effects ?? [];
  if (effects.some((e) => e.kind === 'decoy')) return '分身';
  if (effects.some((e) => e.kind === 'field-drain')) return '拖会';
  return '回复';
}

/**
 * 战斗的控制区（B3）：上面是在场精灵的 4 个技能（电脑一行、手机 2×2），下面是「换人」「捕捉」「逃跑」。
 * 点「捕捉」后换成直尺时机条和「停笔」「返回」。规则都在 core/battle 里，这里只把按钮的选择交出去。
 */
export function BattleControls({
  aiming,
  busy,
  skills,
  canSwitch,
  banned = null,
  ruler,
  onSkill,
  onSwitch,
  onCapture,
  onFlee,
  onStop,
  onBack,
}: BattleControlsProps) {
  if (aiming) {
    return (
      <div className={styles.aim}>
        <div>{ruler}</div>
        <div className={styles.acts}>
          <Button variant="primary" disabled={busy} onClick={onStop}>
            停笔
          </Button>
          <Button disabled={busy} onClick={onBack}>
            返回
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.ctrl}>
      <div className={styles.skills}>
        {skills.map((skill) => {
          const isBanned = skill.id === banned;
          return (
            <Button
              key={skill.id}
              className={styles.skill}
              disabled={busy || isBanned}
              title={isBanned ? BANNED_TITLE : skill.name}
              onClick={() => onSkill(skill.id)}
            >
              <span className={styles.name}>{skill.name}</span>
              <span className={styles.meta}>
                <i
                  className={cx(styles.dot, skill.family ? styles[skill.family] : styles.common)}
                />
                {metaText(skill)}
              </span>
            </Button>
          );
        })}
      </div>
      <div className={styles.acts}>
        <Button disabled={busy || !canSwitch} onClick={onSwitch}>
          换人
        </Button>
        <Button variant="primary" disabled={busy} onClick={onCapture}>
          捕捉
        </Button>
        <Button disabled={busy} onClick={onFlee}>
          逃跑
        </Button>
      </div>
    </div>
  );
}
