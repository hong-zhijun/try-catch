import { useState } from 'react';
import { templateOf, titlesOf, type Ticket } from '../../../core/dispatch';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { FamilyLabel } from '../../components/FamilyLabel';
import { Modal } from '../../components/Modal';
import { RarityStamp } from '../../components/RarityStamp';
import { TitleChip } from '../../components/TitleChip';
import { useToast } from '../../components/toast/useToast';
import { PickDialog } from '../team/PickDialog';
import {
  chanceNow,
  dispatchCandidates,
  difficultyName,
  difficultyRarity,
  requirementMarks,
  rewardLine,
  slotsLine,
  startedTitle,
  traitsLine,
} from './dispatch-view';
import { RequirementList } from './RequirementList';
import styles from './AssignDialog.module.css';

export interface AssignDialogProps {
  ticket: Ticket;
  /** 取消、「×」、遮罩、Esc，以及派出去成功之后都走这里。 */
  onClose: () => void;
}

/**
 * 派人弹窗（11 文档 W35）：上面是工单、难度、时长和要求清单（每条随选人打勾或打叉）；中间是几个格子，
 * 点格子弹出选精灵弹窗（复用 PickDialog，候选名单按派遣的规则）；下面是成功率大字和奖励，「派出去」派满了才能点。
 */
export function AssignDialog({ ticket, onClose }: AssignDialogProps) {
  const save = useGame((s) => s.save);
  const startDispatch = useGame((s) => s.startDispatch);
  /** 交换中的个体（S23）：候选名单不列；派出去时 startDispatch 也会拦（核心的 dispatchBlockedReason）。 */
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  /** 每个格子上的个体 uid，没人的格子是 null；格子数就是工单要的人数。 */
  const [slots, setSlots] = useState<(string | null)[]>(() =>
    Array.from({ length: ticket.slots }, () => null),
  );
  /** 正在选哪一格；null 表示没有打开选精灵弹窗。 */
  const [picking, setPicking] = useState<number | null>(null);

  const picked = slots.filter((uid): uid is string => uid !== null);
  const members = picked.flatMap((uid) => save.collection.filter((item) => item.uid === uid));
  const full = picked.length === ticket.slots;
  const marks = requirementMarks(ticket.reqs, members);
  const chance = chanceNow(ticket, members);
  const name = templateOf(ticket).name;

  /** 派出去（W3、W4）：不能派时 store 返回原因，用 Toast 显示；派出去了就关弹窗。 */
  const submit = () => {
    const result = startDispatch(ticket.id, picked, locked);
    if (result !== null) {
      toast({ type: 'error', title: '派不出去', text: result.error });
      return;
    }
    toast({ type: 'success', title: startedTitle(ticket.difficulty) });
    onClose();
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={name}
        footer={
          <>
            <Button onClick={onClose}>取消</Button>
            <Button variant="primary" disabled={!full} onClick={submit}>
              派出去
            </Button>
          </>
        }
      >
        <div className={styles.top}>
          <RarityStamp
            rarity={difficultyRarity(ticket.difficulty)}
            text={difficultyName(ticket.difficulty)}
          />
          <span className={styles.slotsText}>{slotsLine(ticket)}</span>
        </div>

        <RequirementList reqs={ticket.reqs} marks={marks} />

        <ul className={styles.slots}>
          {slots.map((uid, index) => {
            const member = members.find((item) => item.uid === uid);
            return (
              <li key={index} className={styles.slot}>
                {member === undefined ? (
                  <Button className={styles.empty} onClick={() => setPicking(index)}>
                    ＋ 选一只
                  </Button>
                ) : (
                  <SlotMember member={member} onChange={() => setPicking(index)} />
                )}
              </li>
            );
          })}
        </ul>

        <div className={styles.foot}>
          <p className={styles.chance}>
            <span className={styles.chanceLabel}>成功率</span>
            <span className={styles.chanceNum}>{chance === null ? '—' : `${chance}%`}</span>
          </p>
          <p className={styles.reward}>{rewardLine(ticket.difficulty)}</p>
        </div>
      </Modal>

      {picking !== null && (
        <PickDialog
          title={`选一只去「${name}」`}
          candidates={dispatchCandidates(save, locked, picked)}
          note={(item) => <CandidateNote item={item} />}
          onPick={(uid) => {
            setSlots((prev) => prev.map((value, index) => (index === picking ? uid : value)));
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  );
}

/** 格子里有人的样子：小立绘、名字、等级和「换人」。 */
function SlotMember({ member, onChange }: { member: Individual; onChange: () => void }) {
  const creature = findCreature(member.creatureId);
  return (
    <>
      <span className={styles.art}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={member.shiny}
          stage={member.stage}
          scaleBySize={false}
        />
      </span>
      <span className={styles.memberName}>{creature.name}</span>
      <span className={styles.level}>Lv.{member.level}</span>
      <Button size="sm" onClick={onChange}>
        换人
      </Button>
    </>
  );
}

/**
 * 选精灵弹窗里每只名字下面的一行（W35）：等级、族群、个体特点和称号。
 */
function CandidateNote({ item }: { item: Individual }) {
  const creature = findCreature(item.creatureId);
  return (
    <>
      <span className="num">Lv.{item.level}</span>
      <FamilyLabel family={creature.family} />
      <span>{traitsLine(item.traits)}</span>
      {titlesOf(item).map((title) => (
        <TitleChip key={title.id} name={title.name} />
      ))}
    </>
  );
}
