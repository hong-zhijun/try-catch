import { describe, expect, it } from 'vitest';
import type { Job } from '../../../core/dispatch';
import { createRng } from '../../../core/rng';
import { newSave, type Individual, type SaveV10 } from '../../../core/save';
import { creatures } from '../../../data/creatures';
import { skills } from '../../../data/skills';
import type { FamilyId } from '../../../data/types';
import {
  counterOf,
  memberMark,
  recommendPicks,
  resistedBy,
  skillFamilies,
  sturdyAgainst,
  threatenedBy,
} from './incident-hints';

/** Bug 系 Boss 的一套招：两个 Bug 系、一个通用。 */
const BUG_SKILLS = ['bug-null-ref', 'common-blame', 'bug-stack-overflow'];

function skillOf(family: FamilyId): string {
  const skill = skills.find((item) => item.family === family);
  if (skill === undefined) throw new Error(`没有 ${family} 系技能`);
  return skill.id;
}

function creatureOf(family: FamilyId): string {
  const creature = creatures.find((item) => item.family === family && item.special === undefined);
  if (creature === undefined) throw new Error(`没有 ${family} 系精灵`);
  return creature.id;
}

function saveWith(items: Partial<Individual>[], team: string[] = []): SaveV10 {
  const base = newSave(0, createRng(1));
  const template = base.collection[0];
  return {
    ...base,
    collection: items.map((item, index) => ({ ...template, uid: `u${index}`, ...item })),
    team,
  };
}

describe('克制关系', () => {
  it('Bug 系：续命系克制它，技术栈系的技能打它不疼', () => {
    expect(counterOf('bug')).toBe('life');
    expect(resistedBy('bug')).toBe('stack');
  });

  it('它的招：通用技能不算族群；怕它的是技术栈系，扛得住的是续命系', () => {
    expect(skillFamilies(BUG_SKILLS)).toEqual(['bug']);
    expect(threatenedBy(BUG_SKILLS)).toEqual(['stack']);
    expect(sturdyAgainst(BUG_SKILLS)).toEqual(['life']);
    expect(threatenedBy(['common-blame'])).toEqual([]);
  });
});

describe('队员标记', () => {
  it('带着克制技能的写技能名；族群怕它的招的标出来', () => {
    const lifeSkill = skillOf('life');
    expect(
      memberMark({ creatureId: creatureOf('life'), loadout: [lifeSkill] }, 'bug', BUG_SKILLS),
    ).toEqual({
      counterSkill: skills.find((item) => item.id === lifeSkill)?.name,
      threatened: false,
    });
    expect(
      memberMark({ creatureId: creatureOf('stack'), loadout: ['common-poke'] }, 'bug', BUG_SKILLS),
    ).toEqual({ counterSkill: null, threatened: true });
  });
});

describe('推荐上阵', () => {
  it('只挑带着克制技能的；不怕它的招的排前面，再按等级；最多取几只；标出已上阵的', () => {
    const lifeSkill = skillOf('life');
    const save = saveWith(
      [
        { creatureId: creatureOf('stack'), level: 50, loadout: [lifeSkill] }, // 怕它的招
        { creatureId: creatureOf('life'), level: 20, loadout: [lifeSkill] },
        { creatureId: creatureOf('life'), level: 30, loadout: [lifeSkill] },
        { creatureId: creatureOf('life'), level: 60, loadout: ['common-poke'] }, // 没带克制技能
      ],
      ['u1'],
    );
    const picks = recommendPicks(save, 'bug', BUG_SKILLS, 3);
    expect(picks.map((pick) => pick.individual.uid)).toEqual(['u2', 'u1', 'u0']);
    expect(picks.map((pick) => pick.inTeam)).toEqual([false, true, false]);
    expect(recommendPicks(save, 'bug', BUG_SKILLS, 2)).toHaveLength(2);
  });

  it('打工中的不推荐', () => {
    const lifeSkill = skillOf('life');
    const save = saveWith([{ creatureId: creatureOf('life'), level: 30, loadout: [lifeSkill] }]);
    const working: SaveV10 = {
      ...save,
      dispatch: {
        ...save.dispatch,
        // 只用到 uids：工单本身随便放一个
        jobs: [{ ticket: {} as Job['ticket'], uids: ['u0'], startedAt: 0, endsAt: 1, chance: 1 }],
      },
    };
    expect(recommendPicks(working, 'bug', BUG_SKILLS, 3)).toEqual([]);
  });
});
