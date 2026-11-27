import { describe, expect, it } from 'vitest';
import {
  battleRewards,
  captureZoneWidth,
  chooseNext,
  chooseWildSkill,
  effectivenessOf,
  resolveTurn,
  startBattle,
  useSkill,
} from './battle';
import type { BattleEvent, BattleResult, BattleState, Fighter } from './battle';
import type { Rng } from './rng';
import { createRng } from './rng';
import { calcStats, defaultLoadout } from './stats';

/**
 * 测试用随机数源：每个方法按脚本顺序返回预设值。
 * 脚本用完或多抽了都直接报错，所以能查出随机数的取用顺序对不对。
 */
interface Script {
  chance?: boolean[]; // chance() 依次返回：命中、暴击、速度相同时我方是否先手
  next?: number[]; // next() 依次返回；浮动 = 0.85 + 0.15 × 值。值为 1 时浮动恰好是 1.0（真实随机数源不会返回 1）
  pick?: number[]; // pick() 依次返回下标
}

function scripted(script: Script): Rng & { leftover(): number } {
  const chances = [...(script.chance ?? [])];
  const nexts = [...(script.next ?? [])];
  const picks = [...(script.pick ?? [])];
  const take = <T>(queue: T[], name: string): T => {
    const value = queue.shift();
    if (value === undefined) throw new Error(`脚本里的 ${name} 不够用了`);
    return value;
  };
  return {
    next: () => take(nexts, 'next'),
    int: () => {
      throw new Error('战斗逻辑不该调用 int');
    },
    pick: <T>(items: readonly T[]): T => items[take(picks, 'pick')],
    chance: () => take(chances, 'chance'),
    leftover: () => chances.length + nexts.length + picks.length,
  };
}

/** 手填属性的我方精灵，方便手算。默认 001 Lv.5、只会戳一下。 */
function fighter(patch: Partial<Fighter> = {}): Fighter {
  const stats = patch.stats ?? { hp: 30, atk: 10, def: 10, spd: 10 };
  return {
    uid: 'p1',
    creatureId: '001',
    level: 5,
    skills: ['common-poke'],
    participated: false,
    ...patch,
    stats,
    hp: patch.hp ?? stats.hp,
  };
}

/** 手填属性的野生精灵（uid 为 null）。 */
function wild(patch: Partial<Fighter> = {}): Fighter {
  return fighter({ uid: null, ...patch });
}

/** 手填的战斗状态：第 0 回合、3 次捕捉机会、没有结束。 */
function battle(parts: {
  player: Fighter[];
  wild: Fighter;
  active?: number;
  attemptsLeft?: number;
  turn?: number;
}): BattleState {
  return {
    turn: parts.turn ?? 0,
    player: parts.player,
    active: parts.active ?? 0,
    wild: parts.wild,
    attemptsLeft: parts.attemptsLeft ?? 3,
    needSwitch: false,
    result: null,
  };
}

const kinds = (events: BattleEvent[]): string[] => events.map((e) => e.type);
const moveSides = (events: BattleEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'move' ? [e.side] : []));

describe('effectivenessOf', () => {
  it('续命系技能打 Bug 系是 1.5，Bug 系技能打续命系是 0.67', () => {
    expect(effectivenessOf('life-splash', '001')).toBe(1.5);
    expect(effectivenessOf('bug-typo', '026')).toBe(0.67);
  });

  it('同族群是 1', () => {
    expect(effectivenessOf('bug-typo', '001')).toBe(1);
    expect(effectivenessOf('life-splash', '026')).toBe(1);
  });

  it('通用技能恒为 1', () => {
    expect(effectivenessOf('common-poke', '001')).toBe(1);
    expect(effectivenessOf('common-poke', '026')).toBe(1);
  });

  it('五个族群成环：Bug → 技术栈 → 办公 → 玄学 → 续命 → Bug', () => {
    expect(effectivenessOf('bug-typo', '011')).toBe(1.5);
    expect(effectivenessOf('stack-refactor', '021')).toBe(1.5);
    expect(effectivenessOf('office-stamp', '030')).toBe(1.5);
    expect(effectivenessOf('mystic-restart', '026')).toBe(1.5);
    expect(effectivenessOf('life-splash', '001')).toBe(1.5);
    // 反方向是 0.67
    expect(effectivenessOf('stack-refactor', '001')).toBe(0.67);
    expect(effectivenessOf('office-stamp', '011')).toBe(0.67);
  });
});

