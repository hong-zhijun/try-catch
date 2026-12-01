import { useState } from 'react';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Check } from '../components/Check';
import { PageHead } from '../components/PageHead';
import {
  defaultRosterFilter,
  groupMarks,
  mergeableSpecies,
  rosterGroups,
  speciesCount,
  type RosterFilter,
} from './roster/roster';
import { RosterCard } from './roster/RosterCard';
import { RosterFilterBar } from './roster/RosterFilterBar';
import cardStyles from './roster/RosterCard.module.css';
import styles from './RosterPage.module.css';

/**
 * 花名册（09 文档第 4、8 节）：自己收藏里的全部精灵，一种一格（R52），筛选排序。
 * 点格子打开这种精灵的履历表（#/roster/:id），合并分支和归档都在履历表里做（R48、R50），履历表里还有一键合并。
 * 筛选条最后多一个「可合并」，只看凑够材料能合并的。
 */
export function RosterPage() {
  const save = useGame((s) => s.save);
  /** 交换中（锁定）的个体（S23）：不能当合并目标和材料。 */
  const locked = useSession((s) => s.locked);
  const [filter, setFilter] = useState<RosterFilter>(defaultRosterFilter);
  /** 只看凑够材料能合并的（和宫格上的「可合并」标记同一个判断）。选精灵弹窗没有这一项，所以不放进 RosterFilter。 */
  const [mergeableOnly, setMergeableOnly] = useState(false);

  const collection = save.collection;
  const groups = rosterGroups(collection, filter)
    .map((group) => ({ group, marks: groupMarks(group, save, locked) }))
    .filter(({ marks }) => !mergeableOnly || marks.mergeable);
  const mergeableCount = mergeableSpecies(save, locked);
  const filtered =
    filter.query.trim() !== '' ||
    filter.family !== 'all' ||
    filter.rarity !== 'all' ||
    mergeableOnly;

  return (
    <>
      <PageHead
        title="花名册"
        extra={
          <span className={styles.count}>
            <span className="num">{collection.length}</span> 只 ·{' '}
            <span className="num">{speciesCount(collection)}</span> 种
          </span>
        }
      />

      <RosterFilterBar value={filter} onChange={setFilter}>
        <Check checked={mergeableOnly} onChange={setMergeableOnly}>
          可合并 <span className="num">{mergeableCount}</span>
        </Check>
      </RosterFilterBar>

      {groups.length === 0 ? (
        <div className={styles.noMatch}>
          <p className={styles.empty}>{filtered ? '没有符合条件的精灵' : '还没有精灵'}</p>
          {filtered && (
            <Button
              size="sm"
              onClick={() => {
                setFilter({ ...defaultRosterFilter(), sort: filter.sort });
                setMergeableOnly(false);
              }}
            >
              清空筛选
            </Button>
          )}
        </div>
      ) : (
        <ul className={cardStyles.grid}>
          {groups.map(({ group, marks }) => (
            <li key={group.creatureId}>
              <RosterCard
                group={group}
                tags={marks.tags}
                shiny={marks.shiny}
                mergeable={marks.mergeable}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
