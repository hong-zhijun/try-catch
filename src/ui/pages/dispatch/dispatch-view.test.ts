import { describe, expect, it } from 'vitest';
import type { Job, Requirement, Ticket, WorkRecord } from '../../../core/dispatch';
import type { GrowthReport } from '../../../core/growth';
import { createRng } from '../../../core/rng';
import { newSave, type Individual, type SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { skillFieldsOf } from '../../../core/stats';
import { dispatchCombos, dispatchConfig, type ComboDef } from '../../../data/dispatch';
import type { FamilyId } from '../../../data/types';
import {
  chanceNow,
  comboView,
  crewOf,
  difficultyName,
  difficultyRarity,
  dispatchBlockView,
  dispatchCandidates,
  evolutionNotices,
  foundCount,
  grewOf,
  handsFull,
  isReady,
  jobOfUid,
  levelText,
  membersText,
  pointsName,
  requirementMarks,
  rewardLine,
  settleStamp,
  slotsLine,
  startedTitle,
  titleLine,
  traitsLine,
  traitText,
  workingLabel,
  workLine,
} from './dispatch-view';

const NOW = new Date(2026, 10, 30, 10).getTime();
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** 一只个体：技能按等级算，个体差异默认是早起、空格派、Vim。 */
function ind(uid: string, creatureId: string, extra: Partial<Individual> = {}): Individual {
  const level = extra.level ?? 5;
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
    ...skillFieldsOf(creatureId, level),
    ...extra,
  };
}

function ticket(
  id: string,
  difficulty: Ticket['difficulty'],
  slots: number,
  reqs: Requirement[] = [],
): Ticket {
  return { id, templateId: 'hotfix', difficulty, slots, level: 5, reqs };
}

function job(id: string, uids: string[], endsAt: number): Job {
  return {
    ticket: ticket(id, 'easy', Math.max(1, uids.length)),
    uids,
    startedAt: NOW,
    endsAt,
    chance: 0.9,
  };
}

/** 开局存档（收藏里只有开局的蛋），测试里用覆盖的字段换成需要的收藏、队伍和工单。 */
function saveWith(overrides: Partial<SaveV10>): SaveV10 {
  return { ...newSave(NOW, createRng(1)), ...overrides };
}

/** 工单的今天名单和进行中的工单都用这个结构；这里只关心 jobs 和 board。 */
function dispatchWith(board: Ticket[], jobs: Job[]): SaveV10['dispatch'] {
  return { dayKey: null, board, jobs, found: [] };
}

/** 一个不是 creatureId 本族的族群，用来造不满足的族群要求。 */
function foreignFamily(creatureId: string): FamilyId {
  const own = findCreature(creatureId).family;
  return (['bug', 'stack', 'office', 'life', 'mystic'] as const).find((f) => f !== own) ?? 'bug';
}

const ZERO_WORK: WorkRecord = { shifts: 0, overnight: 0, incidents: 0, failed: 0, combos: 0 };

describe('工单的文案', () => {
  it('难度的中文名和章色（章色借稀有度的颜色）', () => {
    expect(difficultyName('easy')).toBe('简单');
    expect(difficultyName('normal')).toBe('普通');
    expect(difficultyName('hard')).toBe('难');
    expect(difficultyRarity('easy')).toBe('info');
    expect(difficultyRarity('normal')).toBe('warn');
    expect(difficultyRarity('hard')).toBe('error');
  });

  it('时长和人数一行：「4 小时 · 要 2 只」', () => {
    expect(slotsLine(ticket('a', 'normal', 2))).toBe('4 小时 · 要 2 只');
    expect(slotsLine(ticket('b', 'hard', 3))).toBe('12 小时 · 要 3 只');
  });

  it('奖励一行：复用点、每只经验比例、带东西回来的概率（取整）', () => {
    expect(rewardLine('easy')).toBe('+3 复用点 · 每只经验 30% · 5% 带东西回来');
    expect(rewardLine('normal')).toBe('+6 复用点 · 每只经验 50% · 15% 带东西回来');
    expect(rewardLine('hard')).toBe('+12 复用点 · 每只经验 100% · 40% 带东西回来');
  });

  it('派出去的提示：「派出去了，4 小时后回来收工」', () => {
    expect(startedTitle('normal')).toBe('派出去了，4 小时后回来收工');
  });

  it('要求的文字：等级、个体特点（作息、缩进、编辑器）', () => {
    expect(levelText(12)).toBe('全员 Lv.12 以上');
    expect(traitText({ schedule: 'night' })).toBe('要一只夜猫型');
    expect(traitText({ schedule: 'early' })).toBe('要一只早起型');
    expect(traitText({ indent: 'tab' })).toBe('要一只 Tab 派');
    expect(traitText({ indent: 'space' })).toBe('要一只空格派');
    expect(traitText({ editor: 'Vim' })).toBe('要一只用 Vim 的');
  });

  it('个体的特点一行：「夜猫型 · Tab 派 · VS Code」', () => {
    expect(traitsLine({ indent: 'tab', schedule: 'night', editor: 'VS Code' })).toBe(
      '夜猫型 · Tab 派 · VS Code',
    );
  });
});