describe('useSkill', () => {
  // 攻击方 001 Lv.5，攻击 10；防守方 001 Lv.5，防御 9。两边都是 Bug 系，克制为 1。
  const atk = fighter({
    creatureId: '001',
    level: 5,
    skills: ['bug-typo'],
    stats: { hp: 30, atk: 10, def: 9, spd: 11 },
  });
  const foe = wild({ creatureId: '001', level: 5, stats: { hp: 30, atk: 10, def: 9, spd: 11 } });

  it('公式手算：命中、浮动取 1.0、不暴击时伤害为 5', () => {
    const rng = scripted({ chance: [true, false], next: [1] });
    const before = structuredClone([atk, foe]);
    const r = useSkill(atk, foe, 'bug-typo', rng);
    // 基础值 = floor(floor(2×5/5+2) × 40 × 10 / 9) / 50 + 2 = 177 / 50 + 2 = 5.54，向下取整为 5
    expect(r.event).toEqual({
      type: 'move',
      side: 'player',
      skill: 'bug-typo',
      hit: true,
      damage: 5,
      crit: false,
      effectiveness: 1,
      healed: 0,
    });
    expect(r.defender.hp).toBe(25);
    expect(r.attacker.hp).toBe(30);
    expect(rng.leftover()).toBe(0);
    expect([atk, foe]).toEqual(before); // 不修改入参
  });

  it('浮动取下限 0.85 时伤害为 4', () => {
    const r = useSkill(atk, foe, 'bug-typo', scripted({ chance: [true, false], next: [0] }));
    expect(r.event.damage).toBe(4); // floor(5.54 × 0.85) = floor(4.709)
  });

  it('暴击 ×1.5：伤害为 8，并标记为暴击', () => {
    const r = useSkill(atk, foe, 'bug-typo', scripted({ chance: [true, true], next: [1] }));
    expect(r.event).toMatchObject({ damage: 8, crit: true }); // floor(5.54 × 1.5) = floor(8.31)
    expect(r.defender.hp).toBe(22);
  });

  it('克制 ×1.5：打技术栈系 011（防御 10）伤害为 7', () => {
    const stackFoe = wild({
      creatureId: '011',
      level: 5,
      stats: { hp: 30, atk: 10, def: 10, spd: 10 },
    });
    const r = useSkill(atk, stackFoe, 'bug-typo', scripted({ chance: [true, false], next: [1] }));
    // 基础值 = floor(4 × 40 × 10 / 10) / 50 + 2 = 5.2，乘 1.5 后为 7.8，向下取整为 7
    expect(r.event).toMatchObject({ damage: 7, effectiveness: 1.5 });
  });

  it('没命中：伤害为 0，双方体力不变，之后不再抽随机', () => {
    // 故障蓝屏命中率 70%，chance 返回 false 即没中
    const rng = scripted({ chance: [false] });
    const r = useSkill(atk, foe, 'bug-blue-screen', rng);
    expect(r.event).toMatchObject({ hit: false, damage: 0, crit: false, healed: 0 });
    expect(r.defender.hp).toBe(foe.hp);
    expect(r.attacker.hp).toBe(atk.hp);
    expect(rng.leftover()).toBe(0);
  });

  describe('手下留情（spare）', () => {
    const strong = fighter({
      creatureId: '001',
      level: 30,
      stats: { hp: 100, atk: 100, def: 10, spd: 10 },
    });

    it('最多把 hp 10 的对手打到剩 1 点', () => {
      // 基础值 = floor(14 × 40 × 100 / 10) / 50 + 2 = 13.2，本该打 13，被压到 9
      const target = wild({
        creatureId: '001',
        hp: 10,
        stats: { hp: 30, atk: 10, def: 10, spd: 10 },
      });
      const rng = scripted({ chance: [true, false], next: [1] });
      const r = useSkill(strong, target, 'common-spare', rng);
      expect(r.event).toMatchObject({ hit: true, damage: 9 });
      expect(r.defender.hp).toBe(1);
      expect(rng.leftover()).toBe(0);
    });

    it('对方只剩 1 点时伤害为 0', () => {
      const target = wild({
        creatureId: '001',
        hp: 1,
        stats: { hp: 30, atk: 10, def: 10, spd: 10 },
      });
      const r = useSkill(
        strong,
        target,
        'common-spare',
        scripted({ chance: [true, false], next: [1] }),
      );
      expect(r.event).toMatchObject({ hit: true, damage: 0 });
      expect(r.defender.hp).toBe(1);
    });
  });

  describe('吸血（drain）与治疗（heal）', () => {
    it('吸血：回复造成伤害的一半，向下取整', () => {
      // 伤害 6（floor(244 / 50 + 2) 取整），回复 floor(6 × 0.5) = 3
      const drainer = fighter({
        creatureId: '001',
        level: 5,
        skills: ['bug-memory-leak'],
        stats: { hp: 30, atk: 10, def: 9, spd: 11 },
        hp: 10,
      });
      const r = useSkill(
        drainer,
        foe,
        'bug-memory-leak',
        scripted({ chance: [true, false], next: [1] }),
      );
      expect(r.event).toMatchObject({ damage: 6, healed: 3 });
      expect(r.attacker.hp).toBe(13);
      expect(r.defender.hp).toBe(24);
    });

    it('吸血回复不超过最大体力', () => {
      const almostFull = fighter({
        creatureId: '001',
        level: 5,
        skills: ['bug-memory-leak'],
        stats: { hp: 30, atk: 10, def: 9, spd: 11 },
        hp: 29,
      });
      const r = useSkill(
        almostFull,
        foe,
        'bug-memory-leak',
        scripted({ chance: [true, false], next: [1] }),
      );
      expect(r.event).toMatchObject({ damage: 6, healed: 1 });
      expect(r.attacker.hp).toBe(30);
    });

    it('吸血造成伤害时至少回复 1 点', () => {
      // 伤害只有 1，floor(1 × 0.5) = 0，但要求至少回复 1
      const weakAtk = fighter({
        creatureId: '001',
        level: 5,
        skills: ['bug-memory-leak'],
        stats: { hp: 30, atk: 1, def: 9, spd: 11 },
        hp: 10,
      });
      const tank = wild({
        creatureId: '001',
        level: 5,
        stats: { hp: 30, atk: 10, def: 100, spd: 11 },
      });
      const r = useSkill(
        weakAtk,
        tank,
        'bug-memory-leak',
        scripted({ chance: [true, false], next: [0] }),
      );
      expect(r.event).toMatchObject({ damage: 1, healed: 1 });
      expect(r.attacker.hp).toBe(11);
    });

    it('治疗：回复最大体力的 20%，不造成伤害（摸鱼）', () => {
      // 最大体力 60 × 0.2 = 12
      const tired = fighter({
        creatureId: '001',
        level: 5,
        skills: ['common-slack'],
        stats: { hp: 60, atk: 10, def: 9, spd: 11 },
        hp: 20,
      });
      const rng = scripted({ chance: [true] });
      const r = useSkill(tired, foe, 'common-slack', rng);
      expect(r.event).toMatchObject({ hit: true, damage: 0, healed: 12 });
      expect(r.attacker.hp).toBe(32);
      expect(r.defender.hp).toBe(foe.hp);
      expect(rng.leftover()).toBe(0);
    });

    it('治疗不超过最大体力', () => {
      const nearFull = fighter({
        creatureId: '001',
        level: 5,
        skills: ['common-slack'],
        stats: { hp: 60, atk: 10, def: 9, spd: 11 },
        hp: 50,
      });
      const r = useSkill(nearFull, foe, 'common-slack', scripted({ chance: [true] }));
      expect(r.event).toMatchObject({ healed: 10 });
      expect(r.attacker.hp).toBe(60);
    });
  });

  it('野生方出招时事件的 side 为 wild', () => {
    const wildAtk = wild({
      creatureId: '001',
      level: 5,
      stats: { hp: 30, atk: 10, def: 9, spd: 11 },
    });
    const r = useSkill(wildAtk, atk, 'common-poke', scripted({ chance: [true, false], next: [1] }));
    expect(r.event.side).toBe('wild');
  });
});

