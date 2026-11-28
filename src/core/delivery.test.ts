import { describe, expect, it } from 'vitest';
import { createRng } from './rng';
import { applyDelivery, type TradeDelivery } from './delivery';
import { newSave, type Individual, type SaveV6 } from './save';
import { defaultLoadout, skillsKnownAt } from './stats';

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
function saveOf(collection: Individual[], team: string[], defense: string[] = []): SaveV6 {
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
