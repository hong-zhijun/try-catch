import { Fragment, useState } from 'react';
import { versionOf } from '../../core/individual';
import type { Individual } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { levelCapOf } from '../../core/stage';
import { expToNext, findSkill } from '../../core/stats';
import { TEAM_SIZE } from '../../core/team';
import { battleConfig } from '../../data/battle-config';
import { families } from '../../data/families';
import type { CreatureDef, FamilyId, SkillDef } from '../../data/types';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { ExpBar } from '../components/ExpBar';
import { FamilyDot } from '../components/FamilyDot';
import { FamilyLabel } from '../components/FamilyLabel';
import { StageStamp } from '../components/StageStamp';
import { cx } from '../cx';
import { skillMetaText } from '../skill-meta';
import { FAMILY_IDS } from './dex/filters';
import { LoadoutDialog } from './team/LoadoutDialog';
import {
  defaultStandbyFilter,
  standbyCount,
  standbyGroups,
  type StandbyFilter,
} from './team/standby';
import styles from './TeamPage.module.css';

/** 页签：出战队伍，或者防守队（C3，4.6）。 */
type RosterTab = 'team' | 'defense';

/**
 * 队伍页（B4，档案室风格：白纸卡片、表格线）。上面两个页签：出战队伍（最多 3 只，第一只先上场）和防守队（C3，
 * 同事挑战你时由 AI 代打）。两个页签用同一套名单组件，只是列表和保存函数不同。
 * 顺序、上下阵、换技能都交给 store 的 setTeam / setDefense / setLoadout；界面上不能做的操作（超出上限、
 * 出战队伍只剩一只时下阵等）直接禁用。
 */
export function TeamPage() {
  const collection = useGame((s) => s.save.collection);
  const team = useGame((s) => s.save.team);
  const defense = useGame((s) => s.save.defense);
  const setTeam = useGame((s) => s.setTeam);
  const setDefense = useGame((s) => s.setDefense);
  const setLoadout = useGame((s) => s.setLoadout);
  const [tab, setTab] = useState<RosterTab>('team');
  /** 正在换技能的个体 uid；null 表示没有打开弹窗。 */
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const editing = collection.find((item) => item.uid === editingUid);

  return (
    <section className={styles.page} aria-label="队伍">
      <div className={styles.tabs} role="group" aria-label="队伍页签">
        <Button
          size="sm"
          variant={tab === 'team' ? 'primary' : 'default'}
          aria-pressed={tab === 'team'}
          onClick={() => setTab('team')}
        >
          出战队伍
        </Button>
        <Button
          size="sm"
          variant={tab === 'defense' ? 'primary' : 'default'}
          aria-pressed={tab === 'defense'}
          onClick={() => setTab('defense')}
        >
          防守队
        </Button>
      </div>

      {tab === 'team' ? (
        <Roster
          key={tab}
          title="出战名单"
          collection={collection}
          list={team}
          minSize={1}
          onSave={setTeam}
          onEdit={setEditingUid}
        />
      ) : (
        <Roster
          key={tab}
          // TODO(规则待定): 文档 6 节写的标题是「防守名单」，原来代码里是「防守队」（和切换按钮重名）；照文档写。
          title="防守名单"
          emptyNote="防守队空着，同事挑战不了你"
          collection={collection}
          list={defense}
          minSize={0}
          onSave={setDefense}
          onEdit={setEditingUid}
        />
      )}

      {editing !== undefined && (
        <LoadoutDialog
          key={editing.uid}
          individual={editing}
          onClose={() => setEditingUid(null)}
          onSave={(skills) => {
            setLoadout(editing.uid, skills);
            setEditingUid(null);
          }}
        />
      )}
    </section>
  );
}

interface RosterProps {
  title: string;
  /** 名单为空时标题下面的一行状态（防守队用）；不填就不显示。 */
  emptyNote?: string;
  collection: Individual[];
  /** 名单（uid，有顺序）。 */
  list: string[];
  /** 至少要有几只：出战队伍是 1（下阵时不能把最后一只放下），防守队是 0。 */
  minSize: number;
  onSave: (uids: string[]) => void;
  onEdit: (uid: string) => void;
}

