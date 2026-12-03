import { useEffect } from 'react';
import {
  activeBountyOrders,
  bisectRemaining,
  claimableOrderCount,
  ensureBountyBoard,
  isFreeBisectAvailable,
} from '../../../core/bounty';
import type { SaveV10 } from '../../../core/save';
import { gameDay } from '../../../core/supply';
import { bountyConfig } from '../../../data/bounty-config';
import { useGame } from '../../../state/game-store';
import { DeskBlock } from './DeskBlock';
import styles from './BountyBlock.module.css';

export interface BountyBlockProps {
  save?: SaveV10;
  now?: number;
  className?: string;
}

/**
 * 工作台的「悬赏令」区块：显示今日悬赏进度、可领赏红点徽标与免费雷达状态。
 * 挂载及跨 6:00 游戏日切换时自动确保今日悬赏单已生成。
 */
export function BountyBlock({ save: propSave, now: propNow, className }: BountyBlockProps) {
  const storeSave = useGame((s) => s.save);
  const storeNow = useGame((s) => s.now);
  const mutateSave = useGame((s) => s.mutateSave);

  const save = propSave ?? storeSave;
  const now = propNow ?? storeNow;
  const day = gameDay(now);

  useEffect(() => {
    mutateSave((s, t, rng) => ({
      save: ensureBountyBoard(s, t, rng),
      result: null,
    }));
  }, [mutateSave, day]);

  const orders = activeBountyOrders(save, now);
  const total = orders.length > 0 ? orders.length : bountyConfig.dailySlots.length;
  const claimed = orders.filter((item) => item.claimed).length;
  const claimableCount = claimableOrderCount(save, now);
  const freeAvailable = isFreeBisectAvailable(save, now);
  const bisectLeft = bisectRemaining(save, now);

  return (
    <DeskBlock
      className={className}
      title="悬赏令"
      badge={claimableCount}
      href="#/bounty"
      hint="打开 →"
    >
      <p className={styles.line}>
        悬赏 <span className="num">{claimed} / {total}</span> ·{' '}
        {freeAvailable ? (
          <span className={styles.free}>免费定位可用</span>
        ) : bisectLeft > 0 ? (
          <span className={styles.meta}>
            定位余 <span className="num">{bisectLeft}</span> 次
          </span>
        ) : (
          <span className={styles.quiet}>定位已用完</span>
        )}
      </p>
      {claimableCount > 0 && (
        <p className={styles.ready}>
          可领赏 <span className="num">{claimableCount}</span> 张
        </p>
      )}
    </DeskBlock>
  );
}
