import { versionOf } from '../../../core/individual';
import { findCreature } from '../../../core/spawn';
import { CreatureArt } from '../../components/CreatureArt';
import { StageStamp } from '../../components/StageStamp';
import { cx } from '../../cx';
import type { RosterGroup } from './roster';
import styles from './RosterCard.module.css';

export interface RosterCardProps {
  group: RosterGroup;
  /** 出战、防守、交换中（groupMarks）。 */
  tags: readonly string[];
  shiny: boolean;
  /** 凑够材料能合并：左上角挂「可合并」。 */
  mergeable: boolean;
}

/**
 * 花名册宫格的一格（09 R52）：一种精灵，显示最好那只的立绘、名字、编号和版本号、阶段章；
 * 右上角 ×N，左上角「可合并」，底下是出战、防守、交换中。整格是链接，点了打开这种精灵的履历表。
 */
export function RosterCard({ group, tags, shiny, mergeable }: RosterCardProps) {
  const best = group.items[0];
  const creature = findCreature(group.creatureId);
  const count = group.items.length;
  return (
    <a
      className={cx(styles.card, mergeable && styles.mergeable)}
      href={`#/roster/${group.creatureId}`}
      aria-label={`${creature.name}，${count} 只${mergeable ? '，可以合并' : ''}`}
    >
      {mergeable && <span className={styles.merge}>可合并</span>}
      {count > 1 && <span className={cx('num', styles.count)}>×{count}</span>}
      <div className={styles.art}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={best.shiny}
          stage={best.stage}
          scaleBySize={false}
        />
      </div>
      <div className={styles.nm}>
        {creature.name}
        {shiny && <span className={styles.shiny}>✦</span>}
      </div>
      <div className={cx('num', styles.no)}>
        #{creature.id} · {versionOf(best.level, best.stage)}
        <StageStamp stage={best.stage} />
      </div>
      {tags.length > 0 && (
        <div className={styles.tags}>
          {tags.map((tag) => (
            <span key={tag} className={styles.tag}>
              {tag}
            </span>
          ))}
        </div>
      )}
    </a>
  );
}
