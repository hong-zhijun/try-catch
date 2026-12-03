import { describe, expect, it } from 'vitest';
import { bountyConfig, bountyTemplates } from '../data/bounty-config';
import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import type { CreatureDef } from '../data/types';
import {
  bisectBlockedReason,
  bisectCreatureWeight,
  bisectLocationPool,
  bisectNextCost,
  bisectRemaining,
  bountySlotOf,
  claimableOrderCount,
  claimBountyOrder,
  ensureBountyBoard,
  matchesSubmitOrder,
  orderProgress,
  runBisect,
  submitBlockedReason,
  submitBountySample,
  submitCandidates,
} from './bounty';
import type { Job } from './dispatch';
import { createRng } from './rng';
import {
  appendEvent,
  markCaught,
  newSave,
  parseSave,
  type BountyOrder,
  type Individual,
  type SaveV10,
} from './save';
import { skillFieldsOf } from './stats';
import { gameDay } from './supply';
import { forceSpawn } from './world';

/** 固定测试时间：2026-11-30（周一）本地时刻。 */
function at(day: number, hour: number, minute = 0): number {
  return new Date(2026, 10, day, hour, minute).getTime();
}

const NOW = at(30, 10, 0);

function makeInd(overrides: Partial<Individual> & Pick<Individual, 'uid'>): Individual {
  const creatureId = overrides.creatureId ?? creatures[0].id;
  const level = overrides.level ?? 12;
  return {
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'tab', schedule: 'night', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    ...skillFieldsOf(creatureId, level),
    ...overrides,
  };
}

function freshSave(): SaveV10 {
  return newSave(NOW, createRng(42));
}

function findByFilter(pred: (c: CreatureDef) => boolean): CreatureDef {
  const found = creatures.find(pred);
  if (!found) {
    throw new Error('测试条件未匹配到精灵配置');
  }
  return found;
}

describe('ensureBountyBoard 与模板合法性', () => {
  it('所有悬赏模板生成的单据都能通过 parseSave 结构校验', () => {
    const base = freshSave();
    const orders: BountyOrder[] = bountyTemplates.map((tpl, idx) => ({
      id: `ord-${idx}`,
      templateId: tpl.id,
      title: tpl.title,
      kind: tpl.kind,
      target: tpl.target,
      ...(tpl.family !== undefined ? { family: tpl.family } : {}),
      ...(tpl.minRarity !== undefined ? { minRarity: tpl.minRarity } : {}),
      ...(tpl.minLevel !== undefined ? { minLevel: tpl.minLevel } : {}),
      ...(tpl.indent !== undefined ? { indent: tpl.indent } : {}),
      ...(tpl.schedule !== undefined ? { schedule: tpl.schedule } : {}),
      ...(tpl.editor !== undefined ? { editor: tpl.editor } : {}),
      ...(tpl.minStage !== undefined ? { minStage: tpl.minStage } : {}),
      points: tpl.points,
      blocks: { ...tpl.blocks },
      claimed: false,
    }));
    const withAll: SaveV10 = {
      ...base,
      bounty: { dayKey: gameDay(NOW), orders, bisectCount: 0 },
    };
    expect(parseSave(withAll, NOW)).not.toBeNull();
  });

  it('首次刷新生成 3 张单（普通抓捕、进阶抓捕、样本征集），同一游戏日内保持引用不变，跨 6:00 重置', () => {
    const rng = createRng(101);
    const s0 = freshSave();
    const s1 = ensureBountyBoard(s0, at(30, 10), rng);
    expect(s1.bounty).toBeDefined();
    expect(s1.bounty?.dayKey).toBe(gameDay(at(30, 10)));
    expect(s1.bounty?.orders).toHaveLength(3);
    expect(s1.bounty?.orders.map(bountySlotOf)).toEqual(['basic', 'advanced', 'submit']);
    expect(s1.bounty?.bisectCount).toBe(0);

    // 次日凌晨 05:59 仍属同一游戏日，返回原对象引用
    const sameDay = ensureBountyBoard(
      { ...s1, bounty: { ...s1.bounty!, bisectCount: 2 } },
      at(31, 5, 59),
      rng,
    );
    expect(sameDay.bounty?.bisectCount).toBe(2);
    expect(ensureBountyBoard(s1, at(31, 5, 59), rng)).toBe(s1);

    // 跨过次日 06:00 进入新游戏日，重新抽单并重置 bisectCount = 0
    const nextDay = ensureBountyBoard(sameDay, at(31, 6, 0), rng);
    expect(nextDay.bounty?.dayKey).toBe(gameDay(at(31, 6, 0)));
    expect(nextDay.bounty?.bisectCount).toBe(0);
    expect(nextDay.bounty?.orders).toHaveLength(3);
    expect(nextDay.bounty?.orders[0].id).not.toBe(s1.bounty?.orders[0].id);
  });
});

