import { describe, expect, it } from 'vitest';
import { addCaught, newSave, type Individual, type SaveV10 } from '../core/save';
import { createRng } from '../core/rng';
import { defaultLoadout } from '../core/stats';
import { teamMembers } from './team';

const NOW = 1_000;

/** 手填一只收藏里的个体，技能用出战技能（loadout）。 */
function individual(uid: string, creatureId: string, level: number, loadout: string[]): Individual {
  return {
    uid,
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    learned: [...loadout, 'common-spare'],
    loadout,
  };
}

/** 只替换收藏和队伍的存档（其余部分是新存档）。 */
function saveWith(collection: Individual[], team: string[]): SaveV10 {
  return { ...newSave(0, createRng(1)), collection, team };
}

describe('teamMembers 队伍成员', () => {
  it('按 save.team 的顺序，不按收藏的顺序', () => {
    const save = saveWith(
      [
        individual('a', '001', 3, ['common-poke']),
        individual('b', '002', 9, ['common-poke']),
        individual('c', '003', 7, ['common-poke']),
      ],
      ['c', 'a', 'b'],
    );
    expect(teamMembers(save).map((m) => m.uid)).toEqual(['c', 'a', 'b']);
  });

  it('技能取每只个体的 loadout，而不是 defaultLoadout', () => {
    const picked = ['bug-typo', 'common-spare'];
    const save = saveWith([individual('a', '001', 10, picked)], ['a']);

    const [member] = teamMembers(save);
    expect(member).toEqual({
      uid: 'a',
      creatureId: '001',
      level: 10,
      stage: 'alpha',
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      skills: picked,
    });
    expect(member.skills).not.toEqual(defaultLoadout('001', 10));
  });

  it('阶段跟着个体走，属性倍率由它决定（B5）', () => {
    const lts: Individual = { ...individual('a', '001', 60, ['common-poke']), stage: 'lts' };
    const [member] = teamMembers(saveWith([lts], ['a']));
    expect(member.stage).toBe('lts');
  });

  it('返回的技能数组是副本，改它不影响存档', () => {
    const save = saveWith([individual('a', '001', 10, ['bug-typo'])], ['a']);
    teamMembers(save)[0].skills.push('common-poke');
    expect(save.collection[0].loadout).toEqual(['bug-typo']);
  });

  it('队伍为空时返回空数组；队伍里找不到的 uid 跳过', () => {
    const save = saveWith([individual('a', '001', 3, ['common-poke'])], ['zzz', 'a']);
    expect(teamMembers(saveWith([], []))).toEqual([]);
    expect(teamMembers(save).map((m) => m.uid)).toEqual(['a']);
  });

  it('新存档的队伍就是开局的蛋', () => {
    const save = addCaught(newSave(NOW, createRng(2)), {
      uid: 'eeeeeeeeeeee',
      creatureId: '001',
      level: 3,
      exp: 0,
      stage: 'alpha',
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      shiny: false,
      caughtAt: NOW,
      location: 'workspace',
      reviewed: false,
    });
    const members = teamMembers(save);
    expect(members.map((m) => m.uid)).toEqual([save.collection[0].uid, 'eeeeeeeeeeee']);
    expect(members[0].skills).toEqual(save.collection[0].loadout);
  });
});
