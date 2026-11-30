import type { GymReport } from '../../../core/gym';
import { bundleText } from '../../../core/supply';
import { badgeName, findGym, tierName, type GymId, type GymTier } from '../../../data/gyms';
import { Button } from '../../components/Button';
import { GymBadge } from '../../components/GymBadge';
import { LeaderPortrait } from '../../components/LeaderPortrait';
import { Modal } from '../../components/Modal';
import { ResultStamp } from '../../components/ResultStamp';
import styles from './GymResultDialog.module.css';

export interface GymResultDialogProps {
  gymId: GymId;
  tier: GymTier;
  report: GymReport;
  /** 「回道馆」、「×」、遮罩、Esc：都是回道馆（连同下面的战斗弹窗一起关）。 */
  onClose: () => void;
}

/**
 * 道馆结算（G20）：战斗结束后叠在战斗弹窗上面的普通弹出层，排法照挑战确认弹窗：
 * 上面馆主和结束台词，中间盖章，下面奖励（复用点、首通奖励、徽章升级时的新徽章）。
 */
export function GymResultDialog({ gymId, tier, report, onClose }: GymResultDialogProps) {
  const gym = findGym(gymId);
  const won = report.won;
  return (
    <Modal
      open
      onClose={onClose}
      title={`${gym.leader} · ${tierName(tier)}`}
      footer={
        <Button variant="primary" onClick={onClose}>
          回道馆
        </Button>
      }
    >
      <div className={styles.top}>
        <LeaderPortrait gymId={gymId} size="lg" />
        <p className={styles.bubble}>{won ? gym.lines.win : gym.lines.lose}</p>
      </div>

      <div className={styles.verdict}>
        <ResultStamp result={won ? 'win' : 'lose'} size="mid" label={won ? '已通过' : '没过'} />
      </div>

      <section className={styles.block}>
        <h4 className={styles.sub}>奖励</h4>
        {won ? (
          <ul className={styles.rewards}>
            <li>
              复用点 <span className="num">+{report.points}</span>
            </li>
            {report.firstClear !== null && <li>首通奖励：{bundleText(report.firstClear)}</li>}
          </ul>
        ) : (
          <p className={styles.muted}>没有复用点，这次的次数已经用掉了。</p>
        )}
      </section>

      {/* TODO(规则待定): 二面、终面升级徽章时的文案沿用「拿到了 X 的 Y徽章」，文档只给了第一次拿到铜徽章的写法。 */}
      {report.badgeUpgraded && (
        <section className={styles.block}>
          <h4 className={styles.sub}>新徽章</h4>
          <div className={styles.medal}>
            <GymBadge gymId={gymId} tier={report.badge} size="lg" />
            <p className={styles.medalText}>
              拿到了 {gym.leader} 的{badgeName(report.badge)}徽章
            </p>
          </div>
        </section>
      )}
    </Modal>
  );
}