describe('chooseWildSkill', () => {
  it('体力满时不选只有 heal 的技能', () => {
    const full = wild({ skills: ['common-slack', 'common-poke'] });
    const rng = scripted({ pick: [0, 0] });
    expect(chooseWildSkill(full, rng)).toBe('common-poke');
    expect(chooseWildSkill(full, rng)).toBe('common-poke');
  });

  it('用真随机数源反复抽，满血时从不选到 heal', () => {
    const full = wild({ skills: ['common-slack', 'common-poke'] });
    const rng = createRng(7);
    for (let i = 0; i < 200; i++) {
      expect(chooseWildSkill(full, rng)).not.toBe('common-slack');
    }
  });

  it('体力还有一半以上时不选 heal（D51）', () => {
    const scratched = wild({ skills: ['common-slack', 'common-poke'] });
    const half = { ...scratched, hp: Math.ceil(scratched.stats.hp * 0.5) };
    const rng = createRng(11);
    for (let i = 0; i < 100; i++) {
      expect(chooseWildSkill(half, rng)).not.toBe('common-slack');
    }
  });

  it('体力低于一半后 heal 也可以选中', () => {
    const hurt = wild({ skills: ['common-slack', 'common-poke'], hp: 10 });
    const rng = scripted({ pick: [0, 1] });
    expect(chooseWildSkill(hurt, rng)).toBe('common-slack');
    expect(chooseWildSkill(hurt, rng)).toBe('common-poke');
  });

  it('只剩 heal 技能时，满血也照常选', () => {
    const onlyHeal = wild({ skills: ['common-slack'] });
    expect(chooseWildSkill(onlyHeal, scripted({ pick: [0] }))).toBe('common-slack');
  });
});

