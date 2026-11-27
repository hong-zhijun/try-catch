import { describe, expect, it } from 'vitest';
import type { BattleEvent, BattleState, Fighter } from '../../../core/battle';
import { canSwitch, hpAfterEvent, hpViewOf, type HpView } from './battle-view';

function fighter(hp: number): Fighter {
  return {
    uid: 'x',
    creatureId: '001',
    level: 5,
    stats: { hp: 30, atk: 10, def: 10, spd: 10 },
    hp,
    skills: ['common-poke'],
    participated: false,
  };
}

function state(players: number[], active: number, wildHp: number): BattleState {
  return {
    turn: 0,
    player: players.map(fighter),
    active,
    wild: { ...fighter(wildHp), uid: null },
    attemptsLeft: 3,
    needSwitch: false,
    result: null,
  };
}

describe('hpViewOf 与 canSwitch', () => {
  it('取 state 里的体力和在场的下标；有没倒下的后备才能换人', () => {
    expect(hpViewOf(state([20, 0], 0, 7))).toEqual({ player: [20, 0], wild: 7, active: 0 });
    expect(canSwitch(state([20, 0], 0, 7))).toBe(false);
    expect(canSwitch(state([20, 5], 0, 7))).toBe(true);
    expect(canSwitch(state([0, 5], 1, 7))).toBe(false);
  });
});

describe('hpAfterEvent 逐步显示战况', () => {
  const view: HpView = { player: [20, 10], wild: 30, active: 1 };
  const move = (patch: Partial<Extract<BattleEvent, { type: 'move' }>>): BattleEvent => ({
    type: 'move',
    side: 'player',
    skill: 'common-poke',
    hit: true,
    damage: 0,
    crit: false,
    effectiveness: 1,
    healed: 0,
    ...patch,
  });

  it('我方出招：野生方扣伤害，我方在场的那只加回复', () => {
    expect(hpAfterEvent(view, move({ damage: 6, healed: 2 }))).toEqual({
      player: [20, 12],
      wild: 24,
      active: 1,
    });
  });

  it('野生出招：我方在场的那只扣伤害，野生方加回复', () => {
    const next = hpAfterEvent(
      { ...view, active: 0 },
      move({ side: 'wild', damage: 4, healed: 3 }),
    );
    expect(next).toEqual({ player: [16, 10], wild: 33, active: 0 });
  });

  it('换人改变在场的下标，体力不变；伤害不让体力低于 0；不修改入参', () => {
    const before = structuredClone(view);
    expect(hpAfterEvent(view, { type: 'switch', side: 'player', to: 0 })).toEqual({
      player: [20, 10],
      wild: 30,
      active: 0,
    });
    expect(hpAfterEvent(view, move({ damage: 99 })).wild).toBe(0);
    expect(hpAfterEvent(view, { type: 'faint', side: 'wild' })).toBe(view);
    expect(view).toEqual(before);
  });
});
