import type { DeliveryOutcome } from '../core/delivery';
import { findCreature } from '../core/spawn';
import type { CoopView } from '../shared/api';
import { placeName } from '../ui/broadcast-text';
import type { SyncNotice } from './sync';

/**
 * 协作捕捉的提示（C6，4.1）：
 * - 别人发起的求助（新出现的）：「{owner} 在{地点}遇到了死锁双蛇，快去楼层页帮忙」（info）；由同步引擎在轮询时调用。
 * - 协作的交付单应用成功：「和 {partner} 一起抓到了死锁双蛇！」（success）；发起人和帮忙的人各弹一次。
 * 没有真正应用（applied 为 false，已经应用过）的不提示。
 */
export function coopCallNoticeOf(view: CoopView): SyncNotice {
  const name = findCreature(view.creatureId).name;
  return {
    type: 'info',
    title: `${view.owner.name} 在${placeName(view.location)}遇到了${name}，快去楼层页帮忙`,
  };
}

export interface CoopNoticeDeps {
  notify(notice: SyncNotice): void;
}

export interface CoopNotice {
  /** 每次应用交付单之后调用一次，传入这批单的结果。 */
  announce(outcomes: readonly DeliveryOutcome[]): void;
}

export function createCoopNotice(deps: CoopNoticeDeps): CoopNotice {
  const { notify } = deps;
  return {
    announce(outcomes) {
      for (const outcome of outcomes) {
        const delivery = outcome.delivery;
        if (!outcome.applied || delivery.kind !== 'coop') continue;
        const name = findCreature(delivery.creatureId).name;
        notify({ type: 'success', title: `和 ${delivery.partner} 一起抓到了${name}！` });
      }
    },
  };
}
