import { useSession } from '../../../state/session-store';
import { DeskBlock } from './DeskBlock';
import styles from './DutyBlock.module.css';

/**
 * 工作台上的值班区块（v0.5）：本周次数、当前进度、最好成绩。
 * 数据来自同步响应的 duty 摘要；没有（刚登录还没轮询）时显示占位。
 */
export function DutyBlock({ className }: { className?: string }) {
  const duty = useSession((s) => s.duty);
  return (
    <DeskBlock
      className={className}
      title="值班室"
      href="#/duty"
      hint="打开 →"
      aside={duty === null ? undefined : `${duty.attemptsLeft} 次`}
    >
      {duty === null && <p className={styles.line}>—</p>}
      {duty !== null && duty.run !== null && (
        <p className={styles.line}>
          进行中：第 {duty.run.alertIndex + 1} 关
          <span className={styles.meta}>已过 {duty.run.cleared} 关</span>
        </p>
      )}
      {duty !== null && duty.run === null && duty.bestCleared !== null && (
        <p className={styles.line}>
          本周最好：过 {duty.bestCleared} 关
          {duty.attemptsLeft === 0 && <span className={styles.meta}>次数用完</span>}
        </p>
      )}
      {duty !== null && duty.run === null && duty.bestCleared === null && (
        <p className={styles.line}>
          {duty.attemptsLeft === 0 ? '本周次数用完了' : '本周还没开始'}
        </p>
      )}
    </DeskBlock>
  );
}
