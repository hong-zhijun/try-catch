import { bundleText } from '../../../core/supply';
import type { BlockBundle } from '../../../data/supply-config';

/** 剩余时间写成「2 天 3 小时」；不足一小时写「12 分」。 */
export function remainingText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  return `${minutes} 分`;
}

/** 奖励文案：「Runtime ×5、Exception ×3、复用点 ×30」。 */
export function rewardText(blocks: BlockBundle, points: number): string {
  const text = bundleText(blocks);
  return text === '' ? `复用点 ×${points}` : `${text}、复用点 ×${points}`;
}
