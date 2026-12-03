import { describe, expect, it } from 'vitest';
import { spawnConfig } from '../data/spawn-config';
import { applyDelivery, type CoopDelivery, type TradeDelivery } from './delivery';
import { rollTraits } from './individual';
import { createRng } from './rng';
import { newSave, type Individual, type SaveV10 } from './save';
import { defaultLoadout, skillsKnownAt } from './stats';
import { forceSpawn } from './world';

const NOW = new Date(2026, 10, 28, 20, 0).getTime();

function rng() {
  return createRng(9);
}

/** 手填一只个体（reviewed 默认 false）；技能字段按等级算出来。 */
function individual(overrides: Partial<Individual> = {}): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 5;
  return {
    uid: 'aaaaaaaaaaaa',
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    learned: skillsKnownAt(creatureId, level),
    loadout: defaultLoadout(creatureId, level),
    ...overrides,
  };
}

/** 收藏里放这些个体的存档，队伍和防守队由调用方给。 */
function saveOf(collection: Individual[], team: string[], defense: string[] = []): SaveV10 {
  return { ...newSave(NOW, rng()), collection, team, defense };
}

function delivery(overrides: Partial<TradeDelivery> = {}): TradeDelivery {
  return {
    id: 'delivery-1',
    kind: 'trade',
    at: NOW,
    remove: 'gone',
    add: individual({ uid: 'incoming', creatureId: '001', level: 12 }),
    from: '乙',
    ...overrides,
  };
}

describe('applyDelivery（C4，S16、S24–S26）', () => {
  it('拿走的那只从收藏里去掉，得到的那只加进收藏', () => {
    const save = saveOf([individual({ uid: 'gone' }), individual({ uid: 'keep' })], ['keep']);
    const { save: next, applied, received } = applyDelivery(save, delivery(), NOW, rng());
    expect(applied).toBe(true);
    expect(next.collection.map((item) => item.uid)).toEqual(['keep', 'incoming']);
    expect(received?.uid).toBe('incoming');
  });

  it('拿走的那只在出战队伍和防守队里也要去掉', () => {
    const save = saveOf(
      [individual({ uid: 'a' }), individual({ uid: 'gone' }), individual({ uid: 'b' })],
      ['a', 'gone', 'b'],
      ['gone', 'b'],
    );
    const { save: next } = applyDelivery(save, delivery(), NOW, rng());
    // 队伍剩 2 只，得到的那只补到队尾；防守队不自动补
    expect(next.team).toEqual(['a', 'b', 'incoming']);
    expect(next.defense).toEqual(['b']);
  });

  it('出战队伍不满 3 只时，得到的那只加到队尾；已经满了就不进队伍', () => {
    const full = saveOf(
      [individual({ uid: 'a' }), individual({ uid: 'b' }), individual({ uid: 'c' })],
      ['a', 'b', 'c'],
    );
    expect(applyDelivery(full, delivery(), NOW, rng()).save.team).toEqual(['a', 'b', 'c']);

    const gone = saveOf(
      [individual({ uid: 'a' }), individual({ uid: 'gone' }), individual({ uid: 'b' })],
      ['a', 'gone', 'b'],
    );
    expect(applyDelivery(gone, delivery(), NOW, rng()).save.team).toEqual(['a', 'b', 'incoming']);
  });

  it('拿走的 uid 找不到时跳过这一步，得到的那只照常加进来', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const { save: next } = applyDelivery(save, delivery({ remove: 'nope' }), NOW, rng());
    expect(next.collection.map((item) => item.uid)).toEqual(['keep', 'incoming']);
  });

  it('得到的个体标记 reviewed，并记下 received（从谁、什么时候）', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const { save: next, received } = applyDelivery(save, delivery(), NOW, rng());
    expect(received?.reviewed).toBe(true);
    expect(received?.received).toEqual({ from: '乙', at: NOW });
    expect(next.collection[0].received).toEqual({ from: '乙', at: NOW });
  });

  it('Lv.40 的锈甲蟹换到手就当场进化成借用检查蟹，记 evolved 事件和日志', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const crab = delivery({ add: individual({ uid: 'crab', creatureId: '013', level: 40 }) });
    const outcome = applyDelivery(save, crab, NOW, rng());
    expect(outcome.evolved).toEqual({ uid: 'crab', from: '013', to: '014' });
    expect(outcome.received?.creatureId).toBe('014');
    expect(outcome.save.collection.find((item) => item.uid === 'crab')?.creatureId).toBe('014');
    expect(outcome.save.events.at(-1)).toMatchObject({ type: 'evolved', creatureId: '014', uid: 'crab' });
    expect(outcome.save.log.slice(0, 2).map((entry) => entry.text)).toEqual([
      'traded: 借用检查蟹 ← 乙',
      'evolved: 锈甲蟹 → 借用检查蟹',
    ]);
  });

  it('等级不够的锈甲蟹换到手不进化', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const crab = delivery({ add: individual({ uid: 'crab', creatureId: '013', level: 39 }) });
    const outcome = applyDelivery(save, crab, NOW, rng());
    expect(outcome.evolved).toBeNull();
    expect(outcome.received?.creatureId).toBe('013');
  });

  it('换到手不写 caught 事件，图鉴记为遇到和已捕获（进化了的进化前后都记）', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const crab = delivery({ add: individual({ uid: 'crab', creatureId: '013', level: 40 }) });
    const { save: next } = applyDelivery(save, crab, NOW, rng());
    expect(next.events.some((event) => event.type === 'caught')).toBe(false);
    expect(next.dex.seen).toEqual(expect.arrayContaining(['013', '014']));
    expect(next.dex.caught).toEqual(expect.arrayContaining(['013', '014']));
  });

  it('bestStage 按得到的阶段记，只升不降', () => {
    const base = saveOf([individual({ uid: 'gone' })], ['gone']);
    const beta = applyDelivery(
      base,
      delivery({ add: individual({ uid: 'x', creatureId: '013', stage: 'beta' }) }),
      NOW,
      rng(),
    );
    expect(beta.save.dex.bestStage['013']).toBe('beta');

    const lower = { ...base, dex: { ...base.dex, bestStage: { '013': 'lts' as const } } };
    const kept = applyDelivery(
      lower,
      delivery({ add: individual({ uid: 'x', creatureId: '013', stage: 'alpha' }) }),
      NOW,
      rng(),
    );
    expect(kept.save.dex.bestStage['013']).toBe('lts');
  });

  it('日志写一条 traded，并且换到手的个体写进在职记录的来源', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const { save: next } = applyDelivery(save, delivery(), NOW, rng());
    expect(next.log[0]).toEqual({ at: NOW, text: 'traded: 警告虫 ← 乙', tone: 'ok' });
  });

  it('uid 和收藏里已有的重复时重新生成（理论上不会发生）', () => {
    const save = saveOf([individual({ uid: 'same' })], ['same']);
    const dup = delivery({ remove: 'nope', add: individual({ uid: 'same', creatureId: '001' }) });
    const { save: next, received } = applyDelivery(save, dup, NOW, rng());
    expect(received?.uid).not.toBe('same');
    expect(received?.uid).toMatch(/^[0-9a-f]{12}$/);
    expect(next.collection).toHaveLength(2);
  });

  it('同一张单重复应用：存档原样返回，applied 为 false', () => {
    const save = saveOf([individual({ uid: 'gone' })], ['gone']);
    const first = applyDelivery(save, delivery(), NOW, rng());
    const again = applyDelivery(first.save, delivery(), NOW, rng());
    expect(again.applied).toBe(false);
    expect(again.received).toBeNull();
    expect(again.save).toBe(first.save);
  });

  it('appliedDeliveries 记下编号，只留最近 200 个', () => {
    const old = Array.from({ length: 200 }, (_, i) => `old${i}`);
    const save = { ...saveOf([individual({ uid: 'gone' })], ['gone']), appliedDeliveries: old };
    const { save: next } = applyDelivery(save, delivery({ id: 'new' }), NOW, rng());
    expect(next.appliedDeliveries).toHaveLength(200);
    expect(next.appliedDeliveries[0]).toBe('old1');
    expect(next.appliedDeliveries.at(-1)).toBe('new');
  });
});

