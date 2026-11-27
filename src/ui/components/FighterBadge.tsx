import type { FamilyId, StageId } from '../../data/types';
import { versionOf } from '../../core/individual';
import { findCreature } from '../../core/spawn';
import { cx } from '../cx';
import { FamilyLabel } from './FamilyLabel';
import { HpBar } from './HpBar';
// 先引入 Badge 的样式，再引入本组件的样式：位置和倾斜的覆盖要排在后面
import badgeStyles from './Badge.module.css';
import styles from './FighterBadge.module.css';

export interface FighterBadgeProps {
  creatureId: string;
  level: number;
  /** 我方个体的发布阶段（B5）：版本号带后缀。 */
  stage: StageId;
  hp: { hp: number; max: number };
  /** 挂着的状态（B6a）：体力条下面的小标签，文字由界面给。 */
  statusTags?: readonly string[];
  /** 这一场的族群（B6b，随机族群的精灵）；不给则按精灵配置。 */
  family?: FamilyId;
}

/**
 * 我方在场精灵的工牌（B3）：外观和 Badge 一致，内容是名称、编号和版本号、族群标签、体力条和状态标签，不显示稀有度章。
 * 版本号带阶段后缀（B5）。电脑端叠在画面右下角、倾斜方向和野生工牌相反；手机端放在野生工牌后面，不倾斜。
 */
export function FighterBadge({
  creatureId,
  level,
  stage,
  hp,
  statusTags = [],
  family,
}: FighterBadgeProps) {
  const creature = findCreature(creatureId);

  return (
    <div className={cx(badgeStyles.badge, styles.fighter)}>
      <div className={badgeStyles.band}>
        <i />
      </div>
      <div className={badgeStyles.bd}>
        <div className={badgeStyles.nm}>
          {creature.name}
          <span className={cx('num', badgeStyles.no)}>
            #{creature.id} · {versionOf(level, stage)}
          </span>
        </div>
        <div className={badgeStyles.tags}>
          <FamilyLabel family={family ?? creature.family} />
        </div>
        <HpBar hp={hp.hp} max={hp.max} />
        {statusTags.length > 0 && (
          <div className={badgeStyles.status}>
            {statusTags.map((tag) => (
              <span key={tag} className={badgeStyles.tag}>
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
