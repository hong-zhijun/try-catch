import type { DeliveryOutcome } from '../core/delivery';
import { findCreature } from '../core/spawn';
import type { EvolutionNotice } from '../state/evolution-queue';
import type { SyncNotice } from './sync';

/**
 * 交换的提示（C4，4.1、4.3、S24、S27）：每张交付单应用成功后弹一次 Toast「交换完成：你从 {from} 那里得到了 {名}」；
 * 换到手的个体当场进化了，把进化演出放进队列（App 层依次弹）。
 * 没有真正应用（applied 为 false，已经应用过）的不提示。
 */
export interface TradeNoticeDeps {
  notify(notice: SyncNotice): void;
  queueEvolutions(items: EvolutionNotice[]): void;
}

export interface TradeNotice {
  /** 每次应用交付单之后调用一次，传入这批单的结果。 */
  announce(outcomes: readonly DeliveryOutcome[]): void;
}

export function createTradeNotice(deps: TradeNoticeDeps): TradeNotice {
  const { notify, queueEvolutions } = deps;
  return {
    announce(outcomes) {
      const evolutions: EvolutionNotice[] = [];
      for (const outcome of outcomes) {
        const received = outcome.received;
        // 协作捕捉的单归 coop-notice 管（C6）
        if (!outcome.applied || received === null || outcome.delivery.kind !== 'trade') continue;
        const from = received.received?.from ?? '';
        const name = findCreature(received.creatureId).name;
        notify({ type: 'success', title: `交换完成：你从 ${from} 那里得到了 ${name}` });
        if (outcome.evolved !== null) {
          evolutions.push({
            from: outcome.evolved.from,
            to: outcome.evolved.to,
            shiny: received.shiny,
            stage: received.stage,
          });
        }
      }
      if (evolutions.length > 0) {
        queueEvolutions(evolutions);
      }
    },
  };
}