describe('派人弹窗', () => {
  const own = '011';
  const member = ind('m1', own);
  const familyReq = (creatureId: string): Requirement => ({
    kind: 'family',
    family: findCreature(creatureId).family,
    count: 1,
  });

  it('没有人的时候要求全部不满足（等级也不能因为空名单判成满足）', () => {
    const reqs: Requirement[] = [{ kind: 'level', level: 1 }, familyReq(own)];
    expect(requirementMarks(reqs, [])).toEqual([false, false]);
  });

  it('随选人变化：族群、等级、个体特点各自判断', () => {
    const reqs: Requirement[] = [
      familyReq(own),
      { kind: 'family', family: foreignFamily(own), count: 1 },
      { kind: 'level', level: 5 },
      { kind: 'level', level: 6 },
      { kind: 'trait', trait: { schedule: 'early' } },
      { kind: 'trait', trait: { schedule: 'night' } },
    ];
    expect(requirementMarks(reqs, [member])).toEqual([true, false, true, false, true, false]);
  });

  it('还没有人时成功率写「—」（null），有人了按 chanceOf 取整', () => {
    const plain = ticket('t', 'easy', 1);
    expect(chanceNow(plain, [])).toBeNull();
    expect(chanceNow(plain, [member])).toBe(95);
    const unmet = ticket('t2', 'easy', 1, [{ kind: 'level', level: 99 }]);
    expect(chanceNow(unmet, [member])).toBe(75);
  });

  it('候选名单：去掉出战、防守、交换中、打工中，和这张工单已经选上的', () => {
    const save = saveWith({
      collection: [
        ind('team', '001'),
        ind('def', '002'),
        ind('lock', '003'),
        ind('work', '004'),
        ind('pick', '005'),
        ind('free1', '006'),
        ind('free2', '007'),
      ],
      team: ['team'],
      defense: ['def'],
      dispatch: dispatchWith([], [job('j1', ['work'], NOW + HOUR)]),
    });
    const list = dispatchCandidates(save, ['lock'], ['pick']);
    expect(list.map((item) => item.uid)).toEqual(['free1', 'free2']);
  });

  it('手上满两张就是活满了', () => {
    expect(handsFull(saveWith({}))).toBe(false);
    const full = saveWith({
      dispatch: dispatchWith([], [job('a', [], NOW + HOUR), job('b', [], NOW + HOUR)]),
    });
    expect(handsFull(full)).toBe(true);
    expect(dispatchConfig.maxJobs).toBe(2);
  });
});

describe('进行中和收工', () => {
  const collection = [ind('a', '001'), ind('b', '002')];

  it('crewOf 按派出去的顺序拿到个体，找不到的跳过', () => {
    const save = saveWith({ collection });
    expect(crewOf(save, job('j', ['b', 'gone', 'a'], NOW)).map((item) => item.uid)).toEqual([
      'b',
      'a',
    ]);
  });

  it('到点（now 不小于 endsAt）才能收工', () => {
    const current = job('j', ['a'], NOW + HOUR);
    expect(isReady(current, NOW + HOUR - 1)).toBe(false);
    expect(isReady(current, NOW + HOUR)).toBe(true);
  });

  it('工作台区块：有能收工的先写可以收工（张数）', () => {
    const save = saveWith({
      collection,
      dispatch: dispatchWith(
        [ticket('t', 'easy', 1)],
        [job('ready', ['a'], NOW), job('later', ['b'], NOW + HOUR)],
      ),
    });
    expect(dispatchBlockView(save, NOW)).toEqual({ kind: 'ready', ready: 1 });
  });

  it('工作台区块：没有能收工的，写进行中的张数和最早一张的倒计时', () => {
    const save = saveWith({
      collection,
      dispatch: dispatchWith(
        [ticket('t', 'easy', 1)],
        [job('later', ['a'], NOW + 2 * HOUR), job('early', ['b'], NOW + 3_723_000)],
      ),
    });
    expect(dispatchBlockView(save, NOW)).toEqual({
      kind: 'working',
      jobs: 2,
      countdown: '1:02:03',
    });
  });

  it('工作台区块：没有进行中的，写还有几张工单；都接了写都接了', () => {
    const left = saveWith({
      collection,
      dispatch: dispatchWith([ticket('t1', 'easy', 1), ticket('t2', 'hard', 3)], []),
    });
    expect(dispatchBlockView(left, NOW)).toEqual({ kind: 'board', left: 2 });
    const none = saveWith({ collection, dispatch: dispatchWith([], []) });
    expect(dispatchBlockView(none, NOW)).toEqual({ kind: 'done' });
  });

  it('履历表的「打工中 · 还有 X」，到点了写可以收工', () => {
    expect(workingLabel(job('j', ['a'], NOW + 2 * HOUR + 13 * MINUTE + 5_000), NOW)).toBe(
      '打工中 · 还有 2:13:05',
    );
    expect(workingLabel(job('j', ['a'], NOW), NOW)).toBe('打工中 · 可以收工');
  });

  it('jobOfUid 找到打工的那张工单，没有就是 undefined', () => {
    const save = saveWith({
      collection,
      dispatch: dispatchWith([], [job('j', ['b'], NOW)]),
    });
    expect(jobOfUid(save, 'b')?.ticket.id).toBe('j');
    expect(jobOfUid(save, 'a')).toBeUndefined();
  });
});

