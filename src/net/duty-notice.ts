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

/** 评审台（v0.6）交付单应用后的提示。 */
export function reviewRewardNoticesOf(outcomes: readonly DeliveryOutcome[]): SyncNotice[] {
  const notices: SyncNotice[] = [];
  for (const outcome of outcomes) {
    const delivery = outcome.delivery;
    if (!outcome.applied || delivery.kind !== 'review') continue;
    const blocks = bundleText(delivery.blocks);
    notices.push({
      type: 'success',
      title: delivery.allPassedBonus ? '今日 PR 全数审完' : `审过「${delivery.prTitle}」`,
      text: `拿到 ${blocks === '' ? '' : `${blocks}、`}复用点 ×${delivery.points}`,
    });
  }
  return notices;
}

/** 压测演练场（v0.6）交付单应用后的提示。 */
export function stressRewardNoticesOf(outcomes: readonly DeliveryOutcome[]): SyncNotice[] {
  const notices: SyncNotice[] = [];
  for (const outcome of outcomes) {
    const delivery = outcome.delivery;
    if (!outcome.applied || delivery.kind !== 'stress') continue;
    const blocks = bundleText(delivery.blocks);
    notices.push({
      type: 'success',
      title: `压测结束：峰值 ${delivery.qps} QPS（${delivery.waves} 波）`,
      text: `拿到 ${blocks === '' ? '' : `${blocks}、`}复用点 ×${delivery.points}`,
    });
  }
  return notices;
}
