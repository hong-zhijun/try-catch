import { describe, expect, it } from 'vitest';
import {
  bannedSkill,
  battleRewards,
  captureZoneWidth,
  chooseNext,
  chooseWildSkill,
  effectivenessAgainst,
  effectivenessOf,
  openBattle,
  resolveTurn,
  startBattle,
  useSkill,
} from './battle';
import type {
  BattleEvent,
  BattleResult,
  BattleState,
  Fighter,
  FieldDrain,
  WildRecord,
} from './battle';
import { creatures } from '../data/creatures';
import type { FamilyId } from '../data/types';
import type { Traits } from './individual';
import type { Rng } from './rng';
import { createRng } from './rng';
import { calcStats, defaultLoadout, expGain } from './stats';
import { spawnConfig } from '../data/spawn-config';

/**
 * 测试里用的个体差异：空格派、早起型、Vim。早起型只在 6–12 点开战时生效，本文件的战斗默认在 12 点之后开战，
 * 所以不影响手算的数值；要测作息时另外传时间和个体。
 */
const TRAITS: Traits = { indent: 'space', schedule: 'early', editor: 'Vim' };

/**
 * 测试用随机数源：每个方法按脚本顺序返回预设值。
 * 脚本用完或多抽了都直接报错，所以能查出随机数的取用顺序对不对。
 */
interface Script {
  chance?: boolean[]; // chance() 依次返回：命中、暴击、速度相同时我方是否先手、状态的概率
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

/** 精灵配置里的族群（测试里手填的 Fighter 要和配置一致）。 */
function familyOfCreature(creatureId: string): FamilyId {
  return creatures.find((c) => c.id === creatureId)?.family ?? 'bug';
}

/** 手填属性的我方精灵，方便手算。默认 001 Lv.5、只会戳一下。 */
function fighter(patch: Partial<Fighter> = {}): Fighter {
  const stats = patch.stats ?? { hp: 30, atk: 10, def: 10, spd: 10 };
  return {
    uid: 'p1',
    creatureId: '001',
    level: 5,
    traits: TRAITS,
    skills: ['common-poke'],
    participated: false,
    statuses: [],
    family: familyOfCreature(patch.creatureId ?? '001'),
    decoyHp: 0,
    lastSkill: null,
    actedStreak: 0,
    delayed: [],
    ...patch,
    stats,
    hp: patch.hp ?? stats.hp,
  };
}

/** 手填属性的野生精灵（uid 为 null）。 */
function wild(patch: Partial<Fighter> = {}): Fighter {
  return fighter({ uid: null, ...patch });
}

/** 2026-01-05（周一）的某个时刻，游戏时间。 */
function at(hour: number, minute = 0): number {
  return new Date(2026, 0, 5, hour, minute).getTime();
}

/** 手填的战斗状态：第 0 回合、3 次捕捉机会、没有结束，默认中午开战。 */
function battle(parts: {
  player: Fighter[];
  wild: Fighter;
  wildBench?: Fighter[];
  wildDone?: WildRecord[];
  active?: number;
  attemptsLeft?: number;
  turn?: number;
  startedAt?: number;
  field?: FieldDrain | null;
}): BattleState {
  return {
    turn: parts.turn ?? 0,
    player: parts.player,
    active: parts.active ?? 0,
    wild: parts.wild,
    wildBench: parts.wildBench ?? [],
    wildDone: parts.wildDone ?? [],
    attemptsLeft: parts.attemptsLeft ?? 3,
    needSwitch: false,
    result: null,
    startedAt: parts.startedAt ?? at(12),
    field: parts.field ?? null,
  };
}

const kinds = (events: BattleEvent[]): string[] => events.map((e) => e.type);
const moveSides = (events: BattleEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'move' ? [e.side] : []));
const effectTexts = (events: BattleEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'effect' ? [e.text] : []));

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

  it('换下场的精灵状态保留，不在场时不倒数', () => {
    const state = battle({
      player: [
        fighter({ uid: 'a', statuses: [{ kind: 'stun', turns: 1 }] }),
        fighter({ uid: 'b' }),
      ],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
    });
    const { state: next } = resolveTurn(
      state,
      { kind: 'switch', to: 1 },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(next.player[0].statuses).toEqual([{ kind: 'stun', turns: 1 }]);
    expect(next.player[1].statuses).toEqual([]);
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

  it('接住了但没按住（brokeFree）：事件带上 brokeFree，其余结算和没中一样', () => {
    const state = battle({
      player: [fighter()],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      attemptsLeft: 3,
    });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: false, brokeFree: true },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(events[0]).toEqual({ type: 'capture', hit: false, attemptsLeft: 2, brokeFree: true });
    expect(kinds(events)).toEqual(['capture', 'move']);
    expect(next.result).toBeNull();
    expect(next.attemptsLeft).toBe(2);
  });

  it('免费的没中（回滚鼹鼠、Vim 隐士，free）：机会不减，野生精灵照常出手', () => {
    const state = battle({
      player: [fighter()],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      attemptsLeft: 3,
    });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: false, free: true },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(events[0]).toEqual({ type: 'capture', hit: false, attemptsLeft: 3 });
    expect(kinds(events)).toEqual(['capture', 'move']);
    expect(next.result).toBeNull();
    expect(next.attemptsLeft).toBe(3);
  });

  it('免费的没中在最后一次机会上也不逃跑（Vim 隐士剩 1 次）', () => {
    const state = battle({
      player: [fighter()],
      wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      attemptsLeft: 1,
    });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: false, free: true },
      scripted({ pick: [0], chance: [true, false], next: [1] }),
    );
    expect(events[0]).toEqual({ type: 'capture', hit: false, attemptsLeft: 1 });
    expect(next.result).toBeNull();
    expect(next.attemptsLeft).toBe(1);
  });

  it('免费但抓到了：照常抓到，不影响结算', () => {
    const state = battle({ player: [fighter()], wild: wild(), attemptsLeft: 3 });
    const { state: next, events } = resolveTurn(
      state,
      { kind: 'capture', hit: true, free: true },
      scripted({}),
    );
    expect(events).toContainEqual({ type: 'capture', hit: true, attemptsLeft: 2 });
    expect(next.result).toBe('caught');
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

    const picked = chooseNext(first.state, 1, scripted({}));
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
    expect(() => chooseNext(over, 0, scripted({}))).toThrow('已经结束');
    expect(() => chooseNext(base, 0, scripted({}))).toThrow('不需要');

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

  it('满血时 ×0.6（E24：和直接捕捉按满血算的系数一样）', () => {
    expect(captureZoneWidth(0.3, withWildHp(40))).toBeCloseTo(0.18);
  });

  it('半血时 ×1.1', () => {
    // 0.2 × (0.6 + 1.0 × (1 − 0.5)) = 0.22
    expect(captureZoneWidth(0.2, withWildHp(20))).toBeCloseTo(0.22);
  });

  it('只剩 1 点体力时接近 ×1.575', () => {
    // 0.2 × (0.6 + 1.0 × (1 − 1/40)) = 0.315
    expect(captureZoneWidth(0.2, withWildHp(1))).toBeCloseTo(0.315);
  });

  it('不超过 1', () => {
    // 0.8 × 1.575 = 1.26，封顶 1
    expect(captureZoneWidth(0.8, withWildHp(1))).toBe(1);
  });
});

