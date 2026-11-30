import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { dispatchConfig, type DispatchDifficulty } from '../data/dispatch';
import {
  chanceOf,
  dispatchBlockedReason,
  ensureBoard,
  type Job,
  newTitles,
  recallJob,
  refLevel,
  reqMet,
  type Requirement,
  rollBoard,
  settleJob,
  startDispatch,
  type Ticket,
  titlesOf,
  workingUids,
} from './dispatch';
import { markCaught, newSave, type Individual, type SaveV10 } from './save';
import { createRng, type Rng } from './rng';
import { skillFieldsOf } from './stats';
import { gameDay } from './supply';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const HOUR = 3_600_000;

/**
 * 结果固定的随机数源（只为让掷骰可预期）：掷骰只在概率为 1 或在 hits 里时中，抽签取第一项；
 * 加权抽签的 next 决定落在哪一项。
 */
function rigged(next = 0, hits: number[] = []): Rng {
  return {
    next: () => next,
    int: (min) => min,
    pick: <T>(items: readonly T[]): T => items[0],
    chance: (p) => p >= 1 || hits.includes(p),
  };
}

/** 一只个体：技能按等级算，个体差异固定（空格派、早起、Vim）。 */
function ind(
  uid: string,
  creatureId: string,
  level = 5,
  extra: Partial<Individual> = {},
): Individual {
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

/** 开局存档：收藏里只有开局的蛋（030，Lv.5），它在出战队伍和防守队里。 */
function fresh(): SaveV10 {
  return newSave(NOW, createRng(1));
}

function eggOf(save: SaveV10): Individual {
  return save.collection[0];
}

function nameOf(creatureId: string): string {
  return creatures.find((c) => c.id === creatureId)?.name ?? '';
}

function ticket(
  id: string,
  templateId: string,
  difficulty: DispatchDifficulty,
  slots: number,
  reqs: Requirement[] = [],
): Ticket {
  return { id, templateId, difficulty, slots, level: 5, reqs };
}

function job(t: Ticket, uids: string[], chance: number, endsAt = NOW - 1): Job {
  return { ticket: t, uids, startedAt: NOW - 4 * HOUR, endsAt, chance };
}

/** 把存档设成今天的工单（board）、进行中的（jobs）和已发现的组合（found）。 */
function withDispatch(save: SaveV10, board: Ticket[], jobs: Job[] = [], found: string[] = []) {
  return { ...save, dispatch: { dayKey: gameDay(NOW), board, jobs, found } };
}

/** 一组 n 条要求，每条都满足不了（等级 99）：用来控制没满足的条数。 */
function unmet(n: number): Requirement[] {
  return Array.from({ length: n }, () => ({ kind: 'level', level: 99 }) as const);
}

describe('工单的抽签和每天刷新（W1、W9、W10、W11、W14）', () => {
  it('rollBoard 抽 4 张：简单 2 张（不同的模板）、普通 1 张、难 1 张', () => {
    const board = rollBoard(fresh(), createRng(7));
    expect(board.map((item) => item.difficulty)).toEqual(['easy', 'easy', 'normal', 'hard']);
    expect(board[0].templateId).not.toBe(board[1].templateId);
    expect(new Set(board.map((item) => item.id)).size).toBe(4);
  });

  it('等级 = 参考等级 × 0.4 / 0.6 / 0.8，四舍五入，至少 Lv.1；参考等级至少 5', () => {
    // 收藏里只有 Lv.5 的蛋：参考等级 5，简单 2、普通 3、难 4
    const levels = rollBoard(fresh(), createRng(7)).map((item) => item.level);
    expect(levels).toEqual([2, 2, 3, 4]);
    // 收藏里有 Lv.30：参考等级 30，难单 24
    const strong = { ...fresh(), collection: [ind('s1', '001', 30)] };
    expect(refLevel(strong)).toBe(30);
    expect(rollBoard(strong, createRng(7)).at(-1)?.level).toBe(24);
    expect(refLevel(fresh())).toBe(5);
  });

  it('ensureBoard：今天还没抽过就抽，并记下今天；同一天原样返回同一个对象', () => {
    const save = fresh();
    const today = ensureBoard(save, NOW, createRng(3));
    expect(today.dispatch.dayKey).toBe(gameDay(NOW));
    expect(today.dispatch.board).toHaveLength(4);
    expect(ensureBoard(today, NOW + HOUR, createRng(9))).toBe(today);
  });

  it('ensureBoard：时钟往回拨到工单那天之前，不重新抽（W14）', () => {
    const save = withDispatch(fresh(), [ticket('t1', 'hotfix', 'easy', 1)]);
    const later = { ...save, dispatch: { ...save.dispatch, dayKey: gameDay(NOW) + 3 } };
    expect(ensureBoard(later, NOW, createRng(3))).toBe(later);
  });

  it('第二天重抽：没接的旧工单作废，进行中的不受影响（W1）', () => {
    const old = ticket('old', 'hotfix', 'easy', 1);
    const running = job(ticket('run', 'minutes', 'easy', 1), [eggOf(fresh()).uid], 0.9, NOW + HOUR);
    const save = withDispatch(fresh(), [old], [running]);
    const tomorrow = ensureBoard(save, NOW + 24 * HOUR, createRng(3));
    expect(tomorrow.dispatch.dayKey).toBe(gameDay(NOW) + 1);
    expect(tomorrow.dispatch.board.map((item) => item.id)).not.toContain('old');
    expect(tomorrow.dispatch.jobs).toEqual([running]);
  });
});

describe('派人的要求（W10）', () => {
  const bug = ind('b1', '001');
  const strong = ind('w1', creatures.find((c) => c.rarity === 'warn' && !c.special)?.id ?? '001');

  it('族群：人数够才满足', () => {
    expect(reqMet({ kind: 'family', family: 'bug', count: 1 }, [bug])).toBe(true);
    expect(reqMet({ kind: 'family', family: 'bug', count: 2 }, [bug])).toBe(false);
    expect(reqMet({ kind: 'family', family: 'stack', count: 1 }, [bug])).toBe(false);
  });

  it('等级：全员都要到', () => {
    expect(reqMet({ kind: 'level', level: 5 }, [bug, ind('b2', '001', 9)])).toBe(true);
    expect(reqMet({ kind: 'level', level: 6 }, [bug, ind('b2', '001', 9)])).toBe(false);
  });

  it('稀有度：至少一只 WARN 以上', () => {
    expect(reqMet({ kind: 'rarity', rarity: 'warn' }, [bug])).toBe(false);
    expect(reqMet({ kind: 'rarity', rarity: 'warn' }, [bug, strong])).toBe(true);
  });

  it('个体特点：至少一只满足', () => {
    expect(reqMet({ kind: 'trait', trait: { schedule: 'night' } }, [bug])).toBe(false);
    expect(reqMet({ kind: 'trait', trait: { schedule: 'early' } }, [bug])).toBe(true);
    expect(reqMet({ kind: 'trait', trait: { indent: 'tab' } }, [bug])).toBe(false);
    expect(reqMet({ kind: 'trait', trait: { editor: 'Vim' } }, [bug])).toBe(true);
    expect(reqMet({ kind: 'trait', trait: { editor: 'Emacs' } }, [bug])).toBe(false);
  });
});

describe('成功率（W13）', () => {
  const egg = eggOf(fresh());

  it('没有没满足的：95%；每条没满足减 20%；最低 30%', () => {
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1), [egg])).toBeCloseTo(0.95);
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1, unmet(1)), [egg])).toBeCloseTo(0.75);
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1, unmet(3)), [egg])).toBeCloseTo(0.35);
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1, unmet(4)), [egg])).toBeCloseTo(0.3);
  });

  it('称号的成功率加成加在后面；总共最高 95%', () => {
    const regular = { ...egg, work: { shifts: 10, overnight: 0, incidents: 0, failed: 0, combos: 0 } };
    const veteran = { ...egg, work: { shifts: 100, overnight: 0, incidents: 0, failed: 0, combos: 0 } };
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1, unmet(2)), [regular])).toBeCloseTo(0.58);
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1), [veteran])).toBeCloseTo(0.95);
  });

  it('一单里几只的成功率加成相加', () => {
    const regular = { ...egg, work: { shifts: 10, overnight: 0, incidents: 0, failed: 0, combos: 0 } };
    const second = { ...regular, uid: 'second' };
    expect(chanceOf(ticket('t', 'bug-bash', 'normal', 2, unmet(2)), [regular, second])).toBeCloseTo(
      0.61,
    );
  });

  it('救火队员（5 次事故）的加成只在难单生效', () => {
    const fire = { ...egg, work: { shifts: 0, overnight: 0, incidents: 5, failed: 0, combos: 0 } };
    expect(chanceOf(ticket('t', 'hotfix', 'easy', 1, unmet(2)), [fire])).toBeCloseTo(0.55);
    expect(chanceOf(ticket('t', 'release-night', 'hard', 3, unmet(2)), [fire])).toBeCloseTo(0.6);
  });
});

