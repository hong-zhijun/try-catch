import { describe, expect, it } from 'vitest';
import type { Traits } from '../../../core/individual';
import { simulatePvp, type PvpEntrant } from '../../../core/pvp';
import { createRng } from '../../../core/rng';
import { defaultLoadout } from '../../../core/stats';
import { replayFinal, replayStart } from './replay-frame';

const TRAITS: Traits = { indent: 'space', schedule: 'early', editor: 'Vim' };

function entrant(uid: string, creatureId: string, level: number): PvpEntrant {
  return {
    member: {
      uid,
      creatureId,
      level,
      stage: 'alpha',
      traits: TRAITS,
      skills: defaultLoadout(creatureId, level, TRAITS),
    },
    shiny: false,
  };
}

describe('战报回放的画面（replay-frame）', () => {
  it('开战画面：双方满血，两边第一只在场，日志是空的', () => {
    const record = simulatePvp(
      [entrant('a1', '001', 10), entrant('a2', '002', 12)],
      [entrant('d1', '003', 11), entrant('d2', '004', 9)],
      0,
      createRng(4),
    );
    const start = replayStart(record);
    expect(start.hp.player).toEqual(record.attacker.map((view) => view.maxHp));
    expect(start.hp.wild).toBe(record.defender[0].maxHp);
    expect(start.hp.active).toBe(0);
    expect(start.defender).toBe(0);
    expect(start.log).toEqual([]);
  });

  it('整场算完（跳过用）：挑战方赢时防守方的替补全部上过场，最后一只体力为 0', () => {
    const record = simulatePvp(
      [entrant('a1', '001', 60)],
      [entrant('d1', '001', 3), entrant('d2', '001', 3), entrant('d3', '001', 3)],
      0,
      createRng(8),
    );
    expect(record.result).toBe('attacker');
    const final = replayFinal(record);
    expect(final.defender).toBe(2);
    expect(final.hp.wild).toBe(0);
    expect(final.log.length).toBeGreaterThan(0);
    expect(final.log[final.log.length - 1]).toMatch(/defeated|离开/);
  });

  it('整场算完：防守方赢时挑战方全部倒下（体力为 0）', () => {
    const record = simulatePvp(
      [entrant('a1', '001', 3)],
      [entrant('d1', '001', 60)],
      0,
      createRng(8),
    );
    expect(record.result).toBe('defender');
    const final = replayFinal(record);
    expect(final.hp.player.every((hp) => hp === 0)).toBe(true);
  });

  it('平局：30 回合后双方都还有体力（只用摸鱼）', () => {
    const slack = {
      ...entrant('a1', '001', 10),
      member: { ...entrant('a1', '001', 10).member, skills: ['common-slack'] },
    };
    const other = {
      ...entrant('d1', '002', 10),
      member: { ...entrant('d1', '002', 10).member, skills: ['common-slack'] },
    };
    const record = simulatePvp([slack], [other], 0, createRng(2));
    expect(record.result).toBe('draw');
    const final = replayFinal(record);
    expect(final.hp.player[0]).toBeGreaterThan(0);
    expect(final.hp.wild).toBeGreaterThan(0);
  });
});
