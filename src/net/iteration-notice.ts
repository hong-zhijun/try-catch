import type { DeliveryOutcome } from '../core/delivery';
import { bundleText } from '../core/supply';
import type { SyncNotice } from './sync';

/** 迭代发版奖励（v0.4）应用成功后的提示。没有真正应用（已经应用过）的不提示。 */
export function iterationRewardNoticesOf(outcomes: readonly DeliveryOutcome[]): SyncNotice[] {
  const notices: SyncNotice[] = [];
  for (const outcome of outcomes) {
    const delivery = outcome.delivery;
    if (!outcome.applied || delivery.kind !== 'iteration') continue;
    const blocks = bundleText(delivery.blocks);
    notices.push({
      type: 'success',
      title: delivery.achieved
        ? `${delivery.label} 发版成功！贡献第 ${delivery.rank} 名`
        : `${delivery.label} 参与奖`,
      text: `拿到 ${blocks === '' ? '' : `${blocks}、`}复用点 ×${delivery.points}`,
    });
  }
  return notices;
}