describe('抓捕悬赏单（catch-any / catch-family / catch-rarity）', () => {
  const bugDebug = findByFilter((c) => c.family === 'bug' && c.rarity === 'debug');
  const stackWarn = findByFilter((c) => c.family === 'stack' && c.rarity === 'warn');
  const bugError = findByFilter((c) => c.family === 'bug' && c.rarity === 'error');

  it('只统计今日匹配的 caught 事件，达标可领赏并发放捕获块、复用点与日志', () => {
    const orders: BountyOrder[] = [
      {
        id: 'o-any',
        templateId: 'basic-any-2',
        title: '日常巡检清障',
        kind: 'catch-any',
        target: 2,
        points: 15,
        blocks: { runtime: 2 },
        claimed: false,
      },
      {
        id: 'o-fam',
        templateId: 'basic-bug-2',
        title: '前端报错清理',
        kind: 'catch-family',
        family: 'bug',
        target: 2,
        points: 18,
        blocks: { exception: 1 },
        claimed: false,
      },
      {
        id: 'o-rar',
        templateId: 'adv-warn-1',
        title: '高危告警拦截',
        kind: 'catch-rarity',
        minRarity: 'warn',
        target: 2,
        points: 32,
        blocks: { throwable: 1 },
        claimed: false,
      },
    ];

    let save: SaveV10 = {
      ...freshSave(),
      bounty: { dayKey: gameDay(NOW), orders, bisectCount: 0 },
    };

    // 昨日捕获、今日逃跑不计入进度
    save = appendEvent(save, {
      at: at(29, 20),
      type: 'caught',
      creatureId: bugError.id,
      location: 'workspace',
    });
    save = appendEvent(save, {
      at: at(30, 9),
      type: 'escaped',
      creatureId: bugError.id,
      location: 'workspace',
    });
    expect(orderProgress(save, orders[0], NOW)).toBe(0);
    expect(claimableOrderCount(save, NOW)).toBe(0);

    // 今日抓 1 只 bug(debug) + 1 只 stack(warn)
    save = appendEvent(save, {
      at: at(30, 9, 30),
      type: 'caught',
      creatureId: bugDebug.id,
      location: 'workspace',
    });
    save = appendEvent(save, {
      at: at(30, 9, 45),
      type: 'caught',
      creatureId: stackWarn.id,
      location: 'server-room',
    });

    expect(orderProgress(save, orders[0], NOW)).toBe(2); // catch-any 达标
    expect(orderProgress(save, orders[1], NOW)).toBe(1); // bug 1/2
    expect(orderProgress(save, orders[2], NOW)).toBe(1); // warn+ 1/2
    expect(claimableOrderCount(save, NOW)).toBe(1);

    // 未达标不可领赏
    expect('error' in claimBountyOrder(save, 'o-fam', NOW)).toBe(true);

    // 领取已达标的 o-any
    const beforeRuntime = save.supplies.blocks.runtime;
    const beforePoints = save.supplies.points;
    const claimed = claimBountyOrder(save, 'o-any', NOW);
    expect('error' in claimed).toBe(false);
    if ('error' in claimed) return;

    expect(claimed.save.supplies.points).toBe(beforePoints + 15);
    expect(claimed.save.supplies.blocks.runtime).toBe(beforeRuntime + 2);
    expect(claimed.save.bounty?.orders[0].claimed).toBe(true);
    expect(claimed.save.log[0].text).toBe('bounty: 领赏「日常巡检清障」');
    expect(claimableOrderCount(claimed.save, NOW)).toBe(0);

    // 不可重复领赏
    expect('error' in claimBountyOrder(claimed.save, 'o-any', NOW)).toBe(true);

    // 再抓 1 只 bug(error)，同时让 bug 家族单和 warn+ 稀有度单达标
    const save2 = appendEvent(claimed.save, {
      at: at(30, 11, 0),
      type: 'caught',
      creatureId: bugError.id,
      location: 'workspace',
    });
    expect(orderProgress(save2, save2.bounty!.orders[1], NOW)).toBe(2);
    expect(orderProgress(save2, save2.bounty!.orders[2], NOW)).toBe(2);
    expect(claimableOrderCount(save2, NOW)).toBe(2);
  });
});

