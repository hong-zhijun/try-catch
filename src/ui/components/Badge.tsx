import { versionOf } from '../../core/individual';
import { displayInfo, isHidden } from '../../core/specials';
import { findCreature } from '../../core/spawn';
import type { Encounter } from '../../core/world';
import type { FamilyId, StageId } from '../../data/types';
import { cx } from '../cx';
import { FamilyLabel } from './FamilyLabel';
import { HpBar } from './HpBar';
import { RarityStamp } from './RarityStamp';
import styles from './Badge.module.css';

export interface BadgeProps {
  encounter: Encounter;
  /** 图鉴里已抓到的编号；空指针抓到之后工牌才显示真实信息。 */
  caughtIds?: readonly string[];
  /** 战斗中的野生方：工牌最下面显示体力条。 */
  hp?: { hp: number; max: number };
  /** 战斗中挂着的状态（B6a）：体力条下面的小标签，文字由界面给。 */
  statusTags?: readonly string[];
  /** 这一场的族群（B6b，随机族群的精灵）；不给则按精灵配置。 */
  family?: FamilyId;
  /** 发布阶段（G3，道馆的馆主精灵）：版本号带阶段后缀。不给则不带，遭遇的野生精灵照旧。 */
  stage?: StageId;
  /** 额外的类名：道馆的对方工牌要改位置，由调用方的样式覆盖（要排在本组件的样式后面引入）。 */
  className?: string;
}

/**
 * 遭遇时的工牌：红色挂绳条、名称、编号和版本号、族群标签、稀有度章；战斗中还有体力条和状态标签。
 * 电脑端叠在画面左上，手机端放在画面下方，由 CSS 的断点处理。
 */
export function Badge({
  encounter,
  caughtIds = [],
  hp,
  statusTags = [],
  family,
  stage,
  className,
}: BadgeProps) {
  const creature = findCreature(encounter.creatureId);
  const info = displayInfo(encounter, caughtIds);
  const name = isHidden(encounter) ? '？？？' : info.name;

  return (
    <div className={cx(styles.badge, className)}>
      <div className={styles.band}>
        <i />
      </div>
      <div className={styles.bd}>
        <div className={styles.nm}>
          {name}
          {/* 竞态双子（B8）：工牌名称后面标剩下几只 */}
          {encounter.twins !== undefined && (
            <span className="num"> ×{encounter.twins.left}</span>
          )}
          <span className={cx('num', styles.no)}>
            #{creature.id} · {versionOf(encounter.level, stage)}
          </span>
        </div>
        <div className={styles.tags}>
          {!info.unknown && <FamilyLabel family={family ?? creature.family} />}
          {/* 空指针的稀有度未知，用样张里未建档的灰色章样式。 */}
          <RarityStamp rarity={info.unknown ? 'debug' : creature.rarity} text={info.rarityText} />
        </div>
        {hp && <HpBar hp={hp.hp} max={hp.max} />}
        {statusTags.length > 0 && (
          <div className={styles.status}>
            {statusTags.map((tag) => (
              <span key={tag} className={styles.tag}>
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