describe('battleRewards', () => {
  const members = [
    fighter({ uid: 'a', participated: true, hp: 10 }), // 上过场、活着：有奖励
    fighter({ uid: 'b', participated: false, hp: 10 }), // 没上过场：没有
    fighter({ uid: 'c', participated: true, hp: 0 }), // 上过场但倒下了：没有
  ];
  /** 003 是 ERROR 精灵，Lv.20：floor(100 × 20 / 7) = 285。 */
  const record = (captured: boolean): WildRecord => ({
    creatureId: '003',
    level: 20,
    traits: TRAITS,
    captured,
  });
  const finished = (result: BattleResult, wildDone: WildRecord[] = []): BattleState => ({
    ...battle({ player: members, wild: wild({ creatureId: '003', level: 20 }), wildDone }),
    result,
  });

  it('打倒或抓到野生精灵时，上过场且没倒下的我方精灵拿全额经验', () => {
    expect(battleRewards(finished('win', [record(false)]))).toEqual([{ uid: 'a', exp: 285 }]);
    expect(battleRewards(finished('caught', [record(true)]))).toEqual([{ uid: 'a', exp: 285 }]);
  });

  it('两只都打倒或抓到时，经验按只累计（B8，竞态双子）', () => {
    expect(battleRewards(finished('win', [record(false), record(true)]))).toEqual([
      { uid: 'a', exp: 570 },
    ]);
  });

  it('一只都没打倒、没抓到，怎么结束都没有奖励', () => {
    for (const result of ['lose', 'fled', 'escaped', 'timeout'] as const) {
      expect(battleRewards(finished(result))).toEqual([]);
    }
  });

  it('打倒了一只之后战斗以别的结果结束，打倒的那只的经验照算（B8，TODO 规则待定）', () => {
    expect(battleRewards(finished('lose', [record(false)]))).toEqual([{ uid: 'a', exp: 285 }]);
  });
});

describe('startBattle', () => {
  it('我方满血、第一只在场并标记上场；野生精灵带 defaultLoadout；记下开战时间', () => {
    const state = startBattle(
      [
        { uid: 'a', creatureId: '001', level: 5, stage: 'alpha', traits: TRAITS, skills: ['common-poke', 'bug-typo'] },
        { uid: 'b', creatureId: '026', level: 5, stage: 'alpha', traits: TRAITS, skills: ['common-poke'] },
      ],
      [{ creatureId: '011', level: 5, traits: TRAITS }],
      3,
      at(15, 30),
      createRng(1),
    );
    expect(state).toMatchObject({
      turn: 0,
      active: 0,
      attemptsLeft: 3,
      needSwitch: false,
      result: null,
      startedAt: at(15, 30),
    });
    expect(state.player[0]).toMatchObject({
      uid: 'a',
      creatureId: '001',
      hp: calcStats('001', 5, 'alpha', TRAITS).hp,
      participated: true,
      statuses: [],
    });
    expect(state.player[1]).toMatchObject({
      uid: 'b',
      hp: calcStats('026', 5, 'alpha', TRAITS).hp,
      participated: false,
    });
    expect(state.wild).toMatchObject({
      uid: null,
      creatureId: '011',
      level: 5,
      participated: false,
      statuses: [],
    });
    expect(state.wild.hp).toBe(calcStats('011', 5, 'alpha', TRAITS).hp);
    expect(state.wild.skills).toEqual(defaultLoadout('011', 5, TRAITS));
    expect(state.wildBench).toEqual([]);
    expect(state.wildDone).toEqual([]);
  });

  it('我方属性按队员的阶段算（B5）；野生精灵按 alpha', () => {
    const state = startBattle(
      [{ uid: 'a', creatureId: '034', level: 60, stage: 'lts', traits: TRAITS, skills: ['common-poke'] }],
      [{ creatureId: '034', level: 60, traits: TRAITS }],
      3,
      at(12),
      createRng(1),
    );
    expect(state.player[0].stats).toEqual(calcStats('034', 60, 'lts', TRAITS));
    expect(state.wild.stats).toEqual(calcStats('034', 60, 'alpha', TRAITS));
  });

  it('队伍为空、野生方不是 1–3 只、出战技能数量不对、技能不存在时报错', () => {
    const member = (skills: string[]) => ({
      uid: 'a',
      creatureId: '001',
      level: 5,
      stage: 'alpha' as const,
      traits: TRAITS,
      skills,
    });
    const wildDef = [{ creatureId: '001', level: 5, traits: TRAITS }];
    expect(() => startBattle([member(['common-poke'])], [], 3, at(12), createRng(1))).toThrow(
      RangeError,
    );
    expect(() =>
      startBattle(
        [member(['common-poke'])],
        [...wildDef, wildDef[0], wildDef[0], wildDef[0]],
        3,
        at(12),
        createRng(1),
      ),
    ).toThrow(RangeError);
    expect(() => startBattle([], wildDef, 3, at(12), createRng(1))).toThrow(RangeError);
    expect(() => startBattle([member([])], wildDef, 3, at(12), createRng(1))).toThrow(RangeError);
    expect(() =>
      startBattle([member(['common-poke'])], wildDef, 3, at(12), createRng(1)),
    ).not.toThrow();
    expect(() =>
      startBattle(
        [member(['common-poke', 'bug-typo', 'common-spare', 'bug-memory-leak', 'common-slack'])],
        wildDef,
        3,
        at(12),
        createRng(1),
      ),
    ).toThrow(RangeError);
    expect(() => startBattle([member(['no-such-skill'])], wildDef, 3, at(12), createRng(1))).toThrow();
  });
});