describe('履历表的打工经历', () => {
  it('没有经历或全为 0：整行不显示', () => {
    expect(workLine(undefined)).toBeNull();
    expect(workLine(ZERO_WORK)).toBeNull();
  });

  it('为 0 的不写：打工 3 次 · 救火 2 次', () => {
    expect(workLine({ ...ZERO_WORK, shifts: 3, incidents: 2, failed: 1 })).toBe(
      '打工 3 次 · 救火 2 次',
    );
    expect(workLine({ ...ZERO_WORK, shifts: 5, overnight: 1, combos: 2 })).toBe(
      '打工 5 次 · 通宵 1 次',
    );
  });
});

describe('组合彩蛋', () => {
  const friday = dispatchCombos.find((combo) => combo.id === 'friday-legacy');
  const formatWar = dispatchCombos.find((combo) => combo.id === 'format-war');
  if (friday === undefined || formatWar === undefined) {
    throw new Error('组合配置里没有 friday-legacy 或 format-war');
  }

  it('没发现的：??? 加要几只', () => {
    expect(comboView(friday, false)).toEqual({
      id: 'friday-legacy',
      found: false,
      title: '？？？',
      members: null,
      need: 2,
      text: null,
    });
  });

  it('发现过的：名字、成员、那句描述', () => {
    expect(comboView(friday, true)).toEqual({
      id: 'friday-legacy',
      found: true,
      title: '周五下午上线祖传代码',
      members: '周五上线鬼、祖传代码碑',
      need: 2,
      text: friday.text,
    });
  });

  it('成员：每一项的几只用「/」连，项与项之间用「、」', () => {
    expect(membersText(formatWar)).toBe('缩进蛇 / 缩进巨蟒、括号蟹 / 嵌套蟹');
  });

  it('已发现 N / 总数只数配置里有的组合', () => {
    expect(foundCount(['friday-legacy', 'no-such-combo'])).toEqual({
      found: 1,
      total: dispatchCombos.length,
    });
  });

  it('成员写法不依赖配置顺序：一个假的组合也一样拼', () => {
    const fake: ComboDef = {
      id: 'fake',
      name: '假组合',
      members: [['033'], ['032']],
      effect: {},
      text: '',
    };
    expect(membersText(fake)).toBe('周五上线鬼、祖传代码碑');
  });
});

describe('收工结果', () => {
  it('章：干成是蓝笔「干成了」，没干成是印章红「没干成」', () => {
    expect(settleStamp(true)).toEqual({ result: 'win', label: '干成了' });
    expect(settleStamp(false)).toEqual({ result: 'lose', label: '没干成' });
  });

  it('奖励那一行：干成叫复用点，没干成叫辛苦费', () => {
    expect(pointsName(true)).toBe('复用点');
    expect(pointsName(false)).toBe('辛苦费');
  });

  it('只有得到经验、升级或学技能的才写进奖励清单', () => {
    const none: GrowthReport = {
      uid: 'a',
      expGained: 0,
      levelsGained: [],
      newSkills: [],
      evolvedFrom: null,
      evolvedTo: null,
    };
    expect(grewOf(none)).toBe(false);
    expect(grewOf({ ...none, expGained: 3 })).toBe(true);
    expect(grewOf({ ...none, levelsGained: [6] })).toBe(true);
    expect(grewOf({ ...none, newSkills: ['some-skill'] })).toBe(true);
  });

  it('进化的个体交给进化队列：带上闪光和阶段，没进化的和找不到的不要', () => {
    const base: GrowthReport = {
      uid: 'a',
      expGained: 1,
      levelsGained: [],
      newSkills: [],
      evolvedFrom: '001',
      evolvedTo: '002',
    };
    const growth: GrowthReport[] = [
      base,
      { ...base, uid: 'b', evolvedFrom: null, evolvedTo: null },
      { ...base, uid: 'gone' },
    ];
    const collection = [ind('a', '001', { shiny: true, stage: 'rc' }), ind('b', '002')];
    expect(evolutionNotices(growth, collection)).toEqual([
      { from: '001', to: '002', shiny: true, stage: 'rc' },
    ]);
  });

  it('新称号一行：「警告虫 升为 正式员工」', () => {
    expect(titleLine('警告虫', '正式员工')).toBe('警告虫 升为 正式员工');
  });
});
