import { versionOf } from '../../../core/individual';
import { findCreature } from '../../../core/spawn';
import type { StageId } from '../../../data/types';
import { HpBar } from '../../components/HpBar';
import { Modal } from '../../components/Modal';
import { cx } from '../../cx';
import styles from './SwitchDialog.module.css';

export interface SwitchMember {
  /** 在队伍里的下标。 */
  index: number;
  creatureId: string;
  level: number;
  /** 发布阶段（B5）：版本号带后缀。 */
  stage: StageId;
  hp: number;
  max: number;
  /** 是不是在场的那只。 */
  active: boolean;
  /** 能不能选：不在场，并且没倒下。 */
  selectable: boolean;
}

export interface SwitchDialogProps {
  open: boolean;
  members: readonly SwitchMember[];
  /** 关闭（「×」、遮罩、Esc）。需要换人时由调用方忽略。 */
  onClose: () => void;
  onPick: (index: number) => void;
}

/** 换人弹窗（B3）：普通弹出层，标题「派谁上场？」，列出队伍里每只的名称、版本号和体力条。 */
export function SwitchDialog({ open, members, onClose, onPick }: SwitchDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title="派谁上场？">
      <ul className={styles.list}>
        {members.map((member) => {
          const creature = findCreature(member.creatureId);
          return (
            <li key={member.index}>
              <button
                type="button"
                className={cx(styles.row, !member.selectable && styles.locked)}
                disabled={!member.selectable}
                onClick={() => onPick(member.index)}
              >
                <span className={styles.head}>
                  <span className={styles.name}>{creature.name}</span>
                  <span className={cx('num', styles.no)}>
                    #{creature.id} · {versionOf(member.level, member.stage)}
                  </span>
                  {member.hp <= 0 ? (
                    <span className={styles.down}>倒下</span>
                  ) : (
                    member.active && <span className={styles.tag}>在场</span>
                  )}
                </span>
                <HpBar hp={member.hp} max={member.max} />
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