describe('样本征集单（submit）与安全拦截', () => {
  const bugCreature = findByFilter((c) => c.family === 'bug');
  const stackCreature = findByFilter((c) => c.family === 'stack');

  const submitOrder: BountyOrder = {
    id: 'o-sub',
    templateId: 'sub-bug-lv10',
    title: '复现样本征集：Bug 系',
    kind: 'submit',
    target: 1,
    family: 'bug',
    minLevel: 10,
    indent: 'tab',
    schedule: 'night',
    editor: 'Vim',
    minStage: 'beta',
    points: 50,
    blocks: { exception: 2, throwable: 1 },
    claimed: false,
  };

  it('校验条件匹配、全收藏保底 1 只，以及出战/防守/交换/打工占用拦截', () => {
    const base = freshSave();
    const starterUid = base.collection[0].uid;

    const validIdle = makeInd({
      uid: 'u-valid',
      creatureId: bugCreature.id,
      level: 12,
      stage: 'beta',
      traits: { indent: 'tab', schedule: 'night', editor: 'Vim' },
    });
    const wrongTrait = makeInd({
      uid: 'u-wrong-editor',
      creatureId: bugCreature.id,
      level: 12,
      stage: 'beta',
      traits: { indent: 'tab', schedule: 'night', editor: 'VS Code' },
    });
    const lowStage = makeInd({
      uid: 'u-alpha',
      creatureId: bugCreature.id,
      level: 15,
      stage: 'alpha',
    });
    const wrongFamily = makeInd({
      uid: 'u-stack',
      creatureId: stackCreature.id,
      level: 15,
      stage: 'rc',
    });

    expect(matchesSubmitOrder(validIdle, submitOrder)).toBe(true);
    expect(matchesSubmitOrder(wrongTrait, submitOrder)).toBe(false);
    expect(matchesSubmitOrder(lowStage, submitOrder)).toBe(false);
    expect(matchesSubmitOrder(wrongFamily, submitOrder)).toBe(false);

    // 收藏只剩 1 只时不允许移交
    const singleSave: SaveV10 = {
      ...base,
      collection: [validIdle],
      team: [],
      defense: [],
      bounty: { dayKey: gameDay(NOW), orders: [submitOrder], bisectCount: 0 },
    };
    expect(submitBlockedReason(singleSave, 'o-sub', 'u-valid', NOW)).toContain('至少');

    // 构造多只个体分别处于出战、防守、打工、交换锁定和闲置
    const inTeam = makeInd({ uid: 'u-team', creatureId: bugCreature.id, level: 12, stage: 'beta' });
    const inDef = makeInd({ uid: 'u-def', creatureId: bugCreature.id, level: 12, stage: 'beta' });
    const inWork = makeInd({ uid: 'u-work', creatureId: bugCreature.id, level: 12, stage: 'beta' });
    const inLock = makeInd({ uid: 'u-lock', creatureId: bugCreature.id, level: 12, stage: 'beta' });
    const shinyIdle = makeInd({
      uid: 'u-shiny',
      creatureId: bugCreature.id,
      level: 10,
      stage: 'rc',
      shiny: true,
    });

    const job: Job = {
      ticket: {
        id: 't1',
        templateId: 'easy-1',
        difficulty: 'easy',
        slots: 1,
        level: 5,
        reqs: [],
      },
      uids: ['u-work'],
      startedAt: NOW,
      endsAt: NOW + 3_600_000,
      chance: 0.9,
    };

    const richSave: SaveV10 = {
      ...base,
      collection: [base.collection[0], inTeam, inDef, inWork, inLock, shinyIdle, validIdle],
      team: [starterUid, 'u-team'],
      defense: ['u-def'],
      dispatch: { ...base.dispatch, jobs: [job] },
      bounty: { dayKey: gameDay(NOW), orders: [submitOrder], bisectCount: 0 },
    };

    expect(submitBlockedReason(richSave, 'o-sub', 'u-team', NOW, ['u-lock'])).toBe('在出战队伍里');
    expect(submitBlockedReason(richSave, 'o-sub', 'u-def', NOW, ['u-lock'])).toBe('在防守队里');
    expect(submitBlockedReason(richSave, 'o-sub', 'u-work', NOW, ['u-lock'])).toBe('打工中');
    expect(submitBlockedReason(richSave, 'o-sub', 'u-lock', NOW, ['u-lock'])).toBe('交换中');
    expect(submitBlockedReason(richSave, 'o-sub', 'u-valid', NOW, ['u-lock'])).toBeNull();

    // 候选列表：可交的排在前面，且非闪光排在闪光前
    const cands = submitCandidates(richSave, submitOrder, ['u-lock']);
    expect(cands.map((c) => c.individual.uid).slice(0, 2)).toEqual(['u-valid', 'u-shiny']);
    expect(cands[0].busyReason).toBeNull();
    expect(cands[2].busyReason).not.toBeNull();

    // 正式移交样本：个体从收藏永久移除，发放奖励并写日志
    const beforePts = richSave.supplies.points;
    const beforeExc = richSave.supplies.blocks.exception;
    const beforeThr = richSave.supplies.blocks.throwable;
    const res = submitBountySample(richSave, 'o-sub', 'u-valid', NOW, ['u-lock']);
    expect('error' in res).toBe(false);
    if ('error' in res) return;

    expect(res.save.collection.some((i) => i.uid === 'u-valid')).toBe(false);
    expect(res.save.supplies.points).toBe(beforePts + 50);
    expect(res.save.supplies.blocks.exception).toBe(beforeExc + 2);
    expect(res.save.supplies.blocks.throwable).toBe(beforeThr + 1);
    expect(res.save.bounty?.orders[0].claimed).toBe(true);
    expect(res.save.log[0].text).toContain(bugCreature.name);
  });
});

