import { describe, expect, it } from 'vitest';
import { defaultLoadout } from '../core/stats';
import { newSave, type Individual, type SaveV1 } from '../core/save';
import { createRng } from '../core/rng';
import { currentTeam } from './team';

/** 手填一只收藏里的个体。 */
function individual(uid: string, creatureId: string, level: number, caughtAt: number): Individual {
  return {
    uid,
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt,
    location: 'workspace',
  };
}

/** 只替换收藏的存档（其余部分是新存档）。 */
function saveWith(collection: Individual[]): SaveV1 {
  return { ...newSave(0, createRng(1)), collection };
}

describe('currentTeam 临时队伍', () => {
  it('取等级最高的 3 只', () => {
    const save = saveWith([
      individual('a', '001', 3, 1),
      individual('b', '002', 9, 2),
      individual('c', '003', 7, 3),
      individual('d', '004', 12, 4),
      individual('e', '005', 1, 5),
    ]);
    expect(currentTeam(save).map((m) => m.uid)).toEqual(['d', 'b', 'c']);
  });

  it('同等级按 caughtAt 早的在前', () => {
    const save = saveWith([
      individual('late', '001', 9, 500),
      individual('early', '002', 9, 100),
      individual('mid', '003', 9, 300),
      individual('low', '004', 2, 0),
    ]);
    expect(currentTeam(save).map((m) => m.uid)).toEqual(['early', 'mid', 'late']);
  });

  it('少于 3 只时有几只取几只，没有就是空队伍', () => {
    const two = saveWith([individual('a', '001', 5, 1), individual('b', '002', 6, 2)]);
    expect(currentTeam(two).map((m) => m.uid)).toEqual(['b', 'a']);
    expect(currentTeam(saveWith([]))).toEqual([]);
  });

  it('技能等于 defaultLoadout，个体和存档本身不被修改', () => {
    const items = [individual('a', '030', 5, 1), individual('b', '015', 20, 2)];
    const save = saveWith(items);
    const before = structuredClone(save);

    const team = currentTeam(save);
    expect(team[0]).toEqual({
      uid: 'b',
      creatureId: '015',
      level: 20,
      skills: defaultLoadout('015', 20),
    });
    expect(team[1].skills).toEqual(defaultLoadout('030', 5));
    expect(save).toEqual(before);
  });
});