/** 一份名单：上面是名单里的格子（最多 TEAM_SIZE 只），下面是待命人员。出战队伍和防守队共用。 */
function Roster({ title, emptyNote, collection, list, minSize, onSave, onEdit }: RosterProps) {
  const byUid = new Map(collection.map((item) => [item.uid, item] as const));
  const full = list.length >= TEAM_SIZE;
  // 待命人员的筛选和展开状态只属于这份名单（U2）：切页签时 key 变了，组件重建，状态回到默认
  const [filter, setFilter] = useState<StandbyFilter>(defaultStandbyFilter);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set<string>());
  const total = standbyCount(collection, list);
  const groups = standbyGroups(collection, list, filter);

  /** 把第 index 只和它前面（delta 为 -1）或后面（delta 为 1）的一只对调。 */
  const swap = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) {
      return;
    }
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    onSave(next);
  };

  /** 展开 / 收起同种的其余几只（按 creatureId 记）。 */
  const toggle = (creatureId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(creatureId)) {
        next.delete(creatureId);
      } else {
        next.add(creatureId);
      }
      return next;
    });
  };

  return (
    <>
      {/* 区块小标题（弹窗的标题已经是「队伍」，这里不再用大标题） */}
      <h4 className={styles.title}>{title}</h4>
      {emptyNote !== undefined && list.length === 0 && (
        <p className={styles.lead}>{emptyNote}</p>
      )}

      <div className={styles.slots}>
        {Array.from({ length: TEAM_SIZE }, (_, index) => {
          const uid: string | undefined = list[index];
          const item = uid === undefined ? undefined : byUid.get(uid);
          if (item === undefined) {
            return (
              <article key={`empty-${index}`} className={cx(styles.slot, styles.slotEmpty)}>
                <span className={cx('num', styles.order)} aria-hidden="true">
                  {index + 1}
                </span>
                <p className={styles.emptyText}>空位</p>
              </article>
            );
          }
          return (
            <MemberSlot
              key={item.uid}
              item={item}
              index={index}
              count={list.length}
              canBench={list.length > minSize}
              onMove={(delta) => swap(index, delta)}
              onBench={() => onSave(list.filter((other) => other !== item.uid))}
              onEdit={() => onEdit(item.uid)}
            />
          );
        })}
      </div>

      <h4 className={styles.cap}>
        待命人员 · {total} 只
        {/* 09 R29：归档、看全部精灵去花名册 */}
        <a className={styles.capLink} href="#/roster">
          去花名册管理 →
        </a>
      </h4>
      {total === 0 ? (
        <p className={styles.noStandby}>没有待命的精灵</p>
      ) : (
        <>
          <StandbyFilterBar value={filter} onChange={setFilter} />
          {groups.length === 0 ? (
            <div className={styles.noMatch}>
              <p className={styles.noStandby}>没有符合条件的待命精灵</p>
              <Button size="sm" onClick={() => setFilter(defaultStandbyFilter())}>
                清空筛选
              </Button>
            </div>
          ) : (
            <ul className={styles.standby}>
              {groups.map((group) => {
                const open = expanded.has(group.creatureId);
                return (
                  <Fragment key={group.creatureId}>
                    <StandbyRow
                      item={group.best}
                      full={full}
                      onAdd={() => onSave([...list, group.best.uid])}
                      stack={
                        group.rest.length === 0
                          ? undefined
                          : {
                              rest: group.rest.length,
                              open,
                              onToggle: () => toggle(group.creatureId),
                            }
                      }
                    />
                    {open &&
                      group.rest.map((item) => (
                        <StandbyRow
                          key={item.uid}
                          item={item}
                          sub
                          full={full}
                          onAdd={() => onSave([...list, item.uid])}
                        />
                      ))}
                  </Fragment>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}

interface StandbyFilterBarProps {
  value: StandbyFilter;
  onChange: (next: StandbyFilter) => void;
}

/**
 * 待命人员的筛选条（U2 2.2）：搜索框；族群在电脑端是五个族群标签（和图鉴检索栏一样），手机端是一个下拉框。
 * 两套都渲染，由 CSS 媒体查询各藏一套，共用同一个 value。
 */
function StandbyFilterBar({ value, onChange }: StandbyFilterBarProps) {
  /** 点一个族群：正是它就回到全部，否则只看它。 */
  const pickFamily = (id: FamilyId) =>
    onChange({ ...value, family: value.family === id ? 'all' : id });

  return (
    <div className={styles.filterBar}>
      <input
        type="search"
        className={styles.search}
        aria-label="搜索待命精灵"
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
      <span className={styles.select}>
        <select
          aria-label="族群"
          className={styles.native}
          value={value.family}
          onChange={(event) => {
            const picked = FAMILY_IDS.find((id) => id === event.currentTarget.value);
            onChange({ ...value, family: picked ?? 'all' });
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
    </div>
  );
}

interface StandbyRowProps {
  item: Individual;
  /** 展开出来的附属行：缩进、底色不同，没有 ×N 按钮。 */
  sub?: boolean;
  full: boolean;
  onAdd: () => void;
  /** 同种还有别的个体时才有：rest 是其余几只的数量，open 表示已展开。 */
  stack?: { rest: number; open: boolean; onToggle: () => void };
}

/** 待命人员的一行：缩略图、名字、编号和版本号；右边是 ×N（同种有多只时）和「上阵」。 */
function StandbyRow({ item, sub = false, full, onAdd, stack }: StandbyRowProps) {
  const creature = findCreature(item.creatureId);
  return (
    <li className={cx(styles.row, sub && styles.rowSub)}>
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
      <div className={styles.rowInfo}>
        <div className={styles.nm}>{creature.name}</div>
        <div className={cx('num', styles.no)}>
          #{creature.id} · <span className={styles.ver}>{versionOf(item.level, item.stage)}</span>
        </div>
      </div>
      <div className={styles.rowBtns}>
        {stack !== undefined && (
          <Button
            size="sm"
            aria-expanded={stack.open}
            aria-label={stack.open ? '收起' : `展开另外 ${stack.rest} 只`}
            onClick={stack.onToggle}
          >
            <span className="num">×{stack.rest + 1}</span>
          </Button>
        )}
        <Button size="sm" disabled={full} onClick={onAdd}>
          上阵
        </Button>
      </div>
    </li>
  );
}

interface MemberSlotProps {
  item: Individual;
  /** 在名单里的位置，0 是第一只。 */
  index: number;
  count: number;
  /** 下阵：名单已经到了最少人数时不可用（出战队伍至少要有 1 只）。 */
  canBench: boolean;
  onMove: (delta: -1 | 1) => void;
  onBench: () => void;
  onEdit: () => void;
}

/** 名单里的一只：立绘、名字、编号和版本号、族群、经验条、出战技能，以及几个操作。 */
function MemberSlot({ item, index, count, canBench, onMove, onBench, onEdit }: MemberSlotProps) {
  const creature: CreatureDef = findCreature(item.creatureId);
  // 出战技能固定画 loadoutSize 行，没有的那几行是空的
  const skills: (SkillDef | undefined)[] = Array.from(
    { length: battleConfig.loadoutSize },
    (_, i) => {
      const id: string | undefined = item.loadout[i];
      return id === undefined ? undefined : findSkill(id);
    },
  );

  return (
    <article className={styles.slot}>
      <Clip className={styles.clip} />
      {/* 出场顺序：1 号先上场 */}
      <span className={cx('num', styles.order)} title={index === 0 ? '先上场' : undefined}>
        {index + 1}
      </span>
      <div className={styles.art}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={item.shiny}
          stage={item.stage}
        />
      </div>
      <div className={styles.nm}>
        {creature.name}
        <span className={cx('num', styles.no)}>
          #{creature.id} · {versionOf(item.level, item.stage)}
        </span>
      </div>
      <div className={styles.tags}>
        <FamilyLabel family={creature.family} />
        <StageStamp stage={item.stage} />
      </div>
      {/* 经验条按阶段上限算：到上限显示 MAX（B5） */}
      <ExpBar exp={item.exp} need={expToNext(item.level, levelCapOf(item))} />
      <table className={styles.skills}>
        <tbody>
          {skills.map((skill, i) => (
            <tr key={i}>
              {skill === undefined ? (
                <td colSpan={3} className={styles.none}>
                  —
                </td>
              ) : (
                <>
                  <td className={styles.dotCell}>
                    <FamilyDot family={skill.family} />
                  </td>
                  <td className={styles.skillName}>{skill.name}</td>
                  <td className={cx('num', styles.meta)}>
                    {skillMetaText(skill)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.acts}>
        <Button
          size="sm"
          aria-label="上移"
          title="上移"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          ↑
        </Button>
        <Button
          size="sm"
          aria-label="下移"
          title="下移"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          ↓
        </Button>
        <Button size="sm" disabled={!canBench} onClick={onBench}>
          下阵
        </Button>
        <Button size="sm" onClick={onEdit}>
          换技能
        </Button>
      </div>
    </article>
  );
}
