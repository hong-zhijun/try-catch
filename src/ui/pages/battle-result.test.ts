import { describe, expect, it } from 'vitest';
import { viewResult } from './battle-result';

const battle = (result: 'attacker' | 'defender' | 'draw') => ({
  result,
  attacker: { id: 1 },
  defender: { id: 2 },
});

describe('viewResult：从看的人的角度', () => {
  it('我是挑战方：挑战方赢是胜，防守方赢是负', () => {
    expect(viewResult(battle('attacker'), 1)).toBe('win');
    expect(viewResult(battle('defender'), 1)).toBe('lose');
  });

  it('我是防守方：防守方赢是胜，挑战方赢是负', () => {
    expect(viewResult(battle('defender'), 2)).toBe('win');
    expect(viewResult(battle('attacker'), 2)).toBe('lose');
  });

  it('平局对谁都是平', () => {
    expect(viewResult(battle('draw'), 1)).toBe('draw');
    expect(viewResult(battle('draw'), 2)).toBe('draw');
  });
});
