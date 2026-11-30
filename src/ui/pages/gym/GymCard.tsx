import { tierState } from '../../../core/gym';
import type { SaveV10 } from '../../../core/save';
import { tierName, type GymDef, type GymTier } from '../../../data/gyms';
import { Button } from '../../components/Button';
import { Clip } from '../../components/Clip';
import { FamilyLabel } from '../../components/FamilyLabel';
import { GymBadge } from '../../components/GymBadge';
import { LeaderPortrait } from '../../components/LeaderPortrait';
import { ResultStamp } from '../../components/ResultStamp';
import { levelRangeText, lockReasonText } from '../../gym-view';
import styles from './GymCard.module.css';

const TIERS: readonly GymTier[] = [1, 2, 3];

export interface GymCardProps {
  gym: GymDef;
  save: SaveV10;
  /** 点了一轮的按钮：打开挑战确认。 */
  onPick: (tier: GymTier) => void;
}

/**
 * 馆主卡（G17）：左边馆主立绘，右边职位（大字）、主打族群、风格说明和徽章；下面三个按钮「一面」「二面」「终面」，
 * 每个下面写这一轮的等级范围，锁住的写原因，通过过的盖「已通过」章。整座道馆没开（CTO）时原因只写一行。
 */
export function GymCard({ gym, save, onPick }: GymCardProps) {
  const cleared = save.gym.cleared[gym.id];
  const rounds = TIERS.map((tier) => ({ tier, state: tierState(save, gym.id, tier) }));
  const gymLocked = rounds.every(({ state }) => state === 'locked-gym');

  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />
      <div className={styles.head}>
        <LeaderPortrait gymId={gym.id} size="md" />
        <div className={styles.info}>
          <h2 className={styles.leader}>{gym.leader}</h2>
          <FamilyLabel family={gym.family} />
          <p className={styles.style}>{gym.style}</p>
        </div>
        <GymBadge gymId={gym.id} tier={cleared} size="md" />
      </div>

      <div className={styles.tiers}>
        {rounds.map(({ tier, state }) => {
          const open = state === 'open' || state === 'cleared';
          const reason = gymLocked ? null : lockReasonText(state, gym, tier);
          return (
            <div key={tier} className={styles.tier}>
              <Button className={styles.button} disabled={!open} onClick={() => onPick(tier)}>
                {tierName(tier)}
              </Button>
              <span className={styles.range}>{levelRangeText(gym.tiers[tier])}</span>
              {reason !== null && <span className={styles.reason}>{reason}</span>}
              {state === 'cleared' && (
                <ResultStamp result="win" label="已通过" className={styles.passed} />
              )}
            </div>
          );
        })}
      </div>

      {gymLocked && <p className={styles.gate}>{lockReasonText('locked-gym', gym, 1)}</p>}
    </article>
  );
}
