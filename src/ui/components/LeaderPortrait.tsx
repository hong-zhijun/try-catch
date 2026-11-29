import { useState } from 'react';
import { findGym, type GymId } from '../../data/gyms';
import { cx } from '../cx';
import { leaderInitial } from '../gym-view';
import styles from './LeaderPortrait.module.css';

export interface LeaderPortraitProps {
  gymId: GymId;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * 道馆馆主的立绘（G3，G22）：public/assets/npc/{道馆 id}.webp。缺图时是族群色圆底，中间写职位的第一个字。
 */
export function LeaderPortrait({ gymId, size = 'md' }: LeaderPortraitProps) {
  const gym = findGym(gymId);
  const src = `/assets/npc/${gymId}.webp`;
  // 记下失败的地址：换了馆主时重新试
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  return (
    <span className={cx(styles.portrait, styles[size])} role="img" aria-label={gym.leader}>
      {failed ? (
        <span className={cx(styles.fallback, styles[gym.family])} aria-hidden="true">
          {leaderInitial(gym.leader)}
        </span>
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
