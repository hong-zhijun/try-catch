import { describe, expect, it } from 'vitest';
import type { CoopDelivery, DeliveryOutcome, TradeDelivery } from '../core/delivery';
import { createRng } from '../core/rng';
import { newSave } from '../core/save';
import type { CoopView } from '../shared/api';
import { coopCallNoticeOf, createCoopNotice } from './coop-notice';
import type { SyncNotice } from './sync';

const NOW = 1_764_300_000_000;

function coopDelivery(overrides: Partial<CoopDelivery> = {}): CoopDelivery {
  return {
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
    ...overrides,
  };
}

function outcome(delivery: CoopDelivery | TradeDelivery, applied = true): DeliveryOutcome {
  return { save: newSave(NOW, createRng(1)), delivery, evolved: null, received: null, applied };
}

describe('coopCallNoticeOf（C6，4.1）', () => {
  it('别人发起的求助：「{owner} 在{地点}遇到了死锁双蛇，快去楼层页帮忙」（info）', () => {
    const view: CoopView = {
      id: 1,
      owner: { id: 2, name: '乙' },
      creatureId: '008',
      level: 18,
      shiny: false,
      location: 'server-room',
      status: 'open',
      expiresInMs: 60_000,
      helper: null,
    };
    expect(coopCallNoticeOf(view)).toEqual({
      type: 'info',
      title: '乙 在机房遇到了死锁双蛇，快去楼层页帮忙',
    });
  });
});

describe('createCoopNotice（C6，4.1）', () => {
  it('协作的单应用成功：弹一次「和 {partner} 一起抓到了死锁双蛇！」（success）', () => {
    const notices: SyncNotice[] = [];
    createCoopNotice({ notify: (item) => notices.push(item) }).announce([outcome(coopDelivery())]);
    expect(notices).toEqual([{ type: 'success', title: '和 甲 一起抓到了死锁双蛇！' }]);
  });

  it('已经应用过的（applied 为 false）不提示；交换的单归 trade-notice 管，这里不提示', () => {
    const notices: SyncNotice[] = [];
    const trade: TradeDelivery = {
      id: 'trade-1',
      kind: 'trade',
      at: NOW,
      remove: 'gone',
      add: {
        uid: 'rrrrrrrrrrrr',
        creatureId: '001',
        level: 5,
        exp: 0,
        stage: 'alpha',
        traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
        shiny: false,
        caughtAt: NOW,
        location: 'workspace',
        reviewed: true,
        received: { from: '乙', at: NOW },
        learned: [],
        loadout: [],
      },
      from: '乙',
    };
    createCoopNotice({ notify: (item) => notices.push(item) }).announce([
      outcome(coopDelivery(), false),
      outcome(trade),
    ]);
    expect(notices).toEqual([]);
  });
});
