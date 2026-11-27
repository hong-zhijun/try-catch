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
import { StageStamp } from '../components/StageStamp';
import { cx } from '../cx';
import { LoadoutDialog } from './team/LoadoutDialog';
import styles from './TeamPage.module.css';

/**
 * 队伍页（B4，档案室风格：白纸卡片、表格线）。上面是出战名单（最多 3 只，第一只先上场），
 * 下面是待命人员。顺序、上下阵、换技能都交给 store 的 setTeam / setLoadout；
 * 界面上不能做的操作（超出上限、只剩一只时下阵等）直接禁用。
 */
export function TeamPage() {
  const collection = useGame((s) => s.save.collection);
  const team = useGame((s) => s.save.team);
  const setTeam = useGame((s) => s.setTeam);
  const setLoadout = useGame((s) => s.setLoadout);
  /** 正在换技能的个体 uid；null 表示没有打开弹窗。 */
  const [editingUid, setEditingUid] = useState<string | null>(null);

  const byUid = new Map(collection.map((item) => [item.uid, item] as const));
  const full = team.length >= TEAM_SIZE;
  const standby = collection
    .filter((item) => !team.includes(item.uid))
    .sort((a, b) => b.level - a.level || a.caughtAt - b.caughtAt);
  const editing = collection.find((item) => item.uid === editingUid);

  /** 把第 index 只和它前面（delta 为 -1）或后面（delta 为 1）的一只对调。 */
  const swap = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= team.length) {
      return;
    }
    const next = [...team];
    [next[index], next[target]] = [next[target], next[index]];
    setTeam(next);
  };

  return (
    <section className={styles.page} aria-labelledby="team-title">
      <h2 id="team-title" className={styles.title}>
        出战名单
      </h2>
      <p className={styles.lead}>
        最多 {TEAM_SIZE} 只，第一只先上场。遭遇时点「战斗」派上场的就是这几只。
      </p>

      <div className={styles.slots}>
        {Array.from({ length: TEAM_SIZE }, (_, index) => {
          const uid: string | undefined = team[index];
          const item = uid === undefined ? undefined : byUid.get(uid);
          if (item === undefined) {
            return (
              <article key={`empty-${index}`} className={cx(styles.slot, styles.slotEmpty)}>
                <p className={styles.emptyText}>空位</p>
              </article>
            );
          }
          return (
            <MemberSlot
              key={item.uid}
              item={item}
              index={index}
              count={team.length}
              canBench={team.length > 1}
              onMove={(delta) => swap(index, delta)}
              onBench={() => setTeam(team.filter((other) => other !== item.uid))}
              onEdit={() => setEditingUid(item.uid)}
            />
          );
        })}
      </div>

      <h3 className={styles.cap}>待命人员 · {standby.length} 只</h3>
      {standby.length === 0 ? (
        <p className={styles.noStandby}>没有待命的精灵</p>
      ) : (
        <ul className={styles.standby}>
          {standby.map((item) => {
            const creature = findCreature(item.creatureId);
            return (
              <li key={item.uid} className={styles.row}>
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
                    #{creature.id} · {versionOf(item.level, item.stage)}
                  </div>
                </div>
                <Button size="sm" disabled={full} onClick={() => setTeam([...team, item.uid])}>
                  上阵
                </Button>
              </li>
            );
          })}
        </ul>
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

interface MemberSlotProps {
  item: Individual;
  /** 在队伍里的位置，0 是第一只。 */
  index: number;
  count: number;
  /** 下阵：队伍只剩 1 只时不可用（队伍至少要有 1 只）。 */
  canBench: boolean;
  onMove: (delta: -1 | 1) => void;
  onBench: () => void;
  onEdit: () => void;
}

/** 出战名单里的一只：立绘、名字、编号和版本号、族群、经验条、出战技能，以及几个操作。 */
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
                    {skill.power === 0 ? '回复' : `威力 ${skill.power} · 命中 ${skill.accuracy}`}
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
