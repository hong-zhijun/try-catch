import type { DeliveryOutcome } from '../core/delivery';
import { bundleText } from '../core/supply';
import type { SyncNotice } from './sync';

/** 值班结算（v0.5）的提示：奖励单应用成功后备一条。没有再应用的不提示。 */
export function dutyRewardNoticesOf(outcomes: readonly DeliveryOutcome[]): SyncNotice[] {
  const notices: SyncNotice[] = [];
  for (const outcome of outcomes) {
    const delivery = outcome.delivery;
    if (!outcome.applied || delivery.kind !== 'duty') continue;
    const blocks = bundleText(delivery.blocks);
    notices.push({
      type: 'success',
      title: `值班结束：过了 ${delivery.cleared} 关`,
      text: `拿到 ${blocks === '' ? '' : `${blocks}、`}复用点 ×${delivery.points}`,
    });
  }
  return notices;
}