describe('resolveTurn', () => {
  it('速度高的先手，先手打倒对方后对方这回合不再出手', () => {
    const state = battle({
      player: [fighter({ stats: { hp: 30, atk: 10, def: 9, spd: 20 } })],
      wild: wild({ hp: 4, stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
    });
    const rng = scripted({ pick: [0], chance: [true, false], next: [1] });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'skill', skill: 'common-poke' },
      rng,
    );
    expect(kinds(events)).toEqual(['move', 'faint', 'end']);
    expect(moveSides(events)).toEqual(['player']);
    expect(events[0]).toMatchObject({ damage: 4 });
    expect(events[2]).toEqual({ type: 'end', result: 'win' });
    expect(next.result).toBe('win');
    expect(next.wild.hp).toBe(0);
    expect(rng.leftover()).toBe(0);
  });

  it('速度低的一方先手，先手打倒我方后我方不再出手；没有后备则全灭', () => {
    const state = battle({
      player: [fighter({ hp: 5, stats: { hp: 30, atk: 10, def: 9, spd: 10 } })],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 20 } }),
    });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'skill', skill: 'common-poke' },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(kinds(events)).toEqual(['move', 'faint', 'end']);
    expect(events[0]).toMatchObject({ side: 'wild', damage: 5 });
    expect(events[2]).toEqual({ type: 'end', result: 'lose' });
    expect(next.player[0].hp).toBe(0);
  });

  it('速度相同时由 rng 决定先后：rng 说我方先手', () => {
    const state = battle({
      player: [fighter({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } })],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
    });
    // 依次：先后（true = 我方先）、我方命中、我方不暴击、野生命中、野生不暴击
    const rng = scripted({ pick: [0], chance: [true, true, false, true, false], next: [1, 1] });
    const { events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
    expect(moveSides(events)).toEqual(['player', 'wild']);
    expect(rng.leftover()).toBe(0);
  });

  it('速度相同时由 rng 决定先后：rng 说野生先手', () => {
    const state = battle({
      player: [fighter({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } })],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
    });
    const rng = scripted({ pick: [0], chance: [false, true, false, true, false], next: [1, 1] });
    const { events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
    expect(moveSides(events)).toEqual(['wild', 'player']);
  });

  it('换人先结算，然后野生精灵打新上场的那只', () => {
    const state = battle({
      player: [
        fighter({ uid: 'a', stats: { hp: 30, atk: 10, def: 9, spd: 10 } }),
        fighter({ uid: 'b', stats: { hp: 30, atk: 10, def: 9, spd: 10 } }),
      ],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
    });
    const before = structuredClone(state);
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'switch', to: 1 },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(kinds(events)).toEqual(['switch', 'move']);
    expect(events[0]).toEqual({ type: 'switch', side: 'player', to: 1 });
    expect(events[1]).toMatchObject({ side: 'wild', damage: 5 });
    expect(next.active).toBe(1);
    expect(next.player[1]).toMatchObject({ participated: true, hp: 25 });
    expect(next.player[0].hp).toBe(30);
    expect(next.turn).toBe(1);
    expect(state).toEqual(before); // 不修改入参
  });

  it('捕捉命中：抓到，野生精灵不出手，不用抽随机数', () => {
    const state = battle({ player: [fighter()], wild: wild(), attemptsLeft: 3 });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: true },
      scripted({}),
    );
    expect(events).toEqual([
      { type: 'capture', hit: true, attemptsLeft: 2 },
      { type: 'end', result: 'caught' },
    ]);
    expect(next.result).toBe('caught');
    expect(next.attemptsLeft).toBe(2);
  });

  it('捕捉没中且还有机会：野生精灵照常出手', () => {
    const state = battle({
      player: [fighter()],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      attemptsLeft: 3,
    });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: false },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(events[0]).toEqual({ type: 'capture', hit: false, attemptsLeft: 2 });
    expect(kinds(events)).toEqual(['capture', 'move']);
    expect(next.result).toBeNull();
    expect(next.attemptsLeft).toBe(2);
  });

  it('捕捉机会用完仍没中：野生精灵逃跑，它不出手', () => {
    const state = battle({ player: [fighter()], wild: wild(), attemptsLeft: 1 });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: false },
      scripted({}),
    );
    expect(events).toEqual([
      { type: 'capture', hit: false, attemptsLeft: 0 },
      { type: 'end', result: 'escaped' },
    ]);
    expect(next.result).toBe('escaped');
  });

  it('三次都没抓到：机会逐次减少，第三次用完后野生精灵逃跑', () => {
    let state = battle({
      player: [fighter()],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      attemptsLeft: 3,
    });
    // 前两次没中：野生精灵照常出手（每次 挑技能 + 命中 + 浮动 + 暴击）
    const rng = scripted({ pick: [0, 0], chance: [true, false, true, false], next: [1, 1] });
    for (const left of [2, 1]) {
      const r = resolveTurn(state, { kind: 'capture', hit: false }, rng);
      expect(r.events[0]).toEqual({ type: 'capture', hit: false, attemptsLeft: left });
      expect(r.state.result).toBeNull();
      state = r.state;
    }
    const last = resolveTurn(state, { kind: 'capture', hit: false }, scripted({}));
    expect(last.events).toEqual([
      { type: 'capture', hit: false, attemptsLeft: 0 },
      { type: 'end', result: 'escaped' },
    ]);
    expect(last.state.result).toBe('escaped');
    expect(rng.leftover()).toBe(0);
  });

  it('逃跑：立刻结束，事件只有 end', () => {
    const { state: next, events } = resolveTurn(
      battle({ player: [fighter()], wild: wild() }),
      { kind: 'flee' },
      scripted({}),
    );
    expect(events).toEqual([{ type: 'end', result: 'fled' }]);
    expect(next.result).toBe('fled');
  });

  it('我方在场倒下且有后备：等选人；选人不占回合、野生不出手；之后可以继续', () => {
    const state = battle({
      player: [
        fighter({ uid: 'a', hp: 5, stats: { hp: 30, atk: 10, def: 9, spd: 10 } }),
        fighter({ uid: 'b', stats: { hp: 30, atk: 10, def: 9, spd: 10 } }),
      ],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 20 } }),
    });
    const first = resolveTurn(
      state,
      { kind: 'skill', skill: 'common-poke' },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(kinds(first.events)).toEqual(['move', 'faint']);
    expect(first.state).toMatchObject({ needSwitch: true, result: null, turn: 1 });
    expect(() => resolveTurn(first.state, { kind: 'flee' }, scripted({}))).toThrow('chooseNext');

    const picked = chooseNext(first.state, 1);
    expect(picked.events).toEqual([{ type: 'switch', side: 'player', to: 1 }]);
    expect(picked.state).toMatchObject({ needSwitch: false, active: 1, turn: 1 });
    expect(picked.state.player[1].participated).toBe(true);

    const second = resolveTurn(
      picked.state,
      { kind: 'skill', skill: 'common-poke' },
      scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
    );
    expect(second.state.turn).toBe(2);
    expect(second.state.result).toBeNull();
    expect(moveSides(second.events)).toEqual(['wild', 'player']);
  });

  it('第 30 回合结束还没分出胜负：timeout；第 29 回合结束时还不算', () => {
    // 双方都只用摸鱼（不造成伤害），拖到回合上限
    const healer = fighter({
      skills: ['common-slack'],
      stats: { hp: 30, atk: 10, def: 10, spd: 20 },
    });
    const dummy = wild({ skills: ['common-slack'], stats: { hp: 30, atk: 10, def: 10, spd: 10 } });
    const rng = scripted({ pick: [0, 0], chance: [true, true, true, true] });
    const first = resolveTurn(
      battle({ player: [healer], wild: dummy, turn: 28 }),
      { kind: 'skill', skill: 'common-slack' },
      rng,
    );
    expect(first.state.turn).toBe(29);
    expect(first.state.result).toBeNull();

    const second = resolveTurn(first.state, { kind: 'skill', skill: 'common-slack' }, rng);
    expect(second.state.turn).toBe(30);
    expect(second.state.result).toBe('timeout');
    expect(second.events.at(-1)).toEqual({ type: 'end', result: 'timeout' });
    expect(rng.leftover()).toBe(0);
  });

  it('非法操作会抛错：战斗已结束、需要选人、换到在场或倒下的精灵、用了没有的技能', () => {
    const base = battle({ player: [fighter()], wild: wild() });
    const over: BattleState = { ...base, result: 'win' };
    expect(() => resolveTurn(over, { kind: 'flee' }, scripted({}))).toThrow('已经结束');
    expect(() => chooseNext(over, 0)).toThrow('已经结束');
    expect(() => chooseNext(base, 0)).toThrow('不需要');

    const s = battle({
      player: [fighter({ uid: 'a' }), fighter({ uid: 'b', hp: 0 })],
      wild: wild(),
    });
    expect(() => resolveTurn(s, { kind: 'switch', to: 0 }, scripted({}))).toThrow(RangeError);
    expect(() => resolveTurn(s, { kind: 'switch', to: 1 }, scripted({}))).toThrow(RangeError);
    expect(() => resolveTurn(s, { kind: 'skill', skill: 'bug-typo' }, scripted({}))).toThrow(
      RangeError,
    );
  });
});

