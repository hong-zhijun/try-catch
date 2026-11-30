import { useState } from 'react';
import { versionOf } from '../../core/individual';
import type { Individual } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { levelCapOf } from '../../core/stage';
import { expToNext, findSkill } from '../../core/stats';
import { TEAM_SIZE } from '../../core/team';
import { battleConfig } from '../../data/battle-config';
import type { CreatureDef, SkillDef } from '../../data/types';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { ExpBar } from '../components/ExpBar';
import { FamilyDot } from '../components/FamilyDot';
import { FamilyLabel } from '../components/FamilyLabel';
import { SkillIcon } from '../components/SkillIcon';
import { StageStamp } from '../components/StageStamp';
import { cx } from '../cx';
import { skillMetaText } from '../skill-meta';
import { LoadoutDialog } from './team/LoadoutDialog';
import { PickDialog } from './team/PickDialog';
import { pickCandidates, placeInList } from './team/pick';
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
          pickLabel="出战"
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
          pickLabel="防守"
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
  /** 选精灵弹窗标题里的名单名：「选一只上出战」「选一只上防守」。 */
  pickLabel: string;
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
function Roster({
  title,
  pickLabel,
  emptyNote,
  collection,
  list,
  minSize,
  onSave,
  onEdit,
}: RosterProps) {
  const save = useGame((s) => s.save);
  const byUid = new Map(collection.map((item) => [item.uid, item] as const));
  /** 正在给第几个格子选人（09 R36）；null 表示没有打开选精灵弹窗。空格子统一记成名单长度（补到队尾）。 */
  const [picking, setPicking] = useState<number | null>(null);
  const pickingItem = picking === null ? undefined : byUid.get(list[picking] ?? '');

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

  return (
    <>
      {/* 区块小标题（弹窗的标题已经是「队伍」，这里不再用大标题） */}
      <h4 className={styles.title}>{title}</h4>
      {emptyNote !== undefined && list.length === 0 && <p className={styles.lead}>{emptyNote}</p>}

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
                {/* 09 R36：空格子点了弹出选精灵弹窗，选好的补到队尾 */}
                <button
                  type="button"
                  className={styles.addSlot}
                  onClick={() => setPicking(list.length)}
                >
                  ＋ 选一只
                </button>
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
              onSwap={() => setPicking(index)}
            />
          );
        })}
      </div>

      {picking !== null && (
        <PickDialog
          title={
            pickingItem === undefined
              ? `选一只上${pickLabel}`
              : `换下 ${findCreature(pickingItem.creatureId).name}`
          }
          candidates={pickCandidates(save, list)}
          onClose={() => setPicking(null)}
          onPick={(uid) => {
            onSave(placeInList(list, picking, uid));
            setPicking(null);
          }}
        />
      )}
    </>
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
  /** 换人（09 R36）：弹出选精灵弹窗，选好的原位替换。 */
  onSwap: () => void;
}

/** 名单里的一只：立绘、名字、编号和版本号、族群、经验条、出战技能，以及几个操作。 */
function MemberSlot({
  item,
  index,
  count,
  canBench,
  onMove,
  onBench,
  onEdit,
  onSwap,
}: MemberSlotProps) {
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
                  <td className={styles.skillName}>
                    <span className={styles.skillTitle}>
                      <SkillIcon skill={skill} />
                      {skill.name}
                    </span>
                  </td>
                  <td className={cx('num', styles.meta)}>{skillMetaText(skill)}</td>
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
        <Button size="sm" onClick={onSwap}>
          换人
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
