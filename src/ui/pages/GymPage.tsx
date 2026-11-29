import { lazy, Suspense, useState } from 'react';
import type { WildSpec } from '../../core/battle';
import { gymUsage } from '../../core/gym';
import { gyms, type GymId, type GymTier } from '../../data/gyms';
import { useGame } from '../../state/game-store';
import { PageHead } from '../components/PageHead';
import { useToast } from '../components/toast/useToast';
import { resetText, usageText } from '../gym-view';
import { ChallengeDialog } from './gym/ChallengeDialog';
import { GymCard } from './gym/GymCard';
import styles from './GymPage.module.css';

/** 战斗弹窗要用 Phaser，动态加载，不进首屏的 JS（同遭遇页）。 */
const GymBattleDialog = lazy(() =>
  import('./gym/GymBattleDialog').then((module) => ({ default: module.GymBattleDialog })),
);

/** 挑战确认打开着的是哪一轮。 */
interface Picked {
  gymId: GymId;
  tier: GymTier;
}

/** 战斗弹窗开着的是哪一轮，馆主的 3 只是开打时生成的。 */
interface Battling extends Picked {
  opponents: WildSpec[];
}

/**
 * 道馆（G16、G17）：整页，和楼层、图鉴、花名册同级。顶上一行次数（用完写明什么时候恢复），下面五张馆主卡，
 * 电脑两列、手机一列。点一轮的按钮打开挑战确认；确认后扣一次次数、开战斗弹窗（G18、G19）。
 */
export function GymPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const beginGym = useGame((s) => s.beginGym);
  const toast = useToast();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [battling, setBattling] = useState<Battling | null>(null);

  const usage = gymUsage(save, now);
  const reset = resetText(usage, now);

  /** 挑战：开打（扣次数、写日志）。不能开打时 Toast 提示，确认框不动。 */
  const challenge = (gymId: GymId, tier: GymTier) => {
    const started = beginGym(gymId, tier);
    if ('error' in started) {
      toast({ type: 'error', title: '没能开始挑战', text: started.error });
      return;
    }
    setPicked(null);
    setBattling({ gymId, tier, opponents: started.opponents });
  };

  return (
    <section className={styles.page} aria-label="道馆">
      <PageHead title="道馆" />

      <p className={styles.usage}>
        {usageText(usage)}
        {reset !== null && <span className={styles.reset}> · {reset}</span>}
      </p>

      <ul className={styles.grid}>
        {gyms.map((gym) => (
          <li key={gym.id}>
            <GymCard gym={gym} save={save} onPick={(tier) => setPicked({ gymId: gym.id, tier })} />
          </li>
        ))}
      </ul>

      {picked !== null && (
        <ChallengeDialog
          gymId={picked.gymId}
          tier={picked.tier}
          onClose={() => setPicked(null)}
          onChallenge={() => challenge(picked.gymId, picked.tier)}
        />
      )}

      {battling !== null && (
        <Suspense fallback={null}>
          <GymBattleDialog
            gymId={battling.gymId}
            tier={battling.tier}
            opponents={battling.opponents}
            onClose={() => setBattling(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
