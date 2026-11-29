import { canChallenge } from '../../../core/gym';
import { versionOf } from '../../../core/individual';
import { findCreature } from '../../../core/spawn';
import { findGym, tierName, type GymId, type GymTier } from '../../../data/gyms';
import { useGame } from '../../../state/game-store';
import { teamMembers } from '../../../state/team';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { LeaderPortrait } from '../../components/LeaderPortrait';
import { Modal } from '../../components/Modal';
import { firstClearText } from '../../gym-view';
import styles from './ChallengeDialog.module.css';

export interface ChallengeDialogProps {
  gymId: GymId;
  tier: GymTier;
  onClose: () => void;
  /** 点「挑战」：开打（扣次数、开战斗弹窗）由页面做。 */
  onChallenge: () => void;
}

/**
 * 挑战确认（G18）：馆主和开场台词、对方 3 只（立绘按阶段，版本号带阶段后缀）、我方出战队伍（可以去调整）、本轮奖励。
 * canChallenge 返回原因时主按钮不可用，原因写在按钮上方。
 */
export function ChallengeDialog({ gymId, tier, onClose, onChallenge }: ChallengeDialogProps) {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const gym = findGym(gymId);
  const def = gym.tiers[tier];
  const reason = canChallenge(save, gymId, tier, now);
  const team = teamMembers(save);

  return (
    <Modal
      open
      onClose={onClose}
      title={`${gym.leader} · ${tierName(tier)}`}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            className={styles.challenge}
            disabled={reason !== null}
            onClick={onChallenge}
          >
            挑战（用掉 1 次）
          </Button>
        </>
      }
    >
      <div className={styles.top}>
        <LeaderPortrait gymId={gymId} size="lg" />
        <p className={styles.bubble}>{gym.lines.intro}</p>
      </div>

      <section className={styles.block}>
        <h4 className={styles.sub}>对方阵容</h4>
        <ul className={styles.members}>
          {def.members.map((member, index) => {
            const creature = findCreature(member.creatureId);
            return (
              <li key={index} className={styles.member}>
                <span className={styles.art}>
                  <CreatureArt
                    id={creature.id}
                    size={creature.size}
                    state="normal"
                    stage={def.stage}
                    scaleBySize={false}
                  />
                </span>
                <span className={styles.name}>{creature.name}</span>
                <span className={styles.ver}>{versionOf(member.level, def.stage)}</span>
              </li>
            );
          })}
        </ul>
      </section>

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
              // 闪光在收藏里（队伍只存 uid）
              const shiny = save.collection.find((item) => item.uid === member.uid)?.shiny ?? false;
              return (
                <li key={member.uid} className={styles.member}>
                  <span className={styles.art}>
                    <CreatureArt
                      id={creature.id}
                      size={creature.size}
                      state="normal"
                      shiny={shiny}
                      stage={member.stage}
                      scaleBySize={false}
                    />
                  </span>
                  <span className={styles.name}>{creature.name}</span>
                  <span className={styles.ver}>{versionOf(member.level, member.stage)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>奖励</h4>
        <ul className={styles.rewards}>
          <li>
            通过 <span className="num">+{def.reward}</span> 复用点
          </li>
          <li>{firstClearText(gym, tier, save.gym.cleared[gymId])}</li>
        </ul>
      </section>

      {reason !== null && <p className={styles.reason}>{reason}</p>}
    </Modal>
  );
}
