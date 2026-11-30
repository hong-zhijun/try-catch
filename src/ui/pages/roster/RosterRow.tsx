import type { ReactNode } from 'react';
import { versionOf } from '../../../core/individual';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { StageStamp } from '../../components/StageStamp';
import { cx } from '../../cx';
import styles from './RosterRow.module.css';

/** 列表外框（09 R30）：花名册和选精灵弹窗共用。 */
export function RosterList({ children }: { children: ReactNode }) {
  return <ul className={styles.list}>{children}</ul>;
}

export interface RosterRowProps {
  item: Individual;
  /** 展开出来的同种其余几只：缩进、表头底色。 */
  sub?: boolean;
  /** 行最左边的东西（花名册的勾选框）。 */
  lead?: ReactNode;
  /** 名字下面的小标签：出战、防守、交换中、打工中（R32）。 */
  tags?: readonly string[];
  /** 小标签下面多出来的一行（派人弹窗的候选：等级、族群、个体特点和称号）。 */
  note?: ReactNode;
  /** 组的第一行才有：同种一共几只、是否展开。只有一只时不显示 ×N。 */
  stack?: { more: number; open: boolean; onToggle: () => void };
  /** 行右边的操作（花名册的「履历 →」，选精灵弹窗的「选这只」）。 */
  actions?: ReactNode;
  /** 额外的行样式（花名册勾上时的便签底色）。 */
  className?: string;
}

/** 一只个体的一行（R30、R32）：缩略图、名字和闪光、编号和版本号、阶段章、小标签；右边是 ×N 和操作。 */
export function RosterRow({
  item,
  sub = false,
  lead,
  tags = [],
  note,
  stack,
  actions,
  className,
}: RosterRowProps) {
  const creature = findCreature(item.creatureId);
  return (
    <li className={cx(styles.row, sub && styles.rowSub, className)}>
      {lead}
      <div className={styles.thumb}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={item.shiny}
          scaleBySize={false}
          stage={item.stage}
        />
      </div>
      <div className={styles.info}>
        <div className={styles.nm}>
          {creature.name}
          {item.shiny && <span className={styles.shiny}>✦</span>}
        </div>
        <div className={cx('num', styles.no)}>
          #{creature.id} · <span className={styles.ver}>{versionOf(item.level, item.stage)}</span>
          <StageStamp stage={item.stage} />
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
        {note !== undefined && <div className={styles.note}>{note}</div>}
      </div>
      <div className={styles.btns}>
        {stack !== undefined && stack.more > 0 && (
          <Button
            size="sm"
            aria-expanded={stack.open}
            aria-label={stack.open ? '收起' : `展开另外 ${stack.more} 只`}
            onClick={stack.onToggle}
          >
            <span className="num">×{stack.more + 1}</span>
          </Button>
        )}
        {actions}
      </div>
    </li>
  );
}