describe('派人前的检查（W4、W12、W15、W34）', () => {
  const egg = eggOf(fresh());
  const other = ind('o1', '002');
  const t1 = ticket('t1', 'hotfix', 'easy', 1);
  const t2 = ticket('t2', 'code-review', 'easy', 2);

  it('工单不在今天的名单里', () => {
    expect(dispatchBlockedReason(withDispatch(fresh(), [t1]), 'nope', [egg.uid], [])).toBe(
      '这张工单不在今天的名单里',
    );
  });

  it('手上已经 2 张时不能再接', () => {
    const full = withDispatch(fresh(), [t1], [job(t2, ['x'], 0.9), job(t2, ['y'], 0.9)]);
    expect(dispatchBlockedReason(full, 't1', [egg.uid], [])).toBe('手上活满了');
  });

  it('人数必须派满，不能重复，要在收藏里', () => {
    const save = withDispatch({ ...fresh(), collection: [egg, other], team: [], defense: [] }, [t2]);
    expect(dispatchBlockedReason(save, 't2', [egg.uid], [])).toBe('人数不对，要派 2 只');
    expect(dispatchBlockedReason(save, 't2', [egg.uid, egg.uid], [])).toBe('重复选了同一只');
    expect(dispatchBlockedReason(save, 't2', [egg.uid, 'nope'], [])).toBe('收藏里没有这只');
  });

  it('出战队伍、防守队、交换中、打工中都不能派', () => {
    const base = withDispatch({ ...fresh(), collection: [egg, other], team: [], defense: [] }, [t1]);
    expect(dispatchBlockedReason({ ...base, team: [egg.uid] }, 't1', [egg.uid], [])).toBe(
      '在出战队伍里',
    );
    expect(dispatchBlockedReason({ ...base, defense: [egg.uid] }, 't1', [egg.uid], [])).toBe(
      '在防守队里',
    );
    expect(dispatchBlockedReason(base, 't1', [other.uid], [other.uid])).toBe('交换中');
    const working = withDispatch(
      { ...base, collection: [egg, other] },
      [t1],
      [job(ticket('busy', 'minutes', 'easy', 1), [other.uid], 0.9, NOW + HOUR)],
    );
    expect(dispatchBlockedReason(working, 't1', [other.uid], [])).toBe('打工中');
  });

  it('都合适时返回 null', () => {
    const save = withDispatch({ ...fresh(), collection: [egg, other], team: [], defense: [] }, [t1]);
    expect(dispatchBlockedReason(save, 't1', [other.uid], [])).toBeNull();
  });
});