describe('git bisect 二分追踪雷达', () => {
  it('排除 wild === false 与广播喇叭花（special === horn）', () => {
    for (const loc of Object.keys(locations) as (keyof typeof locations)[]) {
      const pool = bisectLocationPool(loc);
      expect(pool.every((c) => c.wild)).toBe(true);
      expect(pool.some((c) => c.special === 'horn')).toBe(false);
    }
  });

  it('每日最多 3 次：第 1 次免费，第 2、3 次各扣 25 复用点，生成遭遇并记录日志', () => {
    const rng = createRng(99);
    let save = freshSave();
    save = {
      ...save,
      supplies: { ...save.supplies, points: 60 },
    };

    expect(bisectRemaining(save, NOW)).toBe(bountyConfig.dailyBisects);
    expect(bisectNextCost(save, NOW)).toBe(0);

    // 第 1 次（免费，限定已解锁的 floor-3）
    const r1 = runBisect(save, 'floor-3', NOW, rng);
    expect('error' in r1).toBe(false);
    if ('error' in r1) return;
    expect(r1.cost).toBe(0);
    expect(r1.save.supplies.points).toBe(60);
    expect(r1.save.bounty?.bisectCount).toBe(1);
    expect(r1.save.world.locations[r1.location].encounter?.creatureId).toBe(r1.creatureId);
    expect(r1.save.log[0].text).toBe(`bisect: 定位信号 @${locations[r1.location].name}`);

    // 未解锁区域不可选
    expect(bisectBlockedReason(r1.save, 'legacy', NOW)).toBe('该区域尚未解锁');

    // 第 2 次（消耗 25 复用点，全楼自动搜寻）
    expect(bisectNextCost(r1.save, NOW)).toBe(25);
    const r2 = runBisect(r1.save, null, NOW, rng);
    expect('error' in r2).toBe(false);
    if ('error' in r2) return;
    expect(r2.cost).toBe(25);
    expect(r2.save.supplies.points).toBe(35);
    expect(r2.save.bounty?.bisectCount).toBe(2);

    // 复用点不足 25 时拦截
    const poorSave: SaveV10 = {
      ...r2.save,
      supplies: { ...r2.save.supplies, points: 24 },
    };
    expect('error' in runBisect(poorSave, null, NOW, rng)).toBe(true);

    // 第 3 次（消耗 25 复用点）
    const r3 = runBisect(r2.save, null, NOW, rng);
    expect('error' in r3).toBe(false);
    if ('error' in r3) return;
    expect(r3.save.supplies.points).toBe(10);
    expect(r3.save.bounty?.bisectCount).toBe(3);
    expect(bisectRemaining(r3.save, NOW)).toBe(0);

    // 第 4 次被每日上限拦截
    const r4 = runBisect(
      { ...r3.save, supplies: { ...r3.save.supplies, points: 100 } },
      null,
      NOW,
      rng,
    );
    expect('error' in r4).toBe(true);
    expect(parseSave(r3.save, NOW)).not.toBeNull();
  });

  it('目标区域所有房间都有遭遇时拒绝定位', () => {
    const rng = createRng(7);
    let save = freshSave();
    const anyWild = findByFilter((c) => c.wild && c.special === undefined);
    for (const loc of ['meeting-room', 'workspace', 'pantry', 'server-room', 'rooftop'] as const) {
      save = {
        ...save,
        world: forceSpawn(save.world, loc, anyWild.id, NOW, rng).world,
      };
    }
    expect(bisectBlockedReason(save, 'floor-3', NOW)).toContain('空闲房间');
    expect('error' in runBisect(save, 'floor-3', NOW, rng)).toBe(true);
  });

  it('未收录物种权重为已捕获同权重物种的 unseenWeightMultiplier（4）倍', () => {
    const pair = creatures
      .filter((c) => c.wild && c.special === undefined && c.rarity === 'info' && c.weight === 1)
      .slice(0, 2);
    expect(pair).toHaveLength(2);
    const [seenDef, unseenDef] = pair.map((c) => ({
      ...c,
      habitats: [{ location: 'pantry' as const, windows: [{ start: '00:00', end: '24:00' }] }],
    }));

    const caughtSet = new Set([seenDef.id]);
    expect(bisectCreatureWeight(unseenDef, caughtSet)).toBe(
      bisectCreatureWeight(seenDef, caughtSet) * bountyConfig.unseenWeightMultiplier,
    );

    // 用两只真实物种组成小样本 catalog 实测抽样比例（约 4 : 1）
    const starter = findByFilter((c) => c.special === 'starter');
    const catalog = [starter, seenDef, unseenDef];
    let base = freshSave();
    base = markCaught(base, seenDef.id);

    const rng = createRng(2026);
    let unseenHits = 0;
    const trials = 400;
    for (let i = 0; i < trials; i++) {
      const res = runBisect(base, 'floor-3', NOW, rng, catalog);
      if ('error' in res) throw new Error(res.error);
      if (res.creatureId === unseenDef.id) {
        expect(res.isUnseen).toBe(true);
        unseenHits++;
      } else {
        expect(res.isUnseen).toBe(false);
      }
    }
    // 理论期望 80%（320 / 400），验证显著高于无加权 50%
    expect(unseenHits).toBeGreaterThan(280);
    expect(unseenHits).toBeLessThan(360);
  });
});
