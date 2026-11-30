import { describe, expect, it } from 'vitest';
import type { Job } from './dispatch';
import { createRng } from './rng';
import { newSave, type Individual, type SaveV10 } from './save';
import { defaultLoadout, skillsKnownAt } from './stats';
import {
  defaultTeam,
  isValidLoadout,
  membersOf,
  TEAM_SIZE,
  withDefense,
  withLoadout,
  withTeam,
} from './team';

const NOW = 1_000;

/** 一只个体，技能字段按等级算出来。 */
function individual(uid: string, creatureId: string, level: number, caughtAt = NOW): Individual {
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
    reviewed: false,
    learned: skillsKnownAt(creatureId, level),
    loadout: defaultLoadout(creatureId, level),
  };
}

/** 收藏换成给定的个体，队伍是前三只。 */
function saveOf(...collection: Individual[]): SaveV10 {
  return {
    ...newSave(0, createRng(1)),
    collection,
    team: collection.slice(0, TEAM_SIZE).map((item) => item.uid),
  };
}

describe('isValidLoadout 出战技能（D17）', () => {
  const learned = ['common-poke', 'bug-typo', 'common-spare', 'bug-memory-leak', 'common-slack'];

  it('1 到 4 个、不重复、都学会了才合法', () => {
    expect(isValidLoadout(learned, ['common-poke'])).toBe(true);
    expect(isValidLoadout(learned, learned.slice(0, 4))).toBe(true);
  });

  it('0 个、超过 4 个、重复、没学会的都不合法', () => {
    expect(isValidLoadout(learned, [])).toBe(false);
    expect(isValidLoadout(learned, learned)).toBe(false);
    expect(isValidLoadout(learned, ['common-poke', 'common-poke'])).toBe(false);
    expect(isValidLoadout(learned, ['stack-refactor'])).toBe(false);
  });
});

describe('defaultTeam 默认队伍（D26）', () => {
  it('等级最高的 3 只，同等级按 caughtAt 早的在前', () => {
    const team = defaultTeam([
      individual('late', '001', 9, 500),
      individual('early', '002', 9, 100),
      individual('mid', '003', 9, 300),
      individual('low', '004', 2, 0),
    ]);
    expect(team).toEqual(['early', 'mid', 'late']);
  });

  it('不足 3 只时有几只取几只', () => {
    expect(defaultTeam([individual('a', '001', 5)])).toEqual(['a']);
    expect(defaultTeam([])).toEqual([]);
  });
});

describe('withTeam 整队替换（D25）', () => {
  const save = saveOf(
    individual('a', '001', 3),
    individual('b', '002', 4),
    individual('c', '003', 5),
    individual('d', '004', 6),
  );

  it('按给定顺序替换队伍，原存档不变', () => {
    const next = withTeam(save, ['c', 'a']);
    expect(next?.team).toEqual(['c', 'a']);
    expect(save.team).toEqual(['a', 'b', 'c']);
  });

  it('允许空队伍，但不能超过 3 只、不能重复、不能有不在收藏里的 uid', () => {
    expect(withTeam(save, [])?.team).toEqual([]);
    expect(withTeam(save, ['a', 'b', 'c', 'd'])).toBeNull();
    expect(withTeam(save, ['a', 'a'])).toBeNull();
    expect(withTeam(save, ['a', 'zzz'])).toBeNull();
  });
});

describe('withLoadout 换技能（D17）', () => {
  const save = saveOf(individual('a', '001', 9), individual('b', '002', 4));

  it('换成学会的技能，只改这一只，原存档不变', () => {
    const next = withLoadout(save, 'a', ['common-poke']);
    expect(next?.collection[0].loadout).toEqual(['common-poke']);
    expect(next?.collection[1]).toBe(save.collection[1]);
    expect(save.collection[0].loadout).toEqual(defaultLoadout('001', 9));
  });

  it('不合法（没学会、数量不对、个体不存在）返回 null', () => {
    expect(withLoadout(save, 'a', ['stack-refactor'])).toBeNull();
    expect(withLoadout(save, 'a', [])).toBeNull();
    expect(
      withLoadout(save, 'a', [
        'common-poke',
        'bug-typo',
        'common-spare',
        'bug-memory-leak',
        'common-slack',
      ]),
    ).toBeNull();
    expect(withLoadout(save, 'zzz', ['common-poke'])).toBeNull();
  });
});