/** 协作捕捉的交付单（C6，S34）：默认是发起人那张（带个体差异和遭遇编号）。 */
function coop(overrides: Partial<CoopDelivery> = {}): CoopDelivery {
  return {
    id: 'coop-1',
    kind: 'coop',
    at: NOW,
    creatureId: '008',
    level: 18,
    shiny: false,
    location: 'server-room',
    traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
    encounterId: null,
    partner: '乙',
    ...overrides,
  };
}

describe('applyDelivery：协作捕捉（C6，S34）', () => {
  it('按抓到处理：加进收藏，写 caught 事件、图鉴（seen、caught、bestStage）和日志；个体是新抓到的（reviewed 为 false，没有 received）', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const single = coop();
    const outcome = applyDelivery(save, single, NOW, rng());
    expect(outcome.applied).toBe(true);
    expect(outcome.delivery).toBe(single);
    expect(outcome.evolved).toBeNull();

    const got = outcome.received;
    expect(got).toMatchObject({
      creatureId: '008',
      level: 18,
      shiny: false,
      location: 'server-room',
      stage: 'alpha',
      reviewed: false,
      traits: single.traits,
    });
    expect(got?.received).toBeUndefined();
    expect(outcome.save.collection.map((item) => item.uid)).toEqual(['keep', got?.uid]);

    const next = outcome.save;
    expect(next.events.at(-1)).toMatchObject({
      type: 'caught',
      creatureId: '008',
      uid: got?.uid,
      shiny: false,
      location: 'server-room',
    });
    expect(next.dex.seen).toContain('008');
    expect(next.dex.caught).toContain('008');
    expect(next.dex.bestStage['008']).toBe('alpha');
    expect(next.log[0]).toEqual({ at: NOW, text: 'caught: 死锁双蛇 @机房（和 乙 一起）', tone: 'ok' });
    // 队伍不满时上阵（和抓到时一样）
    expect(next.team).toEqual(['keep', got?.uid]);
    expect(next.appliedDeliveries).toEqual(['coop-1']);
  });

  it('带的遭遇编号对得上：那个遭遇按抓到结束，该地点开始下一轮倒计时', () => {
    const spawned = forceSpawn(newSave(NOW, rng()).world, 'server-room', '008', NOW, rng());
    const encounterId = spawned.world.locations['server-room'].encounter?.id ?? 'missing';
    const save = { ...saveOf([individual({ uid: 'keep' })], ['keep']), world: spawned.world };

    const { save: next } = applyDelivery(save, coop({ encounterId }), NOW, rng());
    const state = next.world.locations['server-room'];
    expect(state.encounter).toBeNull();
    expect(state.nextRefreshAt).toBeGreaterThanOrEqual(NOW + spawnConfig.refreshIntervalMs.min);
    expect(state.nextRefreshAt).toBeLessThanOrEqual(NOW + spawnConfig.refreshIntervalMs.max);
    expect(state.empty).toBe(false);
  });

  it('遭遇编号对不上（已经离开或被换掉）：只加进收藏，世界不动', () => {
    const spawned = forceSpawn(newSave(NOW, rng()).world, 'server-room', '008', NOW, rng());
    const save = { ...saveOf([individual({ uid: 'keep' })], ['keep']), world: spawned.world };

    const { save: next, applied } = applyDelivery(save, coop({ encounterId: 'nope' }), NOW, rng());
    expect(applied).toBe(true);
    expect(next.world).toEqual(save.world);
    expect(next.collection).toHaveLength(2);
  });

  it('帮忙的人那张没有个体差异（traits 为 null）：用自己的随机数生成，和同种子的 rollTraits 一样', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const helper = coop({ traits: null, encounterId: null, partner: '甲' });
    const { received } = applyDelivery(save, helper, NOW, rng());
    expect(received?.traits).toEqual(rollTraits(createRng(9)));
  });

  it('同一张单重复应用：存档原样返回，applied 为 false', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const first = applyDelivery(save, coop(), NOW, rng());
    const again = applyDelivery(first.save, coop(), NOW, rng());
    expect(again.applied).toBe(false);
    expect(again.received).toBeNull();
    expect(again.save).toBe(first.save);
  });

  it('出战队伍已经满了：新抓到的只进收藏，不进队伍', () => {
    const save = saveOf(
      [individual({ uid: 'a' }), individual({ uid: 'b' }), individual({ uid: 'c' })],
      ['a', 'b', 'c'],
    );
    const { save: next } = applyDelivery(save, coop(), NOW, rng());
    expect(next.collection).toHaveLength(4);
    expect(next.team).toEqual(['a', 'b', 'c']);
  });
});