describe('captureZoneWidth', () => {
  const withWildHp = (hp: number): BattleState =>
    battle({
      player: [fighter()],
      wild: wild({ hp, stats: { hp: 40, atk: 10, def: 10, spd: 10 } }),
    });

  it('满血时等于基础宽度', () => {
    expect(captureZoneWidth(0.3, withWildHp(40))).toBeCloseTo(0.3);
  });

  it('半血时 ×1.5', () => {
    expect(captureZoneWidth(0.2, withWildHp(20))).toBeCloseTo(0.3);
  });

  it('只剩 1 点体力时接近 ×2', () => {
    // 0.2 × (2 − 1/40) = 0.395
    expect(captureZoneWidth(0.2, withWildHp(1))).toBeCloseTo(0.395);
  });

  it('不超过 1', () => {
    expect(captureZoneWidth(0.8, withWildHp(20))).toBe(1);
  });
});

describe('battleRewards', () => {
  const members = [
    fighter({ uid: 'a', participated: true, hp: 10 }), // 上过场、活着：有奖励
    fighter({ uid: 'b', participated: false, hp: 10 }), // 没上过场：没有
    fighter({ uid: 'c', participated: true, hp: 0 }), // 上过场但倒下了：没有
  ];
  const finished = (result: BattleResult): BattleState => ({
    ...battle({ player: members, wild: wild({ creatureId: '003', level: 20 }) }),
    result,
  });

  it('打倒或抓到野生精灵时，上过场且没倒下的我方精灵拿全额经验', () => {
    // 003 是 ERROR 精灵，Lv.20：floor(100 × 20 / 7) = 285
    expect(battleRewards(finished('win'))).toEqual([{ uid: 'a', exp: 285 }]);
    expect(battleRewards(finished('caught'))).toEqual([{ uid: 'a', exp: 285 }]);
  });

  it('其他结果没有奖励', () => {
    for (const result of ['lose', 'fled', 'escaped', 'timeout'] as const) {
      expect(battleRewards(finished(result))).toEqual([]);
    }
  });
});

