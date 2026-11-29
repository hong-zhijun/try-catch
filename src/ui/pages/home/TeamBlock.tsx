import { versionOf } from '../../../core/individual';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { TEAM_SIZE } from '../../../core/team';
import { CreatureArt } from '../../components/CreatureArt';
import { cx } from '../../cx';
import { DeskBlock } from './DeskBlock';
import styles from './TeamBlock.module.css';

export interface TeamBlockProps {
  /** 出战队伍，按出场顺序；找不到的位置当作空位。 */
  members: (Individual | undefined)[];
  /** 防守队的只数。 */
  defenseCount: number;
  className?: string;
}

/**
 * 工作台的「出战名单」（U1 3.5）：三个格子横排，有精灵的放缩略图、名字和版本号，空位是虚线框；
 * 下一行小字是防守队的只数。整块链接到队伍。
 */
export function TeamBlock({ members, defenseCount, className }: TeamBlockProps) {
  return (
    <DeskBlock className={className} title="出战名单" href="#/team" hint="打开 →">
      <ul className={styles.cells}>
        {Array.from({ length: TEAM_SIZE }, (_, index) => {
          const item = members[index];
          if (item === undefined) {
            return (
              <li key={`empty-${index}`} className={styles.empty}>
                空位
              </li>
            );
          }
          const creature = findCreature(item.creatureId);
          return (
            <li key={item.uid} className={styles.cell}>
              <div className={styles.art}>
                <CreatureArt
                  id={creature.id}
                  size={creature.size}
                  state="normal"
                  shiny={item.shiny}
                  stage={item.stage}
                  scaleBySize={false}
                />
              </div>
              <span className={styles.name}>{creature.name}</span>
              {/* TODO(规则待定): 文档写的是「等级（小字）」；游戏里等级就是这样显示的版本号（versionOf），这里照它写。 */}
              <span className={cx('num', styles.ver)}>{versionOf(item.level, item.stage)}</span>
            </li>
          );
        })}
      </ul>
      <p className={styles.defense}>
        防守队 <span className="num">{defenseCount}</span> 只
      </p>
    </DeskBlock>
  );
}
