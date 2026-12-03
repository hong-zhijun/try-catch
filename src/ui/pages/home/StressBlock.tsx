import { useSession } from '../../../state/session-store';
import { DeskBlock } from './DeskBlock';
import styles from './StressBlock.module.css';

/**
 * 工作台上的压测演练场区块（v0.6）：今日剩余次数、进行中波次/目标 QPS 或本周最高峰值 QPS。
 */
export function StressBlock({ className }: { className?: string }) {
  const stress = useSession((s) => s.stress);
  return (
    <DeskBlock
      className={className}
      title="压测演练场"
      href="#/stress"
      hint="打开 →"
      aside={stress === null ? undefined : `今日 ${stress.attemptsLeft} 次`}
    >
      {stress === null && <p className={styles.line}>—</p>}
      {stress !== null && stress.run !== null && (
        <p className={styles.line}>
          冲击 <b className={styles.qps}>{stress.run.nextQps.toLocaleString()} QPS</b>
          <span className={styles.meta}>已扛 {stress.run.waves} 波</span>
        </p>
      )}
      {stress !== null && stress.run === null && stress.bestQps !== null && (
        <p className={styles.line}>
          峰值 <b className={styles.qps}>{stress.bestQps.toLocaleString()} QPS</b>
          {stress.attemptsLeft === 0 && <span className={styles.meta}>今日用完</span>}
        </p>
      )}
      {stress !== null && stress.run === null && stress.bestQps === null && (
        <p className={styles.line}>
          {stress.attemptsLeft === 0 ? '今日次数用完了' : '今日待压测'}
        </p>
      )}
    </DeskBlock>
  );
}