describe('派出去和叫回来（W3、W16、W17、W38）', () => {
  const egg = eggOf(fresh());
  const other = ind('o1', '002');
  const t1 = ticket('t1', 'hotfix', 'easy', 1);

  it('派出去：工单从名单移到进行中，记下成功率和到点时间，写一条日志', () => {
    const save = withDispatch({ ...fresh(), collection: [egg, other], team: [], defense: [] }, [t1]);
    const started = startDispatch(save, 't1', [other.uid], NOW, []);
    expect(started.dispatch.board).toEqual([]);
    expect(started.dispatch.jobs).toHaveLength(1);
    const running = started.dispatch.jobs[0];
    expect(running.endsAt).toBe(NOW + 2 * HOUR);
    expect(running.chance).toBeCloseTo(chanceOf(t1, [other]));
    expect(workingUids(started)).toEqual([other.uid]);
    expect(started.log[0].text).toBe(
      `dispatch: 派 ${nameOf('002')} 去「修个小 Bug」（成功率 ${Math.round(running.chance * 100)}%）`,
    );
  });

  it('不能派时抛错（原因就是 dispatchBlockedReason 的文字）', () => {
    const save = withDispatch(fresh(), [t1]);
    expect(() => startDispatch(save, 't1', [egg.uid], NOW, [])).toThrow('在出战队伍里');
  });

  it('叫回来：什么都不给，不算打工次数，工单作废，写一条日志', () => {
    const running = withDispatch(fresh(), [], [job(t1, [egg.uid], 0.9, NOW + HOUR)]);
    const back = recallJob(running, 't1', NOW);
    expect(back.dispatch.jobs).toEqual([]);
    expect(back.supplies.points).toBe(running.supplies.points);
    expect(eggOf(back).work).toBeUndefined();
    expect(back.log[0].text).toBe('dispatch: 叫回了「修个小 Bug」');
    expect(() => recallJob(back, 't1', NOW)).toThrow('这张工单不在进行中');
  });
});

