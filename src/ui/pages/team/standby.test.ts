import { describe, expect, it } from 'vitest';
import type { Individual } from '../../../core/save';
import { defaultLoadout, skillsKnownAt } from '../../../core/stats';
import { creatures } from '../../../data/creatures';
import {
  defaultStandbyFilter,
  standbyCount,
  standbyGroups,
  type StandbyFilter,
  type StandbyGroup,
} from './standby';

const NOW = 1_000;

/** 按名字找精灵编号：名字来自配置，测试里不写死编号。 */
function idOf(name: string): string {
  const found = creatures.find((c) => c.name === name);
  if (found === undefined) {
    throw new Error(`找不到精灵 ${name}`);
  }
  return found.id;
}

/** 一只个体，字段照 src/core/team.test.ts 的写法；技能按等级算出来。 */
function individual(uid: string, name: string, level: number, caughtAt = NOW): Individual {
  const creatureId = idOf(name);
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

/** 组的结构只留编号和 uid，好比较。 */
function shapeOf(groups: StandbyGroup[]) {
  return groups.map((group) => ({
    creatureId: group.creatureId,
    best: group.best.uid,
    rest: group.rest.map((item) => item.uid),
  }));
}

/** 筛选后所有个体的 uid，按界面上从上到下的顺序（每组 best 在前）。 */
function uidsOf(collection: Individual[], list: string[], filter: StandbyFilter): string[] {
  return standbyGroups(collection, list, filter).flatMap((group) => [
    group.best.uid,
    ...group.rest.map((item) => item.uid),
  ]);
}

/** 只按关键字筛（族群全部）。 */
function byQuery(query: string): StandbyFilter {
  return { query, family: 'all' };
}

describe('defaultStandbyFilter', () => {
  it('关键字为空，族群全部', () => {
    expect(defaultStandbyFilter()).toEqual({ query: '', family: 'all' });
  });
});

describe('standbyGroups 同种叠放', () => {
  const none = defaultStandbyFilter();

  it('名单上的个体不出现', () => {
    const collection = [individual('a', '警告虫', 3), individual('b', '缩进蛇', 9)];
    expect(shapeOf(standbyGroups(collection, ['a'], none))).toEqual([
      { creatureId: idOf('缩进蛇'), best: 'b', rest: [] },
    ]);
  });

  it('同种叠成一组，best 是等级最高的', () => {
    const collection = [individual('low', '警告虫', 5), individual('high', '警告虫', 9)];
    expect(shapeOf(standbyGroups(collection, [], none))).toEqual([
      { creatureId: idOf('警告虫'), best: 'high', rest: ['low'] },
    ]);
  });

  it('同等级取 caughtAt 早的为 best', () => {
    const collection = [
      individual('late', '警告虫', 7, 300),
      individual('early', '警告虫', 7, 100),
    ];
    expect(shapeOf(standbyGroups(collection, [], none))).toEqual([
      { creatureId: idOf('警告虫'), best: 'early', rest: ['late'] },
    ]);
  });

  it('rest 的顺序和个体顺序一致：等级从高到低，同等级早的在前', () => {
    const collection = [
      individual('c1', '警告虫', 4, 10),
      individual('c2', '警告虫', 8, 50),
      individual('c3', '警告虫', 8, 20),
      individual('c4', '警告虫', 6, 30),
      individual('c5', '警告虫', 8, 40),
    ];
    expect(shapeOf(standbyGroups(collection, [], none))).toEqual([
      { creatureId: idOf('警告虫'), best: 'c3', rest: ['c5', 'c2', 'c4', 'c1'] },
    ]);
  });

  it('组和组之间按各自 best 排，不看 rest', () => {
    const collection = [
      individual('w-best', '警告虫', 12),
      individual('w-rest', '警告虫', 2),
      individual('s', '缩进蛇', 10),
      individual('o', '卡纸兽', 6),
    ];
    expect(shapeOf(standbyGroups(collection, [], none))).toEqual([
      { creatureId: idOf('警告虫'), best: 'w-best', rest: ['w-rest'] },
      { creatureId: idOf('缩进蛇'), best: 's', rest: [] },
      { creatureId: idOf('卡纸兽'), best: 'o', rest: [] },
    ]);
  });

  it('best 上阵以后，组里的下一只变成 best', () => {
    const collection = [individual('high', '警告虫', 9), individual('low', '警告虫', 5)];
    expect(shapeOf(standbyGroups(collection, ['high'], none))).toEqual([
      { creatureId: idOf('警告虫'), best: 'low', rest: [] },
    ]);
  });
});

describe('standbyGroups 关键字', () => {
  const collection = [
    individual('vim', 'Vim 隐士', 5),
    individual('snake', '缩进蛇', 5),
    individual('bug', '警告虫', 5),
  ];

  it('名字包含，大小写不敏感', () => {
    expect(uidsOf(collection, [], byQuery('vim'))).toEqual(['vim']);
    expect(uidsOf(collection, [], byQuery('VIM'))).toEqual(['vim']);
    expect(uidsOf(collection, [], byQuery('隐士'))).toEqual(['vim']);
  });

  it('编号：#和不带 # 的都能匹配', () => {
    expect(uidsOf(collection, [], byQuery(`#${idOf('缩进蛇')}`))).toEqual(['snake']);
    expect(uidsOf(collection, [], byQuery(idOf('缩进蛇')))).toEqual(['snake']);
  });

  it('首尾空格忽略', () => {
    expect(uidsOf(collection, [], byQuery('  缩进蛇 '))).toEqual(['snake']);
    expect(uidsOf(collection, [], byQuery(` #${idOf('警告虫')} `))).toEqual(['bug']);
  });

  it('只有空格等于没有关键字，不筛', () => {
    expect(uidsOf(collection, [], byQuery('   '))).toEqual(['vim', 'snake', 'bug']);
  });

  it('不匹配时返回空', () => {
    expect(uidsOf(collection, [], byQuery('zzz 不存在'))).toEqual([]);
  });
});

describe('standbyGroups 族群', () => {
  const collection = [
    individual('bug', '警告虫', 5),
    individual('office', '卡纸兽', 5),
    individual('life', '咖啡因精', 5),
  ];

  it('只留这个族群', () => {
    const office: StandbyFilter = { query: '', family: 'office' };
    expect(uidsOf(collection, [], office)).toEqual(['office']);
  });

  it("'all' 不筛", () => {
    const all: StandbyFilter = { query: '', family: 'all' };
    expect(uidsOf(collection, [], all)).toEqual(['bug', 'office', 'life']);
  });

  it('关键字和族群同时生效（两个条件都要满足）', () => {
    // 「警告虫」名字匹配，但它是 bug 系：选 office 时要被筛掉，选 bug 时留下
    expect(uidsOf(collection, [], { query: '警告', family: 'office' })).toEqual([]);
    expect(uidsOf(collection, [], { query: '警告', family: 'bug' })).toEqual(['bug']);
  });
});

describe('standbyCount', () => {
  it('数的是待命个体（重复的各算一只），不受筛选影响', () => {
    const collection = [
      individual('w1', '警告虫', 3),
      individual('w2', '警告虫', 4),
      individual('w3', '警告虫', 5),
      individual('s', '缩进蛇', 6),
    ];
    const list = ['w3'];
    expect(standbyCount(collection, list)).toBe(3);
    expect(standbyGroups(collection, list, byQuery('zzz 不存在'))).toEqual([]);
    expect(standbyCount(collection, list)).toBe(3);
  });

  it('名单上的个体不算', () => {
    const collection = [individual('a', '警告虫', 3), individual('b', '缩进蛇', 4)];
    expect(standbyCount(collection, ['a', 'b'])).toBe(0);
  });
});