describe('applyDelivery：评审台与压测演练场（v0.6）', () => {
  it('review 交付单：加复用点和捕获块、写日志、防重复应用', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const delivery = {
      id: 'review-1',
      kind: 'review' as const,
      at: NOW,
      prTitle: 'fix: 登录判断',
      allPassedBonus: true,
      blocks: { exception: 1 },
      points: 22,
    };
    const first = applyDelivery(save, delivery, NOW, rng());
    expect(first.applied).toBe(true);
    expect(first.save.supplies.points).toBe(save.supplies.points + 22);
    expect(first.save.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 1);
    expect(first.save.log[0]?.text).toContain('review:');

    const second = applyDelivery(first.save, delivery, NOW, rng());
    expect(second.applied).toBe(false);
    expect(second.save).toBe(first.save);
  });

  it('stress 交付单：加复用点和首通捕获块、写日志、防重复应用', () => {
    const save = saveOf([individual({ uid: 'keep' })], ['keep']);
    const delivery = {
      id: 'stress-1',
      kind: 'stress' as const,
      at: NOW,
      runId: 7,
      waves: 10,
      qps: 25000,
      milestones: [3, 6, 10],
      blocks: { runtime: 2, exception: 2, throwable: 2 },
      points: 40,
    };
    const first = applyDelivery(save, delivery, NOW, rng());
    expect(first.applied).toBe(true);
    expect(first.save.supplies.points).toBe(save.supplies.points + 40);
    expect(first.save.supplies.blocks.throwable).toBe(save.supplies.blocks.throwable + 2);
    expect(first.save.log[0]?.text).toContain('25000 QPS');

    const second = applyDelivery(first.save, delivery, NOW, rng());
    expect(second.applied).toBe(false);
  });
});