describe('状态与被动（B6a）', () => {
  // 测试用的一对：我方 001 只会戳一下（或指定的技能），野生 001 也只戳一下。
  const SKILLS_FAST = ['common-slack'];

  describe('状态 slow', () => {
    it('减速让速度变慢，先后手跟着变；每回合结束 −1，3 回合后移除', () => {
      let state = battle({
        player: [fighter({ skills: SKILLS_FAST, stats: { hp: 60, atk: 10, def: 10, spd: 15 } })],
        wild: wild({
          skills: SKILLS_FAST,
          stats: { hp: 60, atk: 10, def: 10, spd: 20 },
          statuses: [{ kind: 'slow', turns: 3 }],
        }),
      });
      const rng = createRng(1);
      const order: string[][] = [];
      const slowLeft: number[] = [];
      for (let i = 0; i < 4; i++) {
        const r = resolveTurn(state, { kind: 'skill', skill: 'common-slack' }, rng);
        order.push(moveSides(r.events));
        slowLeft.push(r.state.wild.statuses.find((s) => s.kind === 'slow')?.turns ?? 0);
        state = r.state;
      }
      // 减速时野生 20 × 0.5 = 10 < 我方 15，我方先手；第 4 回合减速已经没了，野生 20 先手
      expect(order).toEqual([
        ['player', 'wild'],
        ['player', 'wild'],
        ['player', 'wild'],
        ['wild', 'player'],
      ]);
      expect(slowLeft).toEqual([2, 1, 0, 0]);
    });

    it('粘住挂上的减速：本回合不倒数，从之后的回合结束才开始数（「减速 3」就是之后的 3 个回合）', () => {
      const state = battle({
        player: [fighter({ creatureId: '025', skills: ['office-sticky-trap'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
      });
      // 我方先出手（粘住：命中、浮动、暴击、状态概率），野生出手（pick、命中、浮动、暴击）
      const rng = scripted({
        pick: [0],
        chance: [true, false, true, true, false],
        next: [1, 1],
      });
      const { state: next, events } = resolveTurn(
        state,
        { kind: 'skill', skill: 'office-sticky-trap' },
        rng,
      );
      expect(next.wild.statuses).toEqual([{ kind: 'slow', turns: 3 }]);
      expect(effectTexts(events)).toEqual(['警告虫 被粘住了，速度下降']);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('状态 stun（卡纸）', () => {
    it('动不了：对方这回合的出招被跳过，stun 用掉即移除', () => {
      const state = battle({
        player: [fighter({ skills: ['common-poke'], stats: { hp: 30, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ statuses: [{ kind: 'stun', turns: 1 }], stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      const rng = scripted({ pick: [0], chance: [true, false], next: [1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
      expect(kinds(events)).toEqual(['move', 'effect']);
      expect(moveSides(events)).toEqual(['player']);
      expect(events[1]).toEqual({ type: 'effect', side: 'wild', text: '警告虫 动不了' });
      expect(next.wild.statuses).toEqual([]);
      expect(rng.leftover()).toBe(0);
    });

    it('卡纸挂在对方已经出过招的回合里：下一回合对方动不了（不会因为本回合结束而白白消失）', () => {
      // 野生更快：先出招，然后我方的卡纸挂上 stun
      const state = battle({
        player: [fighter({ creatureId: '022', skills: ['office-paper-jam', 'common-slack'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } }),
      });
      const first = resolveTurn(
        state,
        { kind: 'skill', skill: 'office-paper-jam' },
        scripted({
          pick: [0],
          // 野生先出招：命中、浮动（不用掷暴击的话 next 只有一个）→ 我方卡纸：命中、浮动、暴击、状态概率
          chance: [true, false, true, false, true],
          next: [1, 1],
        }),
      );
      expect(moveSides(first.events)).toEqual(['wild', 'player']);
      expect(first.state.wild.statuses).toEqual([{ kind: 'stun', turns: 1 }]);

      // 下一回合：野生先出招，动不了，我方的 摸鱼 照常
      const second = resolveTurn(
        first.state,
        { kind: 'skill', skill: 'common-slack' },
        scripted({ pick: [0], chance: [true] }),
      );
      expect(effectTexts(second.events)).toEqual(['警告虫 动不了']);
      expect(moveSides(second.events)).toEqual(['player']);
      expect(second.state.wild.statuses).toEqual([]);
    });
  });

  describe('状态 nullify（技能失效）', () => {
    it('技能失效：下一次出招不判定命中、不造成伤害，nullify 用掉即移除', () => {
      const state = battle({
        player: [fighter({ creatureId: '013', skills: ['common-poke'], stats: { hp: 30, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ statuses: [{ kind: 'nullify', turns: 1 }], stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      const rng = scripted({ pick: [0], chance: [true, false], next: [1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
      expect(moveSides(events)).toEqual(['player']);
      expect(effectTexts(events)).toEqual(['警告虫 的技能失效了']);
      expect(next.player[0].hp).toBe(30);
      expect(next.wild.statuses).toEqual([]);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('被动 nullify-on-hit（002 缺陷甲）', () => {
    const duel = (wildSpd: number, playerLeader: string) =>
      battle({
        player: [fighter({ creatureId: playerLeader, skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: wildSpd } }),
      });

    it('命中造成伤害后，按 20% 概率给对方挂技能失效；对方随后那一招直接失效', () => {
      const rng = scripted({
        pick: [0],
        // 我方先：命中、浮动、暴击、002 的概率（中）；野生：技能失效，不掷骰
        chance: [true, false, true],
        next: [1],
      });
      const { events } = resolveTurn(duel(10, '002'), { kind: 'skill', skill: 'common-poke' }, rng);
      expect(effectTexts(events)).toEqual(['警告虫 被打乱了，技能失效', '警告虫 的技能失效了']);
      expect(moveSides(events)).toEqual(['player']);
      expect(rng.leftover()).toBe(0);
    });

    it('概率没中：不挂状态，对方照常出招', () => {
      const rng = scripted({
        pick: [0],
        chance: [true, false, false, true, false],
        next: [1, 1],
      });
      const { state, events } = resolveTurn(duel(10, '002'), { kind: 'skill', skill: 'common-poke' }, rng);
      expect(effectTexts(events)).toEqual([]);
      expect(moveSides(events)).toEqual(['player', 'wild']);
      expect(state.wild.statuses).toEqual([]);
      expect(rng.leftover()).toBe(0);
    });

    it('没有造成伤害时不掷骰（摸鱼不会触发）', () => {
      const rng = scripted({
        pick: [0],
        // 我方摸鱼：命中；野生戳一下：挑技能、命中、暴击
        chance: [true, true, false],
        next: [1],
      });
      const state = battle({
        player: [fighter({ creatureId: '002', skills: ['common-slack'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
      });
      const { events } = resolveTurn(state, { kind: 'skill', skill: 'common-slack' }, rng);
      expect(effectTexts(events)).toEqual([]);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('被动 enter-slow-all（003 事故龙）', () => {
    const teamWith003 = () =>
      startBattle(
        [{ uid: 'a', creatureId: '003', level: 5, stage: 'alpha', traits: TRAITS, skills: ['common-poke'] }],
        [{ creatureId: '001', level: 5, traits: TRAITS }],
        3,
        at(12),
        createRng(1),
      );

    it('开战时双方在场精灵都减速，先报一句警报；不用随机数', () => {
      const { state, events } = openBattle(teamWith003(), scripted({}));
      expect(events).toEqual([
        { type: 'effect', side: 'player', text: '事故龙 拉响了警报' },
        { type: 'effect', side: 'player', text: '事故龙 被警报吓到了，速度下降' },
        { type: 'effect', side: 'wild', text: '警告虫 被警报吓到了，速度下降' },
      ]);
      expect(state.player[0].statuses).toEqual([{ kind: 'slow', turns: 3 }]);
      expect(state.wild.statuses).toEqual([{ kind: 'slow', turns: 3 }]);
      expect(state.result).toBeNull();
    });

    it('换人上场时同样双方减速', () => {
      const state = {
        ...battle({
          player: [
            fighter({ uid: 'a', hp: 0 }),
            fighter({ uid: 'b', creatureId: '003' }),
          ],
          wild: wild(),
        }),
        needSwitch: true,
      };
      const { state: next, events } = chooseNext(state, 1, scripted({}));
      expect(kinds(events)).toEqual(['switch', 'effect', 'effect', 'effect']);
      expect(next.player[1].statuses).toEqual([{ kind: 'slow', turns: 3 }]);
      expect(next.wild.statuses).toEqual([{ kind: 'slow', turns: 3 }]);
    });
  });

  describe('被动 enter-chaos（033 周五上线鬼）', () => {
    const chaosTeam = (hp: number, wildHp = 30) =>
      battle({
        player: [fighter({ creatureId: '033', hp, stats: { hp: 30, atk: 10, def: 10, spd: 10 } })],
        wild: wild({ hp: wildHp, stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });

    // 随机取 1（脚本约定，同上）→ 比例 0.05 + 0.1 × 1 = 0.15，30 × 0.15 = 4.5，取 4 点（不踩整数边界）
    it('上场时双方各受一次随机伤害（玩家在前，野生在后）', () => {
      const rng = scripted({ next: [1, 1] });
      const { state, events } = openBattle(chaosTeam(30), rng);
      expect(events).toEqual([
        { type: 'effect', side: 'player', text: '周五上线鬼 自己被波及，受到 4 点伤害', damage: 4 },
        { type: 'effect', side: 'wild', text: '警告虫 被周五上线鬼波及，受到 4 点伤害', damage: 4 },
      ]);
      expect(state.player[0].hp).toBe(26);
      expect(state.wild.hp).toBe(26);
      expect(rng.leftover()).toBe(0);
    });

    it('体力不够时直接打倒我方：没有后备就全灭', () => {
      const { state, events } = openBattle(chaosTeam(2), scripted({ next: [1, 1] }));
      expect(kinds(events)).toEqual(['effect', 'effect', 'faint', 'end']);
      expect(events[0]).toMatchObject({ side: 'player', damage: 2 }); // 只剩 2 点，伤害截到 2
      expect(events.at(-1)).toEqual({ type: 'end', result: 'lose' });
      expect(state.result).toBe('lose');
    });

    it('野生已经被我方的上场效果打倒，它自己的上场效果不再结算（不喊警报）', () => {
      const state = battle({
        player: [fighter({ creatureId: '033', stats: { hp: 30, atk: 10, def: 10, spd: 10 } })],
        wild: wild({ creatureId: '003', hp: 4, stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      const { events } = openBattle(state, scripted({ next: [1, 1] }));
      expect(effectTexts(events)).toEqual([
        '周五上线鬼 自己被波及，受到 4 点伤害',
        '事故龙 被周五上线鬼波及，受到 4 点伤害',
      ]);
      expect(events.at(-1)).toEqual({ type: 'end', result: 'win' });
    });

    it('双方都被打倒时算野生倒下：胜利优先于我方全灭', () => {
      const { state, events } = openBattle(chaosTeam(2, 2), scripted({ next: [1, 1] }));
      expect(kinds(events)).toEqual(['effect', 'effect', 'faint', 'faint', 'end']);
      expect(events[2]).toEqual({ type: 'faint', side: 'wild' });
      expect(events.at(-1)).toEqual({ type: 'end', result: 'win' });
      expect(state.result).toBe('win');
    });
  });

  describe('被动 time-heal-team（028 奶茶团子）', () => {
    /** 我方 028 残血在场，野生只会摸鱼（满血时摸鱼什么也不回），所以这回合只有回合结束的回复。 */
    const healBattle = (startedAt: number) =>
      battle({
        player: [
          fighter({
            uid: 'a',
            creatureId: '028',
            hp: 10,
            skills: ['common-slack'],
            stats: { hp: 60, atk: 10, def: 10, spd: 10 },
          }),
        ],
        wild: wild({ skills: ['common-slack'], stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
        startedAt,
      });

    it('15:30 开战：每回合结束全队回复最大体力的 1/16', () => {
      const rng = scripted({ pick: [0], chance: [true] });
      const { state, events } = resolveTurn(
        healBattle(at(15, 30)),
        { kind: 'capture', hit: false },
        rng,
      );
      // 60 / 16 = 3.75，向下取整为 3
      expect(state.player[0].hp).toBe(13);
      expect(events.at(-1)).toEqual({
        type: 'effect',
        side: 'player',
        text: '奶茶团子 让全队回复了体力',
        healed: 3,
      });
      expect(rng.leftover()).toBe(0);
    });

    it('14:00 开战：窗口之外不回复', () => {
      const { state, events } = resolveTurn(
        healBattle(at(14)),
        { kind: 'capture', hit: false },
        scripted({ pick: [0], chance: [true] }),
      );
      expect(state.player[0].hp).toBe(10);
      expect(effectTexts(events)).toEqual([]);
    });
  });

  describe('被动 time-atk（029 续命罐）', () => {
    /** 我方 029 先出招，野生 001 后出招（两边都只戳一下，随机数固定）。 */
    const duel = (startedAt: number) =>
      battle({
        player: [fighter({ creatureId: '029', skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
        startedAt,
      });
    const fixed = { chance: [true, false], next: [1] };

    it('20:00 开战：攻击翻倍，伤害等于攻击 ×2 时的公式结果', () => {
      const p = fighter({ creatureId: '029', stats: { hp: 60, atk: 10, def: 10, spd: 20 } });
      const w = wild({ stats: { hp: 60, atk: 10, def: 10, spd: 10 } });
      const doubled = useSkill(
        { ...p, stats: { ...p.stats, atk: 20 } },
        w,
        'common-poke',
        scripted(fixed),
      ).event.damage;
      const plain = useSkill(p, w, 'common-poke', scripted(fixed)).event.damage;
      expect(doubled).toBeGreaterThan(plain);

      const { events } = resolveTurn(
        duel(at(20)),
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      expect(events[0]).toMatchObject({ side: 'player', damage: doubled });
    });

    it('14:00 开战：攻击不变', () => {
      const { events } = resolveTurn(
        duel(at(14)),
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      const p = fighter({ creatureId: '029', stats: { hp: 60, atk: 10, def: 10, spd: 20 } });
      const plain = useSkill(p, wild({ stats: { hp: 60, atk: 10, def: 10, spd: 10 } }), 'common-poke', scripted(fixed)).event.damage;
      expect(events[0]).toMatchObject({ side: 'player', damage: plain });
    });
  });

  describe('被动 reflect-status（032 祖传代码碑）', () => {
    it('别人给它挂的状态被弹回施加者身上', () => {
      const state = battle({
        player: [fighter({ creatureId: '001', skills: ['office-sticky-trap'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ creatureId: '032', skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
      });
      const rng = scripted({
        pick: [0],
        // 我方粘住：命中、浮动、暴击、状态概率；野生戳一下：命中、浮动、暴击
        chance: [true, false, true, true, false],
        next: [1, 1],
      });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'office-sticky-trap' }, rng);
      expect(effectTexts(events)).toEqual([
        '祖传代码碑 把效果弹了回去',
        '警告虫 被粘住了，速度下降',
      ]);
      expect(next.wild.statuses).toEqual([]);
      expect(next.player[0].statuses).toEqual([{ kind: 'slow', turns: 3 }]);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('被动 team-immune（034 能跑神）', () => {
    /** 我方 001 在场，野生 022 先出招用粘住。bench 是队伍里的另一只。 */
    const attackedBy022 = (bench: Fighter) =>
      battle({
        player: [fighter({ uid: 'a', creatureId: '001', skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }), bench],
        wild: wild({ creatureId: '022', skills: ['office-sticky-trap'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } }),
      });
    const scriptOne = () =>
      scripted({
        pick: [0],
        // 野生粘住：命中、浮动、暴击、状态概率；我方戳一下：命中、浮动、暴击
        chance: [true, false, true, true, false],
        next: [1, 1],
      });

    it('队伍里有没倒下的 034：全队免疫，状态挂不上', () => {
      const bench = fighter({ uid: 'b', creatureId: '034', stats: { hp: 60, atk: 10, def: 10, spd: 10 } });
      const { state, events } = resolveTurn(
        attackedBy022(bench),
        { kind: 'skill', skill: 'common-poke' },
        scriptOne(),
      );
      expect(effectTexts(events)).toEqual(['警告虫 免疫了']);
      expect(state.player[0].statuses).toEqual([]);
    });

    it('034 倒下后不再免疫', () => {
      const bench = fighter({ uid: 'b', creatureId: '034', hp: 0, stats: { hp: 60, atk: 10, def: 10, spd: 10 } });
      const { state, events } = resolveTurn(
        attackedBy022(bench),
        { kind: 'skill', skill: 'common-poke' },
        scriptOne(),
      );
      expect(effectTexts(events)).toEqual(['警告虫 被粘住了，速度下降']);
      expect(state.player[0].statuses).toEqual([{ kind: 'slow', turns: 3 }]);
    });
  });

  it('同一种状态不叠加：再挂一次只把回合数重置为较大的那个', () => {
    const state = battle({
      player: [fighter({ creatureId: '025', skills: ['office-sticky-trap'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } })],
      wild: wild({ skills: ['common-poke'], statuses: [{ kind: 'slow', turns: 1 }], stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
    });
    const { state: next } = resolveTurn(
      state,
      { kind: 'skill', skill: 'office-sticky-trap' },
      scripted({ pick: [0], chance: [true, false, true, true, false], next: [1, 1] }),
    );
    expect(next.wild.statuses).toEqual([{ kind: 'slow', turns: 3 }]);
  });
});

describe('B6b 的机制', () => {
  describe('复活 revive（019 不死鸟）', () => {
    /** 我方 001 比野生快，先出手把野生 019 打到 0；野生 019 的体力可以指定。 */
    const phoenix = (hp: number) =>
      battle({
        player: [fighter({ stats: { hp: 30, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ creatureId: '019', hp, stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });

    it('倒下时按概率以 1 点体力复活，写「从崩溃中重启了」，战斗继续', () => {
      // 我方戳一下：命中、浮动、暴击；复活掷骰：中；野生还手：挑技能、命中、浮动、暴击
      const rng = scripted({ pick: [0], chance: [true, false, true, true, false], next: [1, 1] });
      const { state, events } = resolveTurn(phoenix(4), { kind: 'skill', skill: 'common-poke' }, rng);
      expect(events).toContainEqual({ type: 'effect', side: 'wild', text: '不死鸟 从崩溃中重启了', healed: 1 });
      expect(kinds(events)).not.toContain('faint');
      expect(state.wild.hp).toBe(1);
      expect(state.result).toBeNull();
      expect(rng.leftover()).toBe(0);
    });

    it('可以反复触发：每次倒下都重新掷一次', () => {
      let state = phoenix(4);
      const rng = scripted({
        pick: [0, 0],
        chance: [true, false, true, true, false, true, false, true, true, false],
        next: [1, 1, 1, 1],
      });
      for (let turn = 0; turn < 2; turn++) {
        const r = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
        expect(r.events).toContainEqual(
          expect.objectContaining({ type: 'effect', text: '不死鸟 从崩溃中重启了' }),
        );
        state = r.state;
      }
      expect(state.wild.hp).toBe(1);
      expect(rng.leftover()).toBe(0);
    });

    it('概率没中就照常倒下：有 faint 事件，我方胜利', () => {
      const rng = scripted({ pick: [0], chance: [true, false, false], next: [1] });
      const { state, events } = resolveTurn(phoenix(4), { kind: 'skill', skill: 'common-poke' }, rng);
      expect(kinds(events)).toEqual(['move', 'faint', 'end']);
      expect(state.result).toBe('win');
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('自伤 self-hit（020 正则蛛）', () => {
    it('命中自伤：伤害打到自己，写「正则写错了」，不写对方的招式，也不触发效果', () => {
      const state = battle({
        player: [
          fighter({ creatureId: '020', skills: ['office-paper-jam'], stats: { hp: 30, atk: 10, def: 10, spd: 20 } }),
        ],
        wild: wild({ skills: ['common-poke'], stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      // 挑野生的技能；我方出手：自伤掷骰（中）、命中、暴击、浮动（自伤不掷卡纸的状态概率）；野生还手：命中、暴击、浮动
      const rng = scripted({ pick: [0], chance: [true, true, false, true, false], next: [1, 1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'office-paper-jam' }, rng);
      // 卡纸打技术栈系（我方本身）是 0.67 倍，伤害 3；野生的戳一下打在我方身上 4 点
      expect(events[0]).toEqual({
        type: 'effect',
        side: 'player',
        text: '正则蛛 的正则写错了，打到了自己',
        damage: 3,
      });
      expect(moveSides(events)).toEqual(['wild']);
      expect(next.player[0].hp).toBe(30 - 3 - 4);
      expect(next.player[0].statuses).toEqual([]);
      expect(next.wild.statuses).toEqual([]);
      expect(rng.leftover()).toBe(0);
    });

    it('自伤可能把自己打倒：没有后备就全灭', () => {
      const state = battle({
        player: [fighter({ creatureId: '020', hp: 3, stats: { hp: 30, atk: 10, def: 10, spd: 20 } })],
        wild: wild({ skills: ['common-poke'], stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      const rng = scripted({ pick: [0], chance: [true, true, false], next: [1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
      expect(kinds(events)).toEqual(['effect', 'faint', 'end']);
      expect(events[0]).toMatchObject({ side: 'player', damage: 3 });
      expect(next.result).toBe('lose');
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('待生效 delayed-moves（031 TODO 龟）', () => {
    const todoBattle = (playerSpd: number) =>
      battle({
        player: [fighter({ creatureId: '031', stats: { hp: 60, atk: 10, def: 10, spd: playerSpd } })],
        wild: wild({ stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
      });

    it('出招只记下（写「记进了 TODO」），下一回合结束时才结算', () => {
      const first = resolveTurn(
        todoBattle(20),
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false], next: [1] }),
      );
      expect(effectTexts(first.events)).toEqual(['TODO 龟 把「戳一下」记进了 TODO']);
      expect(moveSides(first.events)).toEqual(['wild']); // 这回合只有野生的一招
      expect(first.state.wild.hp).toBe(60); // 我方这回合没有伤害

      const rng = scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] });
      const second = resolveTurn(first.state, { kind: 'skill', skill: 'common-poke' }, rng);
      // 第二回合：野生先出手，又记一条；第一条在这回合结束时才打出去
      expect(moveSides(second.events)).toEqual(['wild', 'player']);
      expect(second.state.wild.hp).toBe(60 - 4);
      expect(second.state.player[0].delayed).toEqual([{ skill: 'common-poke', turn: 1 }]);
      expect(rng.leftover()).toBe(0);
    });

    it('换下场后作废：写「作废了」，不再结算', () => {
      const state = battle({
        player: [
          fighter({ uid: 'a', creatureId: '031', stats: { hp: 60, atk: 10, def: 10, spd: 20 } }),
          fighter({ uid: 'b', stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
        ],
        wild: wild({ stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
      });
      const first = resolveTurn(
        state,
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false], next: [1] }),
      );
      const second = resolveTurn(
        first.state,
        { kind: 'switch', to: 1 },
        scripted({ pick: [0], chance: [true, false], next: [1] }),
      );
      expect(effectTexts(second.events)).toEqual(['TODO 龟 的「戳一下」作废了']);
      expect(moveSides(second.events)).toEqual(['wild']);
      expect(second.state.player[0].delayed).toEqual([]);
    });
  });

  describe('分身 decoy（016 企业级豆树）', () => {
    it('召唤小豆子：体力 = 自己最大体力 × 0.25；之后对方的攻击先打分身', () => {
      const state = battle({
        player: [
          fighter({
            creatureId: '016',
            skills: ['stack-summon-bean'],
            stats: { hp: 30, atk: 10, def: 10, spd: 20 },
          }),
        ],
        wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 10 } }),
      });
      // 挑野生的技能；我方召唤（命中）；野生戳一下：命中、浮动、暴击
      const rng = scripted({ pick: [0], chance: [true, true, false], next: [1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'stack-summon-bean' }, rng);
      // 分身 30 × 0.25 = 7，挡下野生的 4 点，剩 3
      expect(next.player[0].decoyHp).toBe(3);
      expect(next.player[0].hp).toBe(30);
      expect(effectTexts(events)).toEqual(['小豆子替 企业级豆树 挡下了攻击']);
      expect(rng.leftover()).toBe(0);
    });

    it('分身挡伤害：扣光为止，多出来的不打到本体', () => {
      const state = battle({
        player: [fighter({ decoyHp: 3, stats: { hp: 30, atk: 10, def: 10, spd: 10 } })],
        wild: wild({ stats: { hp: 30, atk: 10, def: 10, spd: 20 } }),
      });
      // 野生先出手，戳一下打出 4 点，分身只有 3 点：分身被打散，本体不掉血；我方再戳一下
      const rng = scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] });
      const { state: next, events } = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
      expect(effectTexts(events)).toEqual(['小豆子被打散了']);
      expect(events[0]).toMatchObject({ side: 'wild', damage: 0 }); // 本体没掉血，没有伤害数字
      expect(next.player[0]).toMatchObject({ hp: 30, decoyHp: 0 });
      expect(next.wild.hp).toBe(30 - 4);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('拖会 field-drain（024 冗长会议魔，D39）', () => {
    /** 我方 024 和野生都是 80 体力；野生只放分身（不掉血、不回血），我方用捕捉（没中）跳过出招，只数会议的掉血。 */
    const meeting = (field: FieldDrain | null, playerHp = 80, wildHp = 80) =>
      battle({
        player: [
          fighter({
            creatureId: '024',
            hp: playerHp,
            skills: ['office-realign', 'common-poke'],
            stats: { hp: 80, atk: 10, def: 10, spd: 20 },
          }),
        ],
        wild: wild({
          hp: wildHp,
          skills: ['stack-summon-bean'],
          stats: { hp: 80, atk: 10, def: 10, spd: 10 },
        }),
        field,
        attemptsLeft: 10,
      });

    it('用「再对齐一下」：会议还剩 3 回合；这回合结束不掉血，之后每回合结束双方各掉 1/8，3 回合后结束', () => {
      const first = resolveTurn(
        meeting(null),
        { kind: 'skill', skill: 'office-realign' },
        scripted({ pick: [0], chance: [true, true], next: [] }),
      );
      expect(first.state.field).toEqual({ kind: 'drain', turnsLeft: 3, ratio: 1 / 8 });
      expect(effectTexts(first.events)).toEqual(['冗长会议魔 拖起了会，会议还剩 3 回合']);
      expect(first.state.player[0].hp).toBe(80);
      expect(first.state.wild.hp).toBe(80);

      const second = resolveTurn(first.state, { kind: 'capture', hit: false }, scripted({ pick: [0], chance: [true] }));
      expect(second.state.player[0].hp).toBe(70);
      expect(second.state.wild.hp).toBe(70);
      expect(second.state.field).toEqual({ kind: 'drain', turnsLeft: 2, ratio: 1 / 8 });

      const third = resolveTurn(second.state, { kind: 'capture', hit: false }, scripted({ pick: [0], chance: [true] }));
      expect(third.state.player[0].hp).toBe(60);
      expect(third.state.field?.turnsLeft).toBe(1);

      const fourth = resolveTurn(third.state, { kind: 'capture', hit: false }, scripted({ pick: [0], chance: [true] }));
      expect(fourth.state.player[0].hp).toBe(50);
      expect(fourth.state.wild.hp).toBe(50);
      expect(fourth.state.field).toBeNull();
      expect(effectTexts(fourth.events)).toContain('会议结束了');
    });

    it('再用一次不叠加：只把剩余回合数重置为 3，这回合不掉血', () => {
      const { state, events } = resolveTurn(
        meeting({ kind: 'drain', turnsLeft: 1, ratio: 1 / 8 }),
        { kind: 'skill', skill: 'office-realign' },
        scripted({ pick: [0], chance: [true, true], next: [] }),
      );
      expect(state.field).toEqual({ kind: 'drain', turnsLeft: 3, ratio: 1 / 8 });
      expect(state.player[0].hp).toBe(80);
      expect(effectTexts(events)).toEqual(['冗长会议魔 拖起了会，会议还剩 3 回合']);
    });

    it('能把双方打倒：野生先判，胜利', () => {
      const { state, events } = resolveTurn(
        meeting({ kind: 'drain', turnsLeft: 1, ratio: 1 / 8 }, 10, 10),
        { kind: 'capture', hit: false },
        scripted({ pick: [0], chance: [true] }),
      );
      expect(effectTexts(events)).toEqual([
        '冗长会议魔 在会议里掉了 10 点体力',
        '警告虫 在会议里掉了 10 点体力',
        '会议结束了',
      ]);
      expect(kinds(events).slice(-3)).toEqual(['faint', 'faint', 'end']);
      expect(events.at(-1)).toEqual({ type: 'end', result: 'win' });
      expect(state.result).toBe('win');
    });
  });

  describe('每回合成长 grow-each-turn（007 溢出姆）', () => {
    it('每回合结束：攻击 ×1.05，最大体力和当前体力各 +4%，速度 ×0.92', () => {
      const state = battle({
        player: [fighter({ creatureId: '007', stats: { hp: 100, atk: 100, def: 10, spd: 100 } })],
        wild: wild({ skills: ['common-slack'], stats: { hp: 100, atk: 10, def: 10, spd: 10 } }),
      });
      // 我方先出手（戳一下：命中、暴击、浮动）；野生摸鱼（命中）；只有回合结束的成长
      const { state: next } = resolveTurn(
        state,
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true], next: [1] }),
      );
      expect(next.player[0].stats).toEqual({ hp: 104, atk: 105, def: 10, spd: 92 });
      expect(next.player[0].hp).toBe(104);
    });

    it('整场最多长 maxStacks 次：第 5 回合以后不再长（D60）', () => {
      const state = {
        ...battle({
          player: [fighter({ creatureId: '007', stats: { hp: 100, atk: 100, def: 10, spd: 100 } })],
          wild: wild({ skills: ['common-slack'], stats: { hp: 100, atk: 10, def: 10, spd: 10 } }),
        }),
        turn: 5,
      };
      const { state: next } = resolveTurn(
        state,
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true], next: [1] }),
      );
      expect(next.player[0].stats).toEqual({ hp: 100, atk: 100, def: 10, spd: 100 });
    });

    it('只在它在场时生效：换下场就不长', () => {
      const state = battle({
        player: [
          fighter({ uid: 'a', creatureId: '007', stats: { hp: 100, atk: 100, def: 10, spd: 100 } }),
          fighter({ uid: 'b', stats: { hp: 60, atk: 10, def: 10, spd: 10 } }),
        ],
        wild: wild({ skills: ['common-slack'], stats: { hp: 100, atk: 10, def: 10, spd: 10 } }),
      });
      const { state: next } = resolveTurn(state, { kind: 'switch', to: 1 }, scripted({ pick: [0], chance: [true] }));
      expect(next.player[0].stats).toEqual(state.player[0].stats);
      expect(next.player[0].hp).toBe(100);
    });
  });

  describe('借用检查 ban-repeat（014 借用检查蟹）', () => {
    it('借用检查蟹在场时，我方不能连续两回合用同一个技能：抛错；bannedSkill 给出它；换个技能照常', () => {
      const player = fighter({ skills: ['common-poke', 'bug-typo'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } });
      const crab = wild({ creatureId: '014', skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } });
      const first = resolveTurn(
        battle({ player: [player], wild: crab }),
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      expect(first.state.player[0].lastSkill).toBe('common-poke');
      expect(bannedSkill(first.state, 'player')).toBe('common-poke');
      expect(bannedSkill(first.state, 'wild')).toBeNull(); // 它自己不被禁止
      expect(() => resolveTurn(first.state, { kind: 'skill', skill: 'common-poke' }, scripted({}))).toThrow(
        RangeError,
      );

      const second = resolveTurn(
        first.state,
        { kind: 'skill', skill: 'bug-typo' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      expect(second.state.turn).toBe(2);
    });

    it('野生精灵不连用：对方是借用检查蟹时，它选技能排除上一回合的那个；只剩它一个时照常用', () => {
      // 我方 014 慢，野生 001 快，有戳一下和手下留情两个技能
      const crabPlayer = fighter({ creatureId: '014', skills: ['common-poke'], stats: { hp: 60, atk: 10, def: 10, spd: 10 } });
      const bugWild = wild({ skills: ['common-poke', 'common-spare'], stats: { hp: 60, atk: 10, def: 10, spd: 20 } });
      const first = resolveTurn(
        battle({ player: [crabPlayer], wild: bugWild }),
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      expect(bannedSkill(first.state, 'wild')).toBe('common-poke');
      const second = resolveTurn(
        first.state,
        { kind: 'skill', skill: 'common-poke' },
        scripted({ pick: [0], chance: [true, false, true, false], next: [1, 1] }),
      );
      expect(second.events).toContainEqual(
        expect.objectContaining({ type: 'move', side: 'wild', skill: 'common-spare' }),
      );

      expect(
        chooseWildSkill(wild({ skills: ['common-poke'] }), scripted({ pick: [0] }), 'common-poke'),
      ).toBe('common-poke');
    });
  });

  describe('连续出招后强制休息 rest-after（027 浓缩咖啡魔）', () => {
    it('连续出招 3 回合后，第 4 回合休息一回合（事件「喝完了，得歇一回合」），之后照常', () => {
      // 027 快，每回合先出手；两边都只摸鱼（满血时不回血），所以只看出招和休息
      let state = battle({
        player: [fighter({ skills: ['common-slack'], stats: { hp: 300, atk: 10, def: 10, spd: 1 } })],
        wild: wild({ creatureId: '027', skills: ['common-slack'], stats: { hp: 300, atk: 10, def: 10, spd: 20 } }),
      });
      const rng = scripted({
        pick: [0, 0, 0, 0],
        // 第 1–3 回合：027 命中 + 我方命中；第 4 回合 027 休息，只剩我方命中
        chance: [true, true, true, true, true, true, true],
      });
      for (const streak of [1, 2, 3]) {
        const r = resolveTurn(state, { kind: 'skill', skill: 'common-slack' }, rng);
        expect(r.state.wild.actedStreak).toBe(streak);
        state = r.state;
      }
      const rest = resolveTurn(state, { kind: 'skill', skill: 'common-slack' }, rng);
      expect(effectTexts(rest.events)).toEqual(['浓缩咖啡魔 喝完了，得歇一回合']);
      expect(moveSides(rest.events)).toEqual(['player']);
      expect(rest.state.wild.actedStreak).toBe(0);
      expect(rng.leftover()).toBe(0);
    });
  });

  describe('随机族群 random-family（017 类型喵）', () => {
    it('开战时从五个族群里随机一个，播报「这场是 …」；克制按这一场的族群算', () => {
      const started = startBattle(
        [{ uid: 'a', creatureId: '017', level: 5, stage: 'alpha', traits: TRAITS, skills: ['common-poke'] }],
        [{ creatureId: '001', level: 5, traits: TRAITS }],
        3,
        at(12),
        scripted({ pick: [2] }), // 第 3 个族群：办公物件系
      );
      expect(started.player[0].family).toBe('office');
      expect(started.wild.family).toBe('bug');

      const { events } = openBattle(started, scripted({}));
      expect(events).toEqual([{ type: 'effect', side: 'player', text: '类型喵 这场是 办公物件系' }]);

      // 玄学系技能：打办公物件系是 0.67，打技术栈系（配置里的族群）是 1
      expect(effectivenessAgainst('mystic-restart', 'office')).toBe(0.67);
      expect(effectivenessAgainst('mystic-restart', 'stack')).toBe(1);
      const hit = useSkill(
        fighter({ creatureId: '001', skills: ['mystic-restart'] }),
        started.player[0],
        'mystic-restart',
        scripted({ chance: [true, false], next: [1] }),
      );
      expect(hit.event.effectiveness).toBe(0.67);
    });
  });
});

describe('个体差异与竞态双子（B8）', () => {
  const EARLY: Traits = { indent: 'space', schedule: 'early', editor: 'Vim' };
  const NIGHT: Traits = { indent: 'space', schedule: 'night', editor: 'Vim' };
  const member = (traits: Traits = TRAITS) => ({
    uid: 'a',
    creatureId: '001',
    level: 5,
    stage: 'alpha' as const,
    traits,
    skills: ['common-poke'],
  });
  const twinWild = (patch: Partial<Fighter> = {}) =>
    wild({ creatureId: '005', level: 5, traits: TRAITS, ...patch });

  describe('作息（D44）', () => {
    it('早起型在 06:00–12:00 开战时四项 ×1.1（向下取整），20:00 不加', () => {
      const morning = startBattle([member(EARLY)], [{ creatureId: '001', level: 5, traits: EARLY }], 3, at(7), createRng(1));
      expect(morning.player[0].stats).toEqual({
        hp: Math.floor(calcStats('001', 5, 'alpha', EARLY).hp * 1.1),
        atk: Math.floor(calcStats('001', 5, 'alpha', EARLY).atk * 1.1),
        def: Math.floor(calcStats('001', 5, 'alpha', EARLY).def * 1.1),
        spd: Math.floor(calcStats('001', 5, 'alpha', EARLY).spd * 1.1),
      });
      expect(morning.wild.stats.atk).toBe(Math.floor(calcStats('001', 5, 'alpha', EARLY).atk * 1.1));

      const evening = startBattle([member(EARLY)], [{ creatureId: '001', level: 5, traits: EARLY }], 3, at(20), createRng(1));
      expect(evening.player[0].stats).toEqual(calcStats('001', 5, 'alpha', EARLY));
    });

    it('夜猫型跨午夜：01:00 加，12:00 不加', () => {
      const late = startBattle([member(NIGHT)], [{ creatureId: '001', level: 5, traits: NIGHT }], 3, at(1), createRng(1));
      expect(late.player[0].stats.spd).toBe(Math.floor(calcStats('001', 5, 'alpha', NIGHT).spd * 1.1));
      const noon = startBattle([member(NIGHT)], [{ creatureId: '001', level: 5, traits: NIGHT }], 3, at(12), createRng(1));
      expect(noon.player[0].stats).toEqual(calcStats('001', 5, 'alpha', NIGHT));
    });

    it('早起型的我方精灵在 08:00 开战时，日志里有「精神抖擞」；窗口外不写', () => {
      const started = startBattle([member(EARLY)], [{ creatureId: '001', level: 5, traits: TRAITS }], 3, at(8), createRng(1));
      const { events } = openBattle(started, createRng(1));
      expect(events).toContainEqual({ type: 'effect', side: 'player', text: '警告虫 是早起型，精神抖擞' });

      const noon = startBattle([member(EARLY)], [{ creatureId: '001', level: 5, traits: TRAITS }], 3, at(12), createRng(1));
      expect(openBattle(noon, createRng(1)).events.filter((e) => e.type === 'effect')).toEqual([]);
    });

    it('夜猫型在 01:00 开战时写「越夜越强」，野生也一样', () => {
      const started = startBattle([member(NIGHT)], [{ creatureId: '001', level: 5, traits: NIGHT }], 3, at(1), createRng(1));
      expect(openBattle(started, createRng(1)).events).toContainEqual({
        type: 'effect',
        side: 'player',
        text: '警告虫 是夜猫型，越夜越强',
      });
    });
  });

  describe('替补与竞态双子', () => {
    it('野生方 2 只：第一只在场，第二只进替补席', () => {
      const state = startBattle(
        [member()],
        [
          { creatureId: '005', level: 5, traits: TRAITS },
          { creatureId: '005', level: 7, traits: NIGHT },
        ],
        3,
        at(12),
        createRng(1),
      );
      expect(state.wild.level).toBe(5);
      expect(state.wildBench.map((f) => f.level)).toEqual([7]);
      expect(state.wildDone).toEqual([]);
    });

    it('在场的野生倒下：替补上场（wild-switch），战斗继续、没有 win；替补也倒下才 win，两只的经验都算', () => {
      const first = twinWild({ hp: 1 });
      const second = twinWild({ hp: 1, traits: NIGHT, level: 6 });
      const state = battle({
        player: [fighter({ uid: 'a', hp: 30, participated: true })],
        wild: first,
        wildBench: [second],
      });

      const turn1 = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, createRng(1));
      expect(turn1.events).toContainEqual({ type: 'faint', side: 'wild' });
      expect(turn1.events).toContainEqual({ type: 'wild-switch' });
      expect(turn1.events.some((e) => e.type === 'end')).toBe(false);
      expect(turn1.state.result).toBeNull();
      expect(turn1.state.wild.level).toBe(6);
      expect(turn1.state.wildBench).toEqual([]);
      expect(turn1.state.wildDone).toEqual([
        { creatureId: '005', level: 5, traits: TRAITS, captured: false },
      ]);
      // 替补刚上场的这回合不挨招：野生没有出手
      expect(turn1.events.some((e) => e.type === 'move' && e.side === 'wild')).toBe(false);

      const turn2 = resolveTurn(turn1.state, { kind: 'skill', skill: 'common-poke' }, createRng(1));
      expect(turn2.state.result).toBe('win');
      expect(turn2.state.wildDone).toHaveLength(2);
      const expEach = expGain('005', 5);
      expect(battleRewards(turn2.state)).toEqual([{ uid: 'a', exp: expEach + expGain('005', 6) }]);
    });

    it('倒下的那一招的附加效果不结算到替补身上（「粘住」不会让替补减速）', () => {
      const first = twinWild({ hp: 1 });
      const second = twinWild({ hp: 30 });
      const state = battle({
        player: [fighter({ hp: 30, skills: ['office-sticky-trap'] })],
        wild: first,
        wildBench: [second],
      });
      const { state: next } = resolveTurn(state, { kind: 'skill', skill: 'office-sticky-trap' }, createRng(1));
      expect(next.wild.level).toBe(5);
      expect(next.wild.statuses).toEqual([]);
    });

    it('战斗中抓到在场的那只，替补接着上场：捕捉机会重置为 3，战斗继续，不算胜利', () => {
      const state = battle({
        player: [fighter({ hp: 30 })],
        wild: twinWild(),
        wildBench: [twinWild({ traits: NIGHT })],
        attemptsLeft: 1,
      });
      const { state: next, events } = resolveTurn(state, { kind: 'capture', hit: true }, createRng(1));
      expect(events).toContainEqual({ type: 'capture', hit: true, attemptsLeft: 0 });
      expect(events).toContainEqual({ type: 'wild-switch' });
      expect(next.result).toBeNull();
      expect(next.attemptsLeft).toBe(spawnConfig.attempts);
      expect(next.wild.traits.schedule).toBe('night');
      expect(next.wildBench).toEqual([]);
      expect(next.wildDone).toEqual([
        { creatureId: '005', level: 5, traits: TRAITS, captured: true },
      ]);
      // 替补刚上场，这回合野生不出手
      expect(events.some((e) => e.type === 'move' && e.side === 'wild')).toBe(false);
    });

    it('战斗中抓到在场的那只，没有替补：caught，战斗结束', () => {
      const state = battle({ player: [fighter({ hp: 30 })], wild: twinWild() });
      const { state: next, events } = resolveTurn(state, { kind: 'capture', hit: true }, createRng(1));
      expect(next.result).toBe('caught');
      expect(events.at(-1)).toEqual({ type: 'end', result: 'caught' });
      expect(next.wildDone).toEqual([{ creatureId: '005', level: 5, traits: TRAITS, captured: true }]);
    });

    it('替补还在时，最后一次机会没中：逃跑，两只（或剩下的一只）一起跑掉', () => {
      const state = battle({
        player: [fighter({ hp: 30 })],
        wild: twinWild(),
        wildBench: [twinWild()],
        attemptsLeft: 1,
      });
      const { state: next } = resolveTurn(state, { kind: 'capture', hit: false }, createRng(1));
      expect(next.result).toBe('escaped');
    });
  });
});

describe('C3：野生方带阶段、技能和 uid（PvP 防守方）', () => {
  const member = (skills: string[]) => ({
    uid: 'attacker-1',
    creatureId: '001',
    level: 5,
    stage: 'alpha' as const,
    traits: TRAITS,
    skills,
  });

  it('野生方 3 只可以开战，第一只在场，另外两只进替补席', () => {
    const wildDef = { creatureId: '001', level: 5, traits: TRAITS };
    const state = startBattle(
      [member(['common-poke'])],
      [wildDef, wildDef, wildDef],
      3,
      at(12),
      createRng(1),
    );
    expect(state.wildBench).toHaveLength(2);
  });

  it('WildSpec 带 stage 时按阶段算属性；不带时按 alpha（和原来一样）', () => {
    const base = { creatureId: '001', level: 10, traits: TRAITS };
    const alpha = startBattle([member(['common-poke'])], [base], 3, at(12), createRng(1));
    const rc = startBattle(
      [member(['common-poke'])],
      [{ ...base, stage: 'rc' }],
      3,
      at(12),
      createRng(1),
    );
    expect(alpha.wild.stats).toEqual(calcStats('001', 10, 'alpha', TRAITS));
    expect(rc.wild.stats).toEqual(calcStats('001', 10, 'rc', TRAITS));
    expect(rc.wild.stats.hp).toBeGreaterThan(alpha.wild.stats.hp);
  });

  it('WildSpec 带 skills 时用它们，不带时用 defaultLoadout', () => {
    const base = { creatureId: '001', level: 10, traits: TRAITS };
    const custom = startBattle(
      [member(['common-poke'])],
      [{ ...base, skills: ['common-poke'] }],
      3,
      at(12),
      createRng(1),
    );
    const fallback = startBattle([member(['common-poke'])], [base], 3, at(12), createRng(1));
    expect(custom.wild.skills).toEqual(['common-poke']);
    expect(fallback.wild.skills).toEqual(defaultLoadout('001', 10, TRAITS));
  });

  it('WildSpec 带 uid 时 Fighter.uid 就是它；野生方出招的事件 side 仍是 wild', () => {
    const base = { creatureId: '001', level: 5, traits: TRAITS, uid: 'defender-1' };
    let state = startBattle([member(['common-poke'])], [base], 3, at(12), createRng(3));
    expect(state.wild.uid).toBe('defender-1');
    // 双方都出招若干回合，两方的 move 事件都要带对的 side（以前是按 uid 判断，带了 uid 的野生方会被标成 player）
    const rng = createRng(3);
    const sides = new Set<string>();
    for (let turn = 0; turn < 6 && state.result === null && !state.needSwitch; turn++) {
      const result = resolveTurn(state, { kind: 'skill', skill: 'common-poke' }, rng);
      for (const event of result.events) {
        if (event.type === 'move') sides.add(event.side);
      }
      state = result.state;
    }
    expect([...sides].sort()).toEqual(['player', 'wild']);
  });
});