describe('startBattle', () => {
  it('我方满血、第一只在场并标记上场；野生精灵带 defaultLoadout', () => {
    const state = startBattle(
      [
        { uid: 'a', creatureId: '001', level: 5, stage: 'alpha', skills: ['common-poke', 'bug-typo'] },
        { uid: 'b', creatureId: '026', level: 5, stage: 'alpha', skills: ['common-poke'] },
      ],
      { creatureId: '011', level: 5 },
      3,
    );
    expect(state).toMatchObject({
      turn: 0,
      active: 0,
      attemptsLeft: 3,
      needSwitch: false,
      result: null,
    });
    expect(state.player[0]).toMatchObject({
      uid: 'a',
      creatureId: '001',
      hp: calcStats('001', 5).hp,
      participated: true,
    });
    expect(state.player[1]).toMatchObject({
      uid: 'b',
      hp: calcStats('026', 5).hp,
      participated: false,
    });
    expect(state.wild).toMatchObject({
      uid: null,
      creatureId: '011',
      level: 5,
      participated: false,
    });
    expect(state.wild.hp).toBe(calcStats('011', 5).hp);
    expect(state.wild.skills).toEqual(defaultLoadout('011', 5));
  });

  it('我方属性按队员的阶段算（B5）；野生精灵按 alpha', () => {
    const state = startBattle(
      [{ uid: 'a', creatureId: '034', level: 60, stage: 'lts', skills: ['common-poke'] }],
      { creatureId: '034', level: 60 },
      3,
    );
    expect(state.player[0].stats).toEqual(calcStats('034', 60, 'lts'));
    expect(state.player[0].stats.atk).toBe(135);
    expect(state.wild.stats).toEqual(calcStats('034', 60));
  });

  it('队伍为空、出战技能数量不对、技能不存在时报错', () => {
    const member = (skills: string[]) => ({ uid: 'a', creatureId: '001', level: 5, stage: 'alpha' as const, skills });
    const wildDef = { creatureId: '001', level: 5 };
    expect(() => startBattle([], wildDef, 3)).toThrow(RangeError);
    expect(() => startBattle([member([])], wildDef, 3)).toThrow(RangeError);
    expect(() =>
      startBattle(
        [member(['common-poke', 'bug-typo', 'common-spare', 'bug-memory-leak', 'common-slack'])],
        wildDef,
        3,
      ),
    ).toThrow(RangeError);
    expect(() => startBattle([member(['no-such-skill'])], wildDef, 3)).toThrow();
  });
});
