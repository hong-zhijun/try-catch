import { Fragment, useState } from 'react';
import { versionOf } from '../../core/individual';
import type { Individual } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { batchArchivePlan, preciousReasons } from '../../core/supply';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Check } from '../components/Check';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { useToast } from '../components/toast/useToast';
import {
  defaultRosterFilter,
  liveSelection,
  rosterGroups,
  rosterTags,
  selectBlockedReason,
  speciesCount,
  type RosterFilter,
} from './roster/roster';
import { RosterFilterBar } from './roster/RosterFilterBar';
import { RosterList, RosterRow } from './roster/RosterRow';
import { groupArchive, totalPoints } from './supply/supply-view';
import styles from './RosterPage.module.css';

/**
 * 花名册（09 文档第 4 节）：自己收藏里的全部个体，同种叠放、筛选排序，多选归档、一键归档重复。
 * 筛选、展开、勾选都只在内存里；履历表盖在花名册上（#/roster/:id），关掉回到这里。
 */
export function RosterPage() {
  const save = useGame((s) => s.save);
  const archive = useGame((s) => s.archive);
  /** 交换中（锁定）的个体（S23）：不能勾。 */
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const [filter, setFilter] = useState<RosterFilter>(defaultRosterFilter);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set<string>());
  const [picked, setPicked] = useState<string[]>([]);
  /** 打开的确认框：一键归档重复，或者归档所选。 */
  const [confirm, setConfirm] = useState<'batch' | 'selected' | null>(null);

  const collection = save.collection;
  const groups = rosterGroups(collection, filter);
  const selected = liveSelection(save, picked);
  const selectedItems = collection.filter((item) => selected.includes(item.uid));
  const plan = batchArchivePlan(save, locked);
  const confirmItems = confirm === 'batch' ? plan : selectedItems;
  const filtered = filter.query.trim() !== '' || filter.family !== 'all' || filter.rarity !== 'all';

  const toggleGroup = (creatureId: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(creatureId)) {
        next.delete(creatureId);
      } else {
        next.add(creatureId);
      }
      return next;
    });

  const togglePick = (uid: string, on: boolean) =>
    setPicked((prev) =>
      on ? [...liveSelection(save, prev), uid] : prev.filter((id) => id !== uid),
    );

  const doArchive = () => {
    const items = confirmItems;
    setConfirm(null);
    try {
      const gained = archive(
        items.map((item) => item.uid),
        locked,
      );
      setPicked([]);
      toast({ type: 'success', title: `归档了 ${items.length} 只`, text: `复用点 +${gained}` });
    } catch (error) {
      toast({
        type: 'error',
        title: '没有归档成',
        text: error instanceof Error ? error.message : '收藏刚刚有变化，请再看一下。',
      });
    }
  };

  const row = (item: Individual, sub: boolean, group?: { more: number; open: boolean }) => {
    const creature = findCreature(item.creatureId);
    const isPicked = selected.includes(item.uid);
    const reason = selectBlockedReason(save, selected, item.uid, locked);
    return (
      <RosterRow
        key={item.uid}
        item={item}
        sub={sub}
        className={isPicked ? styles.picked : undefined}
        tags={rosterTags(item.uid, save.team, save.defense, locked)}
        lead={
          <span className={styles.pick} title={reason ?? undefined}>
            <Check
              checked={isPicked}
              disabled={reason !== null}
              onChange={(on) => togglePick(item.uid, on)}
            >
              <span className={styles.srOnly}>
                选中 {creature.name} {versionOf(item.level, item.stage)}
              </span>
            </Check>
          </span>
        }
        stack={
          group === undefined
            ? undefined
            : { ...group, onToggle: () => toggleGroup(item.creatureId) }
        }
        actions={
          group !== undefined && (
            <a className={styles.detail} href={`#/roster/${item.creatureId}`}>
              履历 →
            </a>
          )
        }
      />
    );
  };

  return (
    <>
      <PageHead title="花名册" />

      <div className={styles.summary}>
        <p className={styles.count}>
          在职 <span className="num">{collection.length}</span> 只 ·{' '}
          <span className="num">{speciesCount(collection)}</span> 种
        </p>
        <Button disabled={plan.length === 0} onClick={() => setConfirm('batch')}>
          一键归档重复
          {plan.length > 0 && <span className="num"> · {plan.length}</span>}
        </Button>
      </div>
      <p className={styles.note}>
        归档换复用点，复用点在工作台的领用处兑换捕获块。每种至少留一只；出战、防守、交换中的不能归档；一键归档不碰闪光、升过阶和
        Lv.20 以上的。
      </p>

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
        <RosterList>
          {groups.map((group) => {
            const open = expanded.has(group.creatureId);
            const [best, ...rest] = group.items;
            return (
              <Fragment key={group.creatureId}>
                {row(best, false, { more: rest.length, open })}
                {open && rest.map((item) => row(item, true))}
              </Fragment>
            );
          })}
        </RosterList>
      )}

      {selected.length > 0 && (
        <div className={styles.bar} role="region" aria-label="已选的精灵">
          <span className={styles.barText}>
            已选 <span className="num">{selected.length}</span> 只 ·{' '}
            <span className="num">+{totalPoints(selectedItems)}</span> 复用点
          </span>
          <Button size="sm" onClick={() => setPicked([])}>
            清空
          </Button>
          <Button size="sm" variant="primary" onClick={() => setConfirm('selected')}>
            归档所选
          </Button>
        </div>
      )}

      <ArchiveConfirm
        open={confirm !== null}
        items={confirmItems}
        onClose={() => setConfirm(null)}
        onConfirm={doArchive}
      />
    </>
  );
}

/**
 * 归档的确认框（R33、R34）：按种类列出数量和复用点；珍贵个体（闪光、升过阶、Lv.20 以上）单独用红字列出。
 */
function ArchiveConfirm({
  open,
  items,
  onClose,
  onConfirm,
}: {
  open: boolean;
  items: Individual[];
  onClose: () => void;
  onConfirm: () => void;
}) {
  const groups = groupArchive(items);
  const precious = items
    .map((item) => ({ item, reasons: preciousReasons(item) }))
    .filter((entry) => entry.reasons.length > 0);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`归档这 ${items.length} 只？`}
      footer={
        <>
          <Button onClick={onClose}>再想想</Button>
          <Button variant="primary" disabled={items.length === 0} onClick={onConfirm}>
            归档
          </Button>
        </>
      }
    >
      <ul className={styles.planList}>
        {groups.map((group) => (
          <li key={group.creatureId}>
            <span>
              {group.name} <span className="num">×{group.count}</span>
            </span>
            <span className="num">+{group.points}</span>
          </li>
        ))}
      </ul>
      {precious.length > 0 && (
        <p className={styles.warn}>
          注意，其中有：
          {precious
            .map(
              ({ item, reasons }) =>
                `${findCreature(item.creatureId).name} ${versionOf(item.level, item.stage)}（${reasons.join('、')}）`,
            )
            .join('；')}
        </p>
      )}
      <p className={styles.planTotal}>
        一共 <span className="num">+{totalPoints(items)}</span> 复用点。归档后不能撤销。
      </p>
    </Modal>
  );
}
