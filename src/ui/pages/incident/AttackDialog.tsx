import { findIncidentBoss, incidentTitleOf } from '../../../core/incident';
import { versionOf } from '../../../core/individual';
import type { SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { teamMembers } from '../../../state/team';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { Modal } from '../../components/Modal';
import { memberMark } from './incident-hints';
import { bossLineText } from './incident-view';
import styles from './AttackDialog.module.css';

export interface AttackDialogProps {
  bossId: string;
  /** Boss 这次出战带的技能（标记队员怕不怕它的招）。 */
  bossSkills: readonly string[];
  save: SaveV10;
  attacksLeft: number;
  onClose: () => void;
  /** 点「出战」：上传存档、请服务器打一场由页面做。 */
  onConfirm: () => void;
}

/**
 * 出战确认：上面是这次的 Boss，下面是我方出战队伍（立绘、版本号，每只标出带着的克制技能、怕不怕它的招），
 * 旁边「调整队伍」去队伍页。主按钮写明用掉 1 次（还剩几次写在页面的出战按钮上）。服务器用云端存档里的出战队伍打，就是这里列出的这几只。
 */
export function AttackDialog({
  bossId,
  bossSkills,
  save,
  attacksLeft,
  onClose,
  onConfirm,
}: AttackDialogProps) {
  const boss = findIncidentBoss(bossId);
  const bossCreature = findCreature(boss.creatureId);
  const team = teamMembers(save);

  return (
    <Modal
      open
      onClose={onClose}
      title={`出战：${incidentTitleOf(bossId)}`}
      footer={
        <>
          <Button className={styles.cancel} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            className={styles.confirm}
            disabled={team.length === 0 || attacksLeft <= 0}
            onClick={onConfirm}
          >
            出战（用掉 1 次）
          </Button>
        </>
      }
    >
      <div className={styles.top}>
        <span className={styles.bossArt}>
          <CreatureArt
            id={boss.creatureId}
            size={bossCreature.size}
            state="normal"
            stage={boss.stage}
          />
        </span>
        <span className={styles.bossLine}>{bossLineText(bossId)}</span>
      </div>

      <section className={styles.block}>
        <div className={styles.subRow}>
          <h4 className={styles.sub}>我方出战</h4>
          <a className={styles.link} href="#/team">
            调整队伍
          </a>
        </div>
        {team.length === 0 ? (
          <p className={styles.empty}>出战队伍是空的</p>
        ) : (
          <ul className={styles.members}>
            {team.map((member) => {
              const creature = findCreature(member.creatureId);
              const individual = save.collection.find((item) => item.uid === member.uid);
              const mark = memberMark(
                { creatureId: member.creatureId, loadout: member.skills },
                bossCreature.family,
                bossSkills,
              );
              return (
                <li key={member.uid} className={styles.member}>
                  <span className={styles.art}>
                    <CreatureArt
                      id={creature.id}
                      size={creature.size}
                      state="normal"
                      shiny={individual?.shiny ?? false}
                      stage={member.stage}
                      scaleBySize={false}
                    />
                  </span>
                  <span className={styles.name}>{creature.name}</span>
                  <span className={styles.ver}>{versionOf(member.level, member.stage)}</span>
                  {mark.counterSkill !== null ? (
                    <span className={styles.good}>克制：{mark.counterSkill}</span>
                  ) : (
                    <span className={styles.plain}>没带克制技能</span>
                  )}
                  {mark.threatened && <span className={styles.bad}>怕它的招</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Modal>
  );
}
