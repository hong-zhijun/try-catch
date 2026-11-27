import { versionOf } from '../../core/individual';
import { displayInfo } from '../../core/specials';
import { findCreature } from '../../core/spawn';
import type { Encounter } from '../../core/world';
import { cx } from '../cx';
import { FamilyLabel } from './FamilyLabel';
import { RarityStamp } from './RarityStamp';
import styles from './Badge.module.css';

export interface BadgeProps {
  encounter: Encounter;
}

/**
 * 遭遇时的工牌：红色挂绳条、名称、编号和版本号、族群标签、稀有度章。
 * 电脑端叠在画面左上，手机端放在画面下方，由 CSS 的断点处理。
 */
export function Badge({ encounter }: BadgeProps) {
  const creature = findCreature(encounter.creatureId);
  const info = displayInfo(encounter);

  return (
    <div className={styles.badge}>
      <div className={styles.band}>
        <i />
      </div>
      <div className={styles.bd}>
        <div className={styles.nm}>
          {info.name}
          <span className={cx('num', styles.no)}>
            #{creature.id} · {versionOf(encounter.level)}
          </span>
        </div>
        <div className={styles.tags}>
          <FamilyLabel family={creature.family} />
          <RarityStamp rarity={creature.rarity} text={info.rarityText} />
        </div>
      </div>
    </div>
  );
}
