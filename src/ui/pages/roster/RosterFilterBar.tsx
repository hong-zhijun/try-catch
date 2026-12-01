import type { ReactNode } from 'react';
import { families } from '../../../data/families';
import { rarities } from '../../../data/rarities';
import type { FamilyId, RarityId } from '../../../data/types';
import { FamilyLabel } from '../../components/FamilyLabel';
import { cx } from '../../cx';
import { FAMILY_IDS } from '../dex/filters';
import { sortLabels, type RosterFilter, type RosterSort } from './roster';
import styles from './RosterFilterBar.module.css';

const RARITY_IDS = Object.keys(rarities) as RarityId[];
const SORT_IDS = Object.keys(sortLabels) as RosterSort[];

export interface RosterFilterBarProps {
  value: RosterFilter;
  onChange: (next: RosterFilter) => void;
  /** 接在筛选条最后的额外筛选（花名册的「可合并」），选精灵弹窗不传。 */
  children?: ReactNode;
}

/**
 * 筛选条（09 R31）：花名册和选精灵弹窗共用。搜索框；族群在电脑端是五个族群标签，手机端是下拉框；
 * 稀有度、排序是下拉框。children 接在最后。
 */
export function RosterFilterBar({ value, onChange, children }: RosterFilterBarProps) {
  const pickFamily = (id: FamilyId) =>
    onChange({ ...value, family: value.family === id ? 'all' : id });
  return (
    <div className={styles.filterBar}>
      <input
        type="search"
        className={styles.search}
        aria-label="搜索精灵"
        placeholder="名字或编号"
        value={value.query}
        onChange={(event) => onChange({ ...value, query: event.currentTarget.value })}
      />
      <div className={styles.families} role="group" aria-label="族群">
        {FAMILY_IDS.map((id) => (
          <FamilyLabel
            key={id}
            family={id}
            pressed={value.family === 'all' || value.family === id}
            onToggle={() => pickFamily(id)}
          />
        ))}
      </div>
      <span className={cx(styles.select, styles.familySelect)}>
        <select
          aria-label="族群"
          className={styles.native}
          value={value.family}
          onChange={(event) => {
            const found = FAMILY_IDS.find((id) => id === event.currentTarget.value);
            onChange({ ...value, family: found ?? 'all' });
          }}
        >
          <option value="all">全部族群</option>
          {FAMILY_IDS.map((id) => (
            <option key={id} value={id}>
              {families[id].name}
            </option>
          ))}
        </select>
      </span>
      <span className={styles.select}>
        <select
          aria-label="稀有度"
          className={styles.native}
          value={value.rarity}
          onChange={(event) => {
            const found = RARITY_IDS.find((id) => id === event.currentTarget.value);
            onChange({ ...value, rarity: found ?? 'all' });
          }}
        >
          <option value="all">全部稀有度</option>
          {RARITY_IDS.map((id) => (
            <option key={id} value={id}>
              {rarities[id].label}
            </option>
          ))}
        </select>
      </span>
      <span className={styles.select}>
        <select
          aria-label="排序"
          className={styles.native}
          value={value.sort}
          onChange={(event) => {
            const found = SORT_IDS.find((id) => id === event.currentTarget.value);
            onChange({ ...value, sort: found ?? 'id' });
          }}
        >
          {SORT_IDS.map((id) => (
            <option key={id} value={id}>
              {sortLabels[id]}
            </option>
          ))}
        </select>
      </span>
      {children}
    </div>
  );
}
