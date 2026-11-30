import { useState } from 'react';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { PageHead } from '../components/PageHead';
import {
  defaultRosterFilter,
  groupMarks,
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
 * 点格子打开这种精灵的履历表（#/roster/:id），合并分支和归档都在履历表里一只一只做（R48、R50）。
 */
export function RosterPage() {
  const save = useGame((s) => s.save);
  /** 交换中（锁定）的个体（S23）：不能当合并目标和材料。 */
  const locked = useSession((s) => s.locked);
  const [filter, setFilter] = useState<RosterFilter>(defaultRosterFilter);

  const collection = save.collection;
  const groups = rosterGroups(collection, filter);
  const filtered = filter.query.trim() !== '' || filter.family !== 'all' || filter.rarity !== 'all';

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

      <RosterFilterBar value={filter} onChange={setFilter} />

      {groups.length === 0 ? (
        <div className={styles.noMatch}>
          <p className={styles.empty}>{filtered ? '没有符合条件的精灵' : '还没有精灵'}</p>
          {filtered && (
            <Button
              size="sm"
              onClick={() => setFilter({ ...defaultRosterFilter(), sort: filter.sort })}
            >
              清空筛选
            </Button>
          )}
        </div>
      ) : (
        <ul className={cardStyles.grid}>
          {groups.map((group) => {
            const marks = groupMarks(group, save, locked);
            return (
              <li key={group.creatureId}>
                <RosterCard
                  group={group}
                  tags={marks.tags}
                  shiny={marks.shiny}
                  mergeable={marks.mergeable}
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
