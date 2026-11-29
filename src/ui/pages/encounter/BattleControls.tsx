import type { ReactNode } from 'react';
import type { FamilyId, SkillDef } from '../../../data/types';
import { Button } from '../../components/Button';
import { SkillIcon } from '../../components/SkillIcon';
import { cx } from '../../cx';
import { skillMetaText } from '../../skill-meta';
import styles from './BattleControls.module.css';

/** 借用检查（B6b，014 在场）禁止的技能：按钮置灰，悬停时说明原因。 */
const BANNED_TITLE = '借用检查：不能连续使用同一个技能';

/** 必杀按钮外圈的族群色（G1，K3）：颜色由 CSS 里的族群类定（见 BattleControls.module.css）。 */
const RING: Record<FamilyId, string> = {
  bug: styles.ringBug,
  stack: styles.ringStack,
  office: styles.ringOffice,
  life: styles.ringLife,
  mystic: styles.ringMystic,
};

export interface BattleControlsProps {
  /** 捕捉：托盘（选块）还是打断点条（瞄准）；null 时显示技能按钮。 */
  capture: 'tray' | 'aiming' | null;
  /** 演出或结算中：所有按钮都不可用。 */
  busy: boolean;
  /**
   * 战斗的种类（G19）：遭遇（默认）有「捕捉」，「逃跑」；道馆没有捕捉，「逃跑」换成「认输」（算输）。
   * 道馆不会用到捕捉相关的回调和 tray、bar，传空的即可。
   */
  mode?: 'wild' | 'gym';
  /** 在场精灵的出战技能。 */
  skills: readonly SkillDef[];
  /** 能不能换人（队伍里还有没倒下的后备）。 */
  canSwitch: boolean;
  /** 借用检查禁止的技能（B6b）：这一个按钮置灰。 */
  banned?: string | null;
  /** 捕获块托盘（U3），capture 为 tray 时显示。 */
  tray: ReactNode;
  /** 打断点条（U3），capture 为 aiming 时显示。 */
  bar: ReactNode;
  onSkill: (skill: string) => void;
  onSwitch: () => void;
  /** 技能区的「捕捉」：打开托盘。 */
  onCapture: () => void;
  onFlee: () => void;
  /** 托盘的「捕捉」：开始打断点。 */
  onAim: () => void;
  /** 选中的捕获块没货（09 R20）：托盘的「捕捉」不可用。 */
  aimDisabled?: boolean;
  /** 托盘的「返回」：回到技能按钮，不占回合。 */
  onBack: () => void;
  /** 打断点条的「打断点」。 */
  onStop: () => void;
  /** 打断点条的「取消」：回到托盘，不扣次数。 */
  onCancel: () => void;
}

/**
 * 战斗的控制区（B3）：上面是在场精灵的 4 个技能（电脑一行、手机 2×2），下面是「换人」「捕捉」「逃跑」。
 * 点「捕捉」后换成捕获块托盘和「捕捉」「返回」（U3）；托盘里点「捕捉」换成打断点条和「打断点」「取消」。
 * 规则都在 core/battle 里，这里只把按钮的选择交出去。
 */
export function BattleControls({
  capture,
  busy,
  mode = 'wild',
  skills,
  canSwitch,
  banned = null,
  tray,
  bar,
  onSkill,
  onSwitch,
  onCapture,
  onFlee,
  onAim,
  aimDisabled = false,
  onBack,
  onStop,
  onCancel,
}: BattleControlsProps) {
  if (capture === 'aiming') {
    return (
      <div className={styles.aim}>
        <div>{bar}</div>
        <div className={styles.acts}>
          <Button variant="primary" disabled={busy} onClick={onStop}>
            打断点
          </Button>
          <Button disabled={busy} onClick={onCancel}>
            取消
          </Button>
        </div>
      </div>
    );
  }

  if (capture === 'tray') {
    return (
      <div className={styles.aim}>
        <div>{tray}</div>
        <div className={styles.acts}>
          <Button variant="primary" disabled={busy || aimDisabled} onClick={onAim}>
            捕捉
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
          const ultimate = skill.highlight === 'ultimate';
          return (
            <Button
              key={skill.id}
              className={cx(
                styles.skill,
                ultimate && styles.ultimate,
                ultimate && skill.family !== null && RING[skill.family],
              )}
              disabled={busy || isBanned}
              title={isBanned ? BANNED_TITLE : skill.name}
              onClick={() => onSkill(skill.id)}
            >
              <span className={styles.title}>
                <SkillIcon skill={skill} />
                <span className={styles.name}>{skill.name}</span>
              </span>
              <span className={styles.meta}>
                <i
                  className={cx(styles.dot, skill.family ? styles[skill.family] : styles.common)}
                />
                {skillMetaText(skill)}
              </span>
            </Button>
          );
        })}
      </div>
      <div className={styles.acts}>
        <Button disabled={busy || !canSwitch} onClick={onSwitch}>
          换人
        </Button>
        {mode === 'wild' && (
          <Button variant="primary" disabled={busy} onClick={onCapture}>
            捕捉
          </Button>
        )}
        <Button disabled={busy} onClick={onFlee}>
          {mode === 'gym' ? '认输' : '逃跑'}
        </Button>
      </div>
    </div>
  );
}
