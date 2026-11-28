import { describe, expect, it } from 'vitest';
import type { Traits } from './individual';
import { createRng } from './rng';
import { defaultLoadout } from './stats';
import { simulatePvp, type PvpEntrant } from './pvp';
import type { TeamMember } from './battle';

const TRAITS: Traits = { indent: 'space', schedule: 'early', editor: 'Vim' };

/** 一只我方队员：技能默认取该等级的出战技能，除非调用方指定。 */
function entrant(
  uid: string,
  creatureId: string,
  level: number,
  options: { stage?: TeamMember['stage']; skills?: string[]; shiny?: boolean } = {},
): PvpEntrant {
  const skills = options.skills ?? defaultLoadout(creatureId, level, TRAITS);
  return {
    member: {
      uid,
      creatureId,
      level,
      stage: options.stage ?? 'alpha',
      traits: TRAITS,
      skills,
    },
    shiny: options.shiny ?? false,
  };
}

const NOW = Date.UTC(2026, 10, 28, 12, 0);

describe('simulatePvp（C3，S18）', () => {
  it('同一个种子跑两次，结果完全一样', () => {
    const attacker = [entrant('a1', '001', 10), entrant('a2', '002', 12)];
    const defender = [entrant('d1', '003', 11), entrant('d2', '004', 9)];
    const first = simulatePvp(attacker, defender, NOW, createRng(42));
    const second = simulatePvp(attacker, defender, NOW, createRng(42));
    expect(second).toEqual(first);
  });

  it('挑战方明显碾压：挑战方赢（attacker）；反过来防守方赢（defender）', () => {
    const strong = [entrant('a1', '001', 60, { stage: 'lts' })];
    const weak = [entrant('d1', '001', 2)];
    expect(simulatePvp(strong, weak, NOW, createRng(1)).result).toBe('attacker');
    expect(simulatePvp(weak, strong, NOW, createRng(1)).result).toBe('defender');
  });

  it('双方都只会「摸鱼」（只回复、不造成伤害）：30 回合打不完，平局（draw）', () => {
    const attacker = [entrant('a1', '001', 10, { skills: ['common-slack'] })];
    const defender = [entrant('d1', '002', 10, { skills: ['common-slack'] })];
    const record = simulatePvp(attacker, defender, NOW, createRng(5));
    expect(record.result).toBe('draw');
    expect(record.turns).toBe(30);
  });

  it('第一步是 open，之后每个回合是 turn，倒下后选人是 next；最后一个事件是 end', () => {
    const record = simulatePvp(
      [entrant('a1', '001', 20), entrant('a2', '002', 20)],
      [entrant('d1', '003', 20)],
      NOW,
      createRng(9),
    );
    expect(record.steps[0].kind).toBe('open');
    expect(
      record.steps.slice(1).every((step) => step.kind === 'turn' || step.kind === 'next'),
    ).toBe(true);
    const last = record.steps[record.steps.length - 1].events;
    expect(last[last.length - 1]).toEqual({
      type: 'end',
      result: expectedEngineResult(record.result),
    });
  });

  it('战报里带每只的样子：挑战方按队伍顺序，防守方按替补顺序（第一只先上场），最大体力是开战时的', () => {
    const attacker = [entrant('a1', '001', 10, { shiny: true }), entrant('a2', '002', 12)];
    const defender = [entrant('d1', '003', 11), entrant('d2', '004', 9, { stage: 'rc' })];
    const record = simulatePvp(attacker, defender, NOW, createRng(3));
    expect(record.attacker.map((view) => view.uid)).toEqual(['a1', 'a2']);
    expect(record.attacker[0]).toMatchObject({ creatureId: '001', level: 10, shiny: true });
    expect(record.defender.map((view) => view.uid)).toEqual(['d1', 'd2']);
    expect(record.defender[1]).toMatchObject({ stage: 'rc', level: 9 });
    expect(record.attacker.every((view) => view.maxHp > 0)).toBe(true);
    expect(record.defender.every((view) => view.maxHp > 0)).toBe(true);
    expect(record.startedAt).toBe(NOW);
  });

  it('两边都是 1–3 只：0 只或 4 只抛 RangeError', () => {
    const one = [entrant('a1', '001', 5)];
    const four = [1, 2, 3, 4].map((n) => entrant(`x${n}`, '001', 5));
    expect(() => simulatePvp([], one, NOW, createRng(1))).toThrow(RangeError);
    expect(() => simulatePvp(one, four, NOW, createRng(1))).toThrow(RangeError);
    expect(() => simulatePvp(four, one, NOW, createRng(1))).toThrow(RangeError);
    expect(() => simulatePvp(one, [...one, ...one], NOW, createRng(1))).not.toThrow();
  });

  it('防守方的替补按顺序上场：wild-switch 事件的次数等于倒下的防守方数（最多 2 次）', () => {
    const attacker = [entrant('a1', '001', 60, { stage: 'lts' })];
    const defender = [entrant('d1', '001', 3), entrant('d2', '001', 3), entrant('d3', '001', 3)];
    const record = simulatePvp(attacker, defender, NOW, createRng(11));
    expect(record.result).toBe('attacker');
    const switches = record.steps
      .flatMap((step) => step.events)
      .filter((event) => event.type === 'wild-switch').length;
    expect(switches).toBe(2);
  });
});

/** 引擎里 end 事件用的结局：挑战方赢是 win，防守方赢是 lose，平局是 timeout。 */
function expectedEngineResult(
  result: 'attacker' | 'defender' | 'draw',
): 'win' | 'lose' | 'timeout' {
  switch (result) {
    case 'attacker':
      return 'win';
    case 'defender':
      return 'lose';
    case 'draw':
      return 'timeout';
  }
}

describe('借用检查（C3）：挑战方只剩禁用的招式', () => {
  it('防守方是借用检查蟹（014）、挑战方只有一招：不会因为借用检查报错，多个种子都能打完', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const attacker = [entrant('a1', '001', 20, { skills: ['common-poke'] })];
      const defender = [entrant('d1', '014', 20)];
      const record = simulatePvp(attacker, defender, NOW, createRng(seed));
      expect(['attacker', 'defender', 'draw']).toContain(record.result);
      expect(record.steps.length).toBeGreaterThan(1);
    }
  });
});
