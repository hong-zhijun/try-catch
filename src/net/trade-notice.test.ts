import { describe, expect, it } from 'vitest';
import type { CoopDelivery, DeliveryOutcome, TradeDelivery } from '../core/delivery';
import { newSave, type Individual } from '../core/save';
import { createRng } from '../core/rng';
import { defaultLoadout, skillsKnownAt } from '../core/stats';
import type { EvolutionNotice } from '../state/evolution-queue';
import type { SyncNotice } from './sync';
import { createTradeNotice } from './trade-notice';

const NOW = 1_764_300_000_000;

function received(overrides: Partial<Individual> = {}): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 5;
  return {
    uid: 'rrrrrrrrrrrr',
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: true,
    received: { from: '乙', at: NOW },
    learned: skillsKnownAt(creatureId, level),
    loadout: defaultLoadout(creatureId, level),
    ...overrides,
  };
}

/** 交换的交付单（乙换来的警告虫，拿走甲的 gone）。 */
const trade: TradeDelivery = {
  id: 'trade-1',
  kind: 'trade',
  at: NOW,
  remove: 'gone',
  add: received(),
  from: '乙',
};

function outcome(overrides: Partial<DeliveryOutcome>): DeliveryOutcome {
  return {
    save: newSave(NOW, createRng(1)),
    delivery: trade,
    evolved: null,
    received: received(),
    applied: true,
    ...overrides,
  };
}

describe('createTradeNotice（C4，4.1）', () => {
  it('每张应用成功的单弹一次「交换完成」，写明从谁那里得到了什么', () => {
    const notices: SyncNotice[] = [];
    const queued: EvolutionNotice[][] = [];
    const notice = createTradeNotice({
      notify: (item) => notices.push(item),
      queueEvolutions: (items) => queued.push(items),
    });
    notice.announce([outcome({})]);
    expect(notices).toEqual([{ type: 'success', title: '交换完成：你从 乙 那里得到了 警告虫' }]);
    expect(queued).toEqual([]);
  });

  it('协作捕捉的单不写「交换完成」（归 coop-notice 管，C6）', () => {
    const notices: SyncNotice[] = [];
    const coop: CoopDelivery = {
      id: 'coop-1',
      kind: 'coop',
      at: NOW,
      creatureId: '008',
      level: 18,
      shiny: false,
      location: 'server-room',
      traits: null,
      encounterId: null,
      partner: '甲',
    };
    createTradeNotice({ notify: (item) => notices.push(item), queueEvolutions: () => undefined }).announce([
      outcome({ delivery: coop }),
    ]);
    expect(notices).toEqual([]);
  });

  it('已经应用过的（applied 为 false）不提示', () => {
    const notices: SyncNotice[] = [];
    createTradeNotice({ notify: (item) => notices.push(item), queueEvolutions: () => undefined }).announce([
      outcome({ applied: false, received: null }),
    ]);
    expect(notices).toEqual([]);
  });

  it('当场进化的：提示写进化后的名字，进化演出放进队列', () => {
    const notices: SyncNotice[] = [];
    const queued: EvolutionNotice[][] = [];
    const crab = received({ uid: 'cccccccccccc', creatureId: '014', level: 40, stage: 'alpha' });
    createTradeNotice({
      notify: (item) => notices.push(item),
      queueEvolutions: (items) => queued.push(items),
    }).announce([outcome({ received: crab, evolved: { uid: 'cccccccccccc', from: '013', to: '014' } })]);
    expect(notices[0].title).toBe('交换完成：你从 乙 那里得到了 借用检查蟹');
    expect(queued).toEqual([[{ from: '013', to: '014', shiny: false, stage: 'alpha' }]]);
  });
});
