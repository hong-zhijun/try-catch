import { Fragment, useState } from 'react';
import type { Individual } from '../../../core/save';
import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { defaultRosterFilter, rosterGroups, rosterTags, type RosterFilter } from '../roster/roster';
import { RosterFilterBar } from '../roster/RosterFilterBar';
import { RosterList, RosterRow } from '../roster/RosterRow';
import { pickCandidates } from './pick';
import styles from './PickDialog.module.css';

export interface PickDialogProps {
  /** 弹窗标题，例如「选一只上出战」「换下 警告虫」。 */
  title: string;
  /** 这份名单（出战队伍或防守队）：里面的个体不列出来。 */
  list: readonly string[];
  onPick: (uid: string) => void;
  onClose: () => void;
}

/**
 * 选精灵弹窗（09 R36）：盖在队伍弹窗上。长得和花名册一样（筛选条、同种叠放），每只一个「选这只」。
 * 这份名单里的不列；在另一份名单里的照常能选，标出「出战」「防守」。这里不能归档。
 */
export function PickDialog({ title, list, onPick, onClose }: PickDialogProps) {
  const save = useGame((s) => s.save);
  const locked = useSession((s) => s.locked);
  const [filter, setFilter] = useState<RosterFilter>(defaultRosterFilter);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set<string>());
  const candidates = pickCandidates(save.collection, list);
  const groups = rosterGroups(candidates, filter);
  const filtered = filter.query.trim() !== '' || filter.family !== 'all' || filter.rarity !== 'all';

  const toggle = (creatureId: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(creatureId)) {
        next.delete(creatureId);
      } else {
        next.add(creatureId);
      }
      return next;
    });

  const row = (item: Individual, sub: boolean, more?: number) => (
    <RosterRow
      key={item.uid}
      item={item}
      sub={sub}
      tags={rosterTags(item.uid, save.team, save.defense, locked)}
      stack={
        more === undefined
          ? undefined
          : { more, open: expanded.has(item.creatureId), onToggle: () => toggle(item.creatureId) }
      }
      actions={
        <Button size="sm" variant="primary" onClick={() => onPick(item.uid)}>
          选这只
        </Button>
      }
    />
  );

  return (
    <Modal open size="wide" title={title} onClose={onClose}>
      <RosterFilterBar value={filter} onChange={setFilter} />
      {groups.length === 0 ? (
        <div className={styles.noMatch}>
          <p className={styles.empty}>
            {filtered && candidates.length > 0 ? '没有符合条件的精灵' : '没有可以选的精灵了'}
          </p>
          {filtered && candidates.length > 0 && (
            <Button
              size="sm"
              onClick={() => setFilter({ ...defaultRosterFilter(), sort: filter.sort })}
            >
              清空筛选
            </Button>
          )}
        </div>
      ) : (
        <RosterList>
          {groups.map((group) => {
            const [best, ...rest] = group.items;
            return (
              <Fragment key={group.creatureId}>
                {row(best, false, rest.length)}
                {expanded.has(group.creatureId) && rest.map((item) => row(item, true))}
              </Fragment>
            );
          })}
        </RosterList>
      )}
    </Modal>
  );
}