describe('withDefense 防守队（C3，S17）', () => {
  const save = saveOf(
    individual('aaaaaaaaaaaa', '001', 5),
    individual('bbbbbbbbbbbb', '002', 6),
    individual('cccccccccccc', '003', 7),
    individual('dddddddddddd', '004', 8),
  );

  it('整份替换，顺序即防守的顺序；不改出战队伍', () => {
    const next = withDefense(save, ['cccccccccccc', 'aaaaaaaaaaaa']);
    expect(next?.defense).toEqual(['cccccccccccc', 'aaaaaaaaaaaa']);
    expect(next?.team).toEqual(save.team);
  });

  it('可以为空；超过 TEAM_SIZE、重复、不在收藏里都返回 null', () => {
    expect(withDefense(save, [])?.defense).toEqual([]);
    expect(withDefense(save, ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc', 'dddddddddddd'])).toBeNull();
    expect(withDefense(save, ['aaaaaaaaaaaa', 'aaaaaaaaaaaa'])).toBeNull();
    expect(withDefense(save, ['zzzzzzzzzzzz'])).toBeNull();
    expect(TEAM_SIZE).toBe(3);
  });
});

describe('membersOf（C3，原来的 teamMembers）', () => {
  it('按 uids 的顺序取队员，技能用个体自己的出战技能，收藏里找不到的跳过', () => {
    const save = saveOf(
      individual('aaaaaaaaaaaa', '001', 5),
      individual('bbbbbbbbbbbb', '002', 6),
    );
    const members = membersOf(save, ['bbbbbbbbbbbb', 'zzzzzzzzzzzz', 'aaaaaaaaaaaa']);
    expect(members.map((m) => m.uid)).toEqual(['bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
    expect(members[0]).toMatchObject({ creatureId: '002', level: 6, stage: 'alpha' });
    expect(members[0].skills).toEqual(save.collection[1].loadout);
    expect(membersOf(save, [])).toEqual([]);
  });
});

describe('打工中的不能进队伍、防守队（11 文档 W15）', () => {
  /** 收藏里两只：a 正在打工，b 没有。 */
  function withWorker() {
    const base = newSave(NOW, createRng(3));
    const a = individual('aaaaaaaaaaaa', '001', 5);
    const b = individual('bbbbbbbbbbbb', '002', 5);
    const save: SaveV10 = {
      ...base,
      collection: [a, b],
      team: [],
      defense: [],
      dispatch: { ...base.dispatch, jobs: [workingJob([a.uid])] },
    };
    return { a, b, save };
  }

  it('withTeam：名单里有打工中的返回 null；没派出去的照常能上', () => {
    const { a, b, save } = withWorker();
    expect(withTeam(save, [a.uid])).toBeNull();
    expect(withTeam(save, [b.uid, a.uid])).toBeNull();
    expect(withTeam(save, [b.uid])?.team).toEqual([b.uid]);
  });

  it('withDefense：同样返回 null', () => {
    const { a, b, save } = withWorker();
    expect(withDefense(save, [a.uid])).toBeNull();
    expect(withDefense(save, [b.uid])?.defense).toEqual([b.uid]);
  });
});

/** 占位用的进行中工单：派出去的是 uids（只为让这些个体显示为打工中）。 */
function workingJob(uids: string[]): Job {
  return {
    ticket: { id: 'job-1', templateId: 'hotfix', difficulty: 'easy', slots: 1, level: 5, reqs: [] },
    uids,
    startedAt: NOW,
    endsAt: NOW + 1,
    chance: 0.9,
  };
}