describe('收工结算（W16、W19–W29）', () => {
  const egg = eggOf(fresh());
  const other = ind('o1', '001');
  const third = ind('o2', '002');
  const easy = ticket('e1', 'hotfix', 'easy', 1);
  const normal = ticket('n1', 'small-feature', 'normal', 2);
  const hard = ticket('h1', 'release-night', 'hard', 3);

  it('没到点不能结算', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 1, NOW + HOUR)]);
    expect(() => settleJob(save, 'e1', NOW, rigged())).toThrow('还没到收工的时间');
  });

  it('简单单干成：复用点 3，经验按升到下一级的 30% 给 rewards（存档里的经验不动）', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 1)]);
    const { save: after, report } = settleJob(save, 'e1', NOW, rigged());
    expect(report.success).toBe(true);
    expect(report.points).toBe(3);
    expect(after.supplies.points).toBe(3);
    expect(report.rewards).toEqual([{ uid: egg.uid, exp: 27 }]);
    expect(eggOf(after).exp).toBe(0);
    expect(eggOf(after).work).toEqual({ shifts: 1, overnight: 0, incidents: 0, failed: 0, combos: 0 });
    expect(after.dispatch.jobs).toEqual([]);
    expect(report.journal).toEqual([
      `修个小 Bug，${nameOf('030')} 出发了`,
      '活干完了，没出什么岔子。',
      '结果：干成了',
    ]);
    expect(after.log[0].text).toBe('dispatch: 「修个小 Bug」干成了 +3 复用点');
    expect(after.log[0].tone).toBe('ok');
  });

  it('没干成：只给辛苦费（复用点的 30%，向下取整），没有经验，日志写没干成', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 0)]);
    const { save: after, report } = settleJob(save, 'e1', NOW, rigged());
    expect(report.success).toBe(false);
    expect(report.points).toBe(0);
    expect(report.rewards).toEqual([]);
    expect(after.log[0].text).toBe('dispatch: 「修个小 Bug」没干成 +0 辛苦费');
    expect(after.log[0].tone).toBe('bad');
    expect(eggOf(after).work).toEqual({ shifts: 1, overnight: 0, incidents: 0, failed: 1, combos: 0 });
    expect(report.journal[1]).toBe('折腾了半天，还是没搞定。');
  });

  it('辛苦费取整：普通 6 × 0.3 = 1，难 12 × 0.3 = 3；普通干成的经验 = 升到下一级 × 0.5', () => {
    const crew = { collection: [egg, other, third] };
    const fee = settleJob(
      { ...withDispatch(fresh(), [], [job(normal, [egg.uid, other.uid], 0)]), ...crew },
      'n1',
      NOW,
      rigged(),
    );
    expect(fee.report.points).toBe(1);
    const feeHard = settleJob(
      { ...withDispatch(fresh(), [], [job(hard, [egg.uid, other.uid, third.uid], 0)]), ...crew },
      'h1',
      NOW,
      rigged(),
    );
    expect(feeHard.report.points).toBe(3);
    const won = settleJob(
      { ...withDispatch(fresh(), [], [job(normal, [egg.uid, other.uid], 1)]), ...crew },
      'n1',
      NOW,
      rigged(),
    );
    expect(won.report.rewards).toEqual([
      { uid: egg.uid, exp: 45 },
      { uid: other.uid, exp: 45 },
    ]);
  });

  it('组合优先于随机事件：凑齐 nap-club 时复用点 ×1.5，报告里有组合、没有事件，组合第一次发现', () => {
    const a = ind('a1', '101');
    const b = ind('b1', '100');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]), collection: [a, b] };
    const { save: after, report } = settleJob(save, 'n1', NOW, rigged(0, [0.35]));
    expect(report.combo).toEqual({ id: 'nap-club', name: '午睡联盟', first: true });
    expect(report.event).toBeNull();
    expect(report.points).toBe(9);
    expect(report.journal[1]).toBe('降噪兔把周围调成静音，午睡猫睡了一下午，醒来效率翻倍。');
    expect(after.dispatch.found).toEqual(['nap-club']);
    expect(after.log[1].text).toBe('dispatch: 发现组合「午睡联盟」');
  });

  it('组合的成员要由不同的几只凑：同一只不能顶两项', () => {
    const a1 = ind('a1', '101');
    const a2 = ind('a2', '101');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a1.uid, a2.uid], 1)]), collection: [a1, a2] };
    expect(settleJob(save, 'n1', NOW, rigged()).report.combo).toBeNull();
  });

  it('组合按配置顺序取第一个：friday-legacy 排在 rollback 前面', () => {
    const friday = ind('f1', '033');
    const legacy = ind('f2', '032');
    const rollback = ind('f3', '085');
    const save = {
      ...withDispatch(fresh(), [], [job(hard, [friday.uid, legacy.uid, rollback.uid], 0)]),
      collection: [friday, legacy, rollback],
    };
    const { report } = settleJob(save, 'h1', NOW, rigged());
    expect(report.combo?.id).toBe('friday-legacy');
  });

  it('组合的强制结果覆盖掷骰：works-on-my-machine 必定没干成，即使成功率是 100%', () => {
    const a = ind('a1', '034');
    const b = ind('b1', '070');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]), collection: [a, b] };
    const { report } = settleJob(save, 'n1', NOW, rigged());
    expect(report.success).toBe(false);
    expect(report.combo?.id).toBe('works-on-my-machine');
    expect(report.rewards).toEqual([]);
    expect(report.points).toBe(1);
  });

  it('组合的强制结果：log-hunt 必定干成，即使成功率是 0；复用点 ×1.5', () => {
    const a = ind('a1', '055');
    const b = ind('b1', '047');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 0)]), collection: [a, b] };
    const { report } = settleJob(save, 'n1', NOW, rigged());
    expect(report.success).toBe(true);
    expect(report.points).toBe(9);
  });

  it('组合的组员经历：收工、组合次数只算凑成组合的那几只，救火只看事件或组合标了事故的', () => {
    const a = ind('a1', '101');
    const b = ind('b1', '100');
    const extra = ind('x1', '001');
    const save = {
      ...withDispatch(fresh(), [], [job(hard, [a.uid, b.uid, extra.uid], 1)]),
      collection: [a, b, extra],
    };
    const { save: after } = settleJob(save, 'h1', NOW, rigged());
    const work = (uid: string) => after.collection.find((item) => item.uid === uid)?.work;
    expect(work('a1')).toEqual({ shifts: 1, overnight: 1, incidents: 0, failed: 0, combos: 1 });
    expect(work('b1')).toEqual({ shifts: 1, overnight: 1, incidents: 0, failed: 0, combos: 1 });
    expect(work('x1')).toEqual({ shifts: 1, overnight: 1, incidents: 0, failed: 0, combos: 0 });
  });

  it('found 只加一次：同一个组合第二次触发不算第一次发现', () => {
    const a1 = ind('a1', '101');
    const b1 = ind('b1', '100');
    const a2 = ind('a2', '101');
    const b2 = ind('b2', '100');
    const save = {
      ...withDispatch(fresh(), [], [job(normal, [a1.uid, b1.uid], 1), job({ ...normal, id: 'n2' }, [a2.uid, b2.uid], 1)]),
      collection: [a1, b1, a2, b2],
    };
    const once = settleJob(save, 'n1', NOW, rigged());
    expect(once.report.combo?.first).toBe(true);
    const twice = settleJob(once.save, 'n2', NOW, rigged());
    expect(twice.report.combo?.first).toBe(false);
    expect(twice.save.dispatch.found).toEqual(['nap-club']);
  });

  it('随机事件：中了 35% 之后按权重抽；meeting 是经验 ×0.5', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 1)]);
    const { report } = settleJob(save, 'e1', NOW, rigged(0, [0.35]));
    expect(report.event).toBe('meeting');
    expect(report.rewards).toEqual([{ uid: egg.uid, exp: 13 }]);
    expect(report.journal[1]).toBe(`${nameOf('030')} 被拉去开了两小时会，活没干多少。`);
  });

  it('强制没干成的事件：scope-change 的掷骰中了也算没干成', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 1)]);
    const { report } = settleJob(save, 'e1', NOW, rigged(0.4, [0.35]));
    expect(report.event).toBe('scope-change');
    expect(report.success).toBe(false);
    expect(report.points).toBe(0);
  });

  it('额外给的东西：found-block 事件给一个异常捕获块，干成没干成都给', () => {
    const save = withDispatch(fresh(), [], [job(easy, [egg.uid], 0)]);
    const { save: after, report } = settleJob(save, 'e1', NOW, rigged(0.95, [0.35]));
    expect(report.event).toBe('found-block');
    expect(report.brought).toEqual([{ kind: 'block', block: 'exception', count: 1 }]);
    expect(after.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 1);
  });

  it('带东西回来只在干成时掷：review-meeting 的概率改成 100%，抽到的是异常捕获块', () => {
    const a = ind('a1', '023');
    const b = ind('b1', '092');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]), collection: [a, b] };
    const { save: after, report } = settleJob(save, 'n1', NOW, rigged(0));
    expect(report.combo?.id).toBe('review-meeting');
    expect(report.brought).toEqual([{ kind: 'block', block: 'exception', count: 1 }]);
    expect(after.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 1);
  });

  it('带回来的精灵只挑抓到过的、稀有度 WARN 以下、没有 special 的；给新个体，location 为 dispatch', () => {
    const a = ind('a1', '023');
    const b = ind('b1', '092');
    const base = withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]);
    // 图鉴里有 001（DEBUG，可以带）和 030（special，不行）
    const caught = markCaught(base, '001');
    const save = { ...caught, collection: [a, b] };
    const { save: after, report } = settleJob(save, 'n1', NOW, rigged(0.9));
    const brought = report.brought[0];
    expect(brought.kind).toBe('creature');
    if (brought.kind !== 'creature') return;
    expect(brought.creatureId).toBe('001');
    const added = after.collection.find((item) => item.uid === brought.uid);
    expect(added).toMatchObject({ creatureId: '001', level: 5, location: 'dispatch', shiny: false });
    expect(added?.work).toBeUndefined();
    expect(after.events).toEqual(save.events);
  });

  it('没有可以带回的精灵时换成复用点 +10', () => {
    const a = ind('a1', '023');
    const b = ind('b1', '092');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]), collection: [a, b] };
    const { save: after, report } = settleJob(save, 'n1', NOW, rigged(0.9));
    expect(report.brought).toEqual([{ kind: 'points', count: 10 }]);
    expect(after.supplies.points).toBe(save.supplies.points + report.points + 10);
  });

  it('称号「卷王」：难单复用点 ×1.2，同一种取最高的一个，不叠乘（12 × 1.2 = 14）', () => {
    const night = { work: { shifts: 10, overnight: 10, incidents: 0, failed: 0, combos: 0 } };
    const a = ind('a1', '001', 5, night);
    const b = ind('b1', '002', 5, night);
    const c = ind('c1', '003', 5, night);
    const save = { ...withDispatch(fresh(), [], [job(hard, [a.uid, b.uid, c.uid], 1)]), collection: [a, b, c] };
    expect(settleJob(save, 'h1', NOW, rigged()).report.points).toBe(14);
  });

  it('称号「背锅侠」：没干成时辛苦费 ×2（普通 6 × 0.3 × 2 = 3.6，向下取整为 3）', () => {
    const scapegoat = ind('s1', '001', 5, { work: { shifts: 5, overnight: 0, incidents: 0, failed: 5, combos: 0 } });
    const save = {
      ...withDispatch(fresh(), [], [job(normal, [scapegoat.uid, ind('s2', '002').uid], 0)]),
      collection: [scapegoat, ind('s2', '002')],
    };
    expect(settleJob(save, 'n1', NOW, rigged()).report.points).toBe(3);
  });

  it('称号「气氛组」：触发组合时复用点 ×1.2（nap-club 6 × 1.5 × 1.2 = 10.8，向下取整为 10）', () => {
    const hype = { work: { shifts: 0, overnight: 0, incidents: 0, failed: 0, combos: 5 } };
    const a = ind('a1', '101', 5, hype);
    const b = ind('b1', '100');
    const save = { ...withDispatch(fresh(), [], [job(normal, [a.uid, b.uid], 1)]), collection: [a, b] };
    expect(settleJob(save, 'n1', NOW, rigged()).report.points).toBe(10);
  });

  it('新称号：收工后长出来的写进报告和日志；已经有的不再算新的', () => {
    const veteran = ind('v1', '001', 5, { work: { shifts: 9, overnight: 0, incidents: 0, failed: 0, combos: 0 } });
    const save = {
      ...withDispatch(fresh(), [], [job(easy, [veteran.uid], 1)]),
      collection: [veteran],
    };
    const { save: after, report } = settleJob(save, 'e1', NOW, rigged());
    expect(report.titles.map((item) => item.title.id)).toEqual(['regular']);
    expect(after.log[1].text).toBe(`dispatch: ${nameOf('001')} 升为 正式员工`);
    expect(report.titles[0].uid).toBe('v1');
  });
});

describe('称号（W29）', () => {
  it('同一条线只给最高的：收工 35 次是老员工，没有正式员工和实习生', () => {
    const worker = ind('w1', '001', 5, { work: { shifts: 35, overnight: 0, incidents: 0, failed: 0, combos: 0 } });
    expect(titlesOf(worker).map((item) => item.id)).toEqual(['senior']);
  });

  it('没有打工经历的个体没有称号；新称号只算收工前没有的', () => {
    const fresh1 = ind('w1', '001');
    expect(titlesOf(fresh1)).toEqual([]);
    const worked = { ...fresh1, work: { shifts: 1, overnight: 0, incidents: 0, failed: 0, combos: 0 } };
    expect(newTitles(fresh1, worked).map((item) => item.id)).toEqual(['intern']);
    expect(newTitles(worked, worked)).toEqual([]);
  });
});

describe('config 与逻辑对得上（W19）', () => {
  it('简单单的时长、复用点、经验比例都是 11 文档的数字', () => {
    expect(dispatchConfig.hours.easy).toBe(2);
    expect(dispatchConfig.points.easy).toBe(3);
    expect(dispatchConfig.expRatio.easy).toBe(0.3);
    expect(dispatchConfig.dropChance.easy).toBe(0.05);
  });
});
