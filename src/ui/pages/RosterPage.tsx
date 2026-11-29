import { Fragment, useState } from 'react';
import { versionOf } from '../../core/individual';
import type { Individual } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { batchArchivePlan, preciousReasons } from '../../core/supply';
import { families } from '../../data/families';
import { rarities } from '../../data/rarities';
import type { FamilyId, RarityId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Check } from '../components/Check';
import { CreatureArt } from '../components/CreatureArt';
import { FamilyLabel } from '../components/FamilyLabel';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { StageStamp } from '../components/StageStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { FAMILY_IDS } from './dex/filters';
import {
  defaultRosterFilter,
  liveSelection,
  rosterGroups,
  selectBlockedReason,
  sortLabels,
  speciesCount,
  type RosterFilter,
  type RosterSort,
} from './roster/roster';
import { groupArchive, totalPoints } from './supply/supply-view';
import styles from './RosterPage.module.css';

const RARITY_IDS = Object.keys(rarities) as RarityId[];
const SORT_IDS = Object.keys(sortLabels) as RosterSort[];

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
      <li
        key={item.uid}
        className={cx(styles.row, sub && styles.rowSub, isPicked && styles.picked)}
      >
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
          <Tags item={item} team={save.team} defense={save.defense} locked={locked} />
        </div>
        <div className={styles.btns}>
          {group !== undefined && group.more > 0 && (
            <Button
              size="sm"
              aria-expanded={group.open}
              aria-label={group.open ? '收起' : `展开另外 ${group.more} 只`}
              onClick={() => toggleGroup(item.creatureId)}
            >
              <span className="num">×{group.more + 1}</span>
            </Button>
          )}
          {group !== undefined && (
            <a className={styles.detail} href={`#/roster/${item.creatureId}`}>
              履历 →
            </a>
          )}
        </div>
      </li>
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

      <FilterBar value={filter} onChange={setFilter} />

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
        <ul className={styles.list}>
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
        </ul>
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

/** 每只的小标签（R32）：出战、防守、交换中。 */
function Tags({
  item,
  team,
  defense,
  locked,
}: {
  item: Individual;
  team: readonly string[];
  defense: readonly string[];
  locked: readonly string[];
}) {
  const tags: string[] = [];
  if (team.includes(item.uid)) {
    tags.push('出战');
  }
  if (defense.includes(item.uid)) {
    tags.push('防守');
  }
  if (locked.includes(item.uid)) {
    tags.push('交换中');
  }
  if (tags.length === 0) {
    return null;
  }
  return (
    <div className={styles.tags}>
      {tags.map((tag) => (
        <span key={tag} className={styles.tag}>
          {tag}
        </span>
      ))}
    </div>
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

/**
 * 筛选条（R31）：搜索框；族群在电脑端是五个族群标签，手机端是下拉框（同队伍弹窗的待命人员）；稀有度、排序是下拉框。
 */
function FilterBar({
  value,
  onChange,
}: {
  value: RosterFilter;
  onChange: (next: RosterFilter) => void;
}) {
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
    </div>
  );
}
