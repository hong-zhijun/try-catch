import { useState } from 'react';
import { findGym, type GymClear, type GymId } from '../../data/gyms';
import { cx } from '../cx';
import { medalTitle } from '../gym-view';
import styles from './GymBadge.module.css';

export interface GymBadgeProps {
  gymId: GymId;
  /** 徽章等级，也就是已经通过到第几轮：0 灰色剪影，1 铜，2 银，3 金（G11）。 */
  tier: GymClear;
  size?: 'sm' | 'md' | 'lg';
}

/** 各等级的外观类：铜、银、金是描边和淡色底，0 是灰色剪影。颜色在 theme 里。 */
const TONE: Record<GymClear, string> = {
  0: styles.none,
  1: styles.bronze,
  2: styles.silver,
  3: styles.gold,
};

/**
 * 道馆徽章（G3，G11）：徽章图外面一圈对应颜色的描边和淡色圆底；没有得到的是灰色剪影。
 * 缺图时显示族群色圆形（G3 的缺图规则）。title 写「测试 · 银（二面）」这种。
 */
export function GymBadge({ gymId, tier, size = 'md' }: GymBadgeProps) {
  const gym = findGym(gymId);
  const src = `/assets/badges/${gymId}.webp`;
  // 记下失败的地址：换了道馆时重新试
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  const title = medalTitle(gym, tier);

  return (
    <span
      className={cx(styles.medal, styles[size], TONE[tier])}
      title={title}
      role="img"
      aria-label={title}
    >
      {failed ? (
        <span className={cx(styles.fallback, styles[gym.family])} aria-hidden="true" />
      ) : (
        <img
          className={styles.art}
          src={src}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
}
