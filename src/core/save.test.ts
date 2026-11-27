import { describe, expect, it, vi } from 'vitest';
import { creatures } from '../data/creatures';
import { createWorld } from './world';
import { createRng } from './rng';
import {
  addCaught,
  appendEvent,
  markCaught,
  MAX_EVENTS,
  migrate,
  markSeen,
  newSave,
  parseSave,
  SAVE_VERSION,
  type Individual,
  type SaveEvent,
  type SaveV2,
} from './save';
import { defaultLoadout, skillFieldsOf, skillsKnownAt } from './stats';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const STARTER = creatures.find((c) => c.special === 'starter');

function rng() {
  return createRng(7);
}

/** 手填一只收藏里的个体；技能字段按等级算出来，除非调用方覆盖。 */
function individual(overrides: Partial<Individual> = {}): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 3;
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
    ...skillFieldsOf(creatureId, level),
    ...overrides,
  };
}

/** 把 v2 存档还原成 v1 的样子：没有 team，个体没有 learned / loadout，版本号是 1。 */
function asV1(save: SaveV2): Record<string, unknown> {
  const raw: Record<string, unknown> = JSON.parse(JSON.stringify(save));
  raw.version = 1;
  delete raw.team;
  const items = (raw.collection as Record<string, unknown>[]).map((item) => {
    const copy = { ...item };
    delete copy.learned;
    delete copy.loadout;
    return copy;
  });
  raw.collection = items;
  return raw;
}

/** 当前版本存档的可变副本，用来改坏某个字段后再 parseSave。 */
function rawOf(save: SaveV2): Record<string, unknown> {
  return JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
}

describe('newSave', () => {
  it('创建 v2 空存档，并送一只 Lv.5 的开局精灵，队伍就是它', () => {
    const save = newSave(NOW, rng());

    expect(save.version).toBe(SAVE_VERSION);
    expect(save.playerId).toMatch(/^[0-9a-f]{12}$/);
    expect(save.createdAt).toBe(NOW);
    expect(save.updatedAt).toBe(NOW);
    expect(save.collection).toHaveLength(1);
    expect(save.collection[0]).toMatchObject({
      creatureId: STARTER?.id,
      level: 5,
      exp: 0,
      stage: 'alpha',
      shiny: false,
      caughtAt: NOW,
      location: 'starter',
    });
    expect(save.collection[0].learned).toEqual(skillsKnownAt(STARTER?.id ?? '', 5));
    expect(save.collection[0].loadout).toEqual(defaultLoadout(STARTER?.id ?? '', 5));
    expect(save.team).toEqual([save.collection[0].uid]);
    expect(save.dex).toEqual({
      seen: [STARTER?.id],
      caught: [STARTER?.id],
    });
    expect(save.log).toEqual([]);
    expect(save.events).toEqual([]);
    for (const location of Object.values(save.world.locations)) {
      expect(location).toEqual({ encounter: null, nextRefreshAt: NOW, empty: false });
    }
  });

  it('开局精灵按 special 字段找，不写死编号', () => {
    expect(STARTER).toBeDefined();
    expect(newSave(NOW, rng()).collection[0].creatureId).toBe(STARTER?.id);
  });
});

describe('markSeen', () => {
  it('加入 dex.seen，去重并按编号排序', () => {
    const save = newSave(NOW, rng());
    const seen = markSeen(markSeen(save, '003'), '001');
    expect(seen.dex.seen).toEqual(['001', '003', STARTER?.id].sort());
    expect(seen.dex.caught).toEqual([STARTER?.id]);
  });

  it('已经记过时原样返回，不产生新对象', () => {
    const save = markSeen(newSave(NOW, rng()), '001');
    expect(markSeen(save, '001')).toBe(save);
  });
});

describe('markCaught', () => {
  it('进化形态记为已捕获：seen 和 caught 都写，但收集不变', () => {
    const save = newSave(NOW, rng());
    const next = markCaught(save, '003');
    expect(next.dex.seen).toContain('003');
    expect(next.dex.caught).toContain('003');
    expect(next.collection).toBe(save.collection);
    expect(markCaught(next, '003')).toBe(next);
  });
});

describe('addCaught', () => {
  it('加入收集，同时写 dex.seen 和 dex.caught', () => {
    const save = addCaught(newSave(NOW, rng()), individual());
    expect(save.collection).toHaveLength(2);
    expect(save.collection[1]).toMatchObject({ creatureId: '001', location: 'workspace' });
    expect(save.dex.seen).toEqual(['001', STARTER?.id].sort());
    expect(save.dex.caught).toEqual(['001', STARTER?.id].sort());
  });

  it('同种精灵再抓一只，图鉴编号不重复', () => {
    const first = addCaught(newSave(NOW, rng()), individual());
    const second = addCaught(first, individual({ uid: 'bbbbbbbbbbbb' }));
    expect(second.collection).toHaveLength(3);
    expect(second.dex.caught.filter((id) => id === '001')).toHaveLength(1);
  });

  it('新个体不带技能字段时按等级补上 learned 和 loadout', () => {
    const { uid, creatureId, level, exp, stage, traits, shiny, caughtAt, location } = individual({
      level: 12,
    });
    const save = addCaught(newSave(NOW, rng()), {
      uid,
      creatureId,
      level,
      exp,
      stage,
      traits,
      shiny,
      caughtAt,
      location,
    });
    const added = save.collection[1];
    expect(added.learned).toEqual(skillsKnownAt('001', 12));
    expect(added.loadout).toEqual(defaultLoadout('001', 12));
  });

  it('队伍不满 3 只时自动加到队尾，满了不加入（D27）', () => {
    const one = newSave(NOW, rng());
    expect(one.team).toHaveLength(1);

    const two = addCaught(one, individual({ uid: 'bbbbbbbbbbbb' }));
    const three = addCaught(two, individual({ uid: 'cccccccccccc' }));
    expect(three.team).toEqual([one.collection[0].uid, 'bbbbbbbbbbbb', 'cccccccccccc']);

    const four = addCaught(three, individual({ uid: 'dddddddddddd' }));
    expect(four.collection).toHaveLength(4);
    expect(four.team).toEqual(three.team);
  });
});

describe('appendEvent', () => {
  it('只保留最近 500 条', () => {
    let save = newSave(NOW, rng());
    for (let i = 0; i < MAX_EVENTS + 5; i++) {
      save = appendEvent(save, event(i));
    }
    expect(save.events).toHaveLength(MAX_EVENTS);
    expect(save.events[0].at).toBe(5);
    expect(save.events[MAX_EVENTS - 1].at).toBe(MAX_EVENTS + 4);
  });
});

describe('migrate', () => {
  it('v2 存档原样读回，并保留收集、图鉴、世界和队伍', () => {
    const first = addCaught(newSave(NOW, rng()), individual());
    const cloned: unknown = JSON.parse(JSON.stringify(first));

    const again = migrate(cloned, NOW + 60_000, rng());
    expect(again.playerId).toBe(first.playerId);
    expect(again.collection).toEqual(first.collection);
    expect(again.dex).toEqual(first.dex);
    expect(again.world).toEqual(first.world);
    expect(again.createdAt).toBe(first.createdAt);
    expect(again.team).toEqual(first.team);
  });

  it('v1 存档升到 v2：每只补 learned / loadout，队伍是等级最高的 3 只（D26）', () => {
    const base = newSave(NOW, rng());
    const save: SaveV2 = {
      ...base,
      collection: [
        base.collection[0],
        individual({ uid: 'aaaaaaaaaaaa', creatureId: '015', level: 20, caughtAt: NOW + 2 }),
        individual({ uid: 'bbbbbbbbbbbb', creatureId: '012', level: 20, caughtAt: NOW + 1 }),
        individual({ uid: 'cccccccccccc', creatureId: '001', level: 9, caughtAt: NOW + 3 }),
        individual({ uid: 'dddddddddddd', creatureId: '002', level: 30, caughtAt: NOW + 4 }),
      ],
    };

    const migrated = migrate(asV1(save), NOW + 60_000, rng());

    expect(migrated.version).toBe(2);
    expect(migrated.playerId).toBe(save.playerId);
    expect(migrated.collection).toHaveLength(5);
    for (const item of migrated.collection) {
      expect(item.learned).toEqual(skillsKnownAt(item.creatureId, item.level));
      expect(item.loadout).toEqual(defaultLoadout(item.creatureId, item.level));
    }
    // 30 级最高，然后两只 20 级（caughtAt 早的在前），第 4 名（9 级）不进队伍
    expect(migrated.team).toEqual(['dddddddddddd', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
  });

  it('手写的最小 v1 存档（字符串）能读进来，队伍是等级最高的那只', () => {
    const text = JSON.stringify({
      version: 1,
      playerId: 'abcdef012345',
      createdAt: NOW,
      updatedAt: NOW,
      collection: [
        {
          uid: 'aaaaaaaaaaaa',
          creatureId: '030',
          level: 5,
          exp: 0,
          stage: 'alpha',
          traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
          shiny: false,
          caughtAt: NOW,
          location: 'starter',
        },
        {
          uid: 'bbbbbbbbbbbb',
          creatureId: '001',
          level: 10,
          exp: 0,
          stage: 'alpha',
          traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
          shiny: false,
          caughtAt: NOW + 1,
          location: 'workspace',
        },
      ],
      dex: { seen: ['001', '030'], caught: ['001', '030'] },
      world: createWorld(NOW),
      log: [],
      events: [],
    });

    const save = migrate(JSON.parse(text), NOW, rng());

    expect(save.version).toBe(2);
    expect(save.playerId).toBe('abcdef012345');
    expect(save.team).toEqual(['bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
    expect(save.collection[1]).toMatchObject({
      uid: 'bbbbbbbbbbbb',
      learned: skillsKnownAt('001', 10),
      loadout: defaultLoadout('001', 10),
    });
    expect(save.collection[0].loadout).toEqual(defaultLoadout('030', 5));
  });

  it('null、非对象、缺字段、结构不对都返回新存档', () => {
    const fresh = newSave(NOW, rng());
    for (const raw of [null, 'x', 42, [], {}, { version: 1 }, { version: 1, world: {} }]) {
      const save = migrate(raw, NOW, rng());
      expect(save.collection).toEqual(fresh.collection);
      expect(save.playerId).not.toBe(undefined);
      expect(save.version).toBe(SAVE_VERSION);
    }
  });

  it('比当前版本新的存档按新存档处理', () => {
    const save = migrate({ version: 99 }, NOW, rng());
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.collection).toHaveLength(1);
  });

  it('按 migrations 表逐级执行：注入假的 v0 → v1 迁移', () => {
    const fake = vi.fn((raw: Record<string, unknown>) => ({
      ...newSave(NOW, createRng(99)),
      playerId: 'migrated-from-v0',
      marker: raw.version,
    }));

    const save = migrate({ version: 0 }, NOW, rng(), { 0: fake });

    expect(fake).toHaveBeenCalledTimes(1);
    expect(save.playerId).toBe('migrated-from-v0');
  });

  it('迁移没有把版本号变大时，按新存档处理', () => {
    const fake = vi.fn(() => ({ version: 0 }));
    const save = migrate({ version: 0 }, NOW, rng(), { 0: fake });
    expect(fake).toHaveBeenCalledTimes(1);
    expect(save.collection).toHaveLength(1);
    expect(save.playerId).not.toBe(undefined);
  });

  it('缺少某一级的迁移时，按新存档处理', () => {
    const save = migrate({ version: 0 }, NOW, rng());
    expect(save.collection).toHaveLength(1);
  });

  it('存档里的世界结构不对时，按新存档处理', () => {
    const first = newSave(NOW, rng());
    const raw = rawOf(first);
    raw.world = { version: 1, locations: {} };
    const save = migrate(raw, NOW, rng());
    expect(save.collection).toHaveLength(1);
    expect(save.collection[0].location).toBe('starter');
  });

  it('存档里的未知精灵编号会让整份存档作废', () => {
    const first = newSave(NOW, rng());
    const raw = rawOf(first) as unknown as SaveV2;
    raw.dex.seen.push('999');
    const save = migrate(raw, NOW, rng());
    expect(save.dex.seen).toEqual([STARTER?.id]);
  });
});

describe('parseSave 的 v2 字段校验（坏档按新存档处理）', () => {
  const save = addCaught(newSave(NOW, rng()), individual());

  it('正常的 v2 存档通过', () => {
    expect(parseSave(rawOf(save), NOW)).not.toBeNull();
  });

  it('队伍里有不在收藏里的 uid、重复的 uid、超过 3 只都是坏档', () => {
    const unknown = rawOf(save);
    unknown.team = ['zzzzzzzzzzzz'];
    expect(parseSave(unknown, NOW)).toBeNull();

    const dup = rawOf(save);
    dup.team = [save.team[0], save.team[0]];
    expect(parseSave(dup, NOW)).toBeNull();

    const four = addCaught(
      addCaught(
        addCaught(save, individual({ uid: 'b'.repeat(12) })),
        individual({ uid: 'c'.repeat(12) }),
      ),
      individual({ uid: 'd'.repeat(12) }),
    );
    const tooMany = rawOf(four);
    tooMany.team = four.collection.map((item) => item.uid);
    expect(parseSave(tooMany, NOW)).toBeNull();
  });

  it('learned 或 loadout 里有不存在的技能、loadout 不在 learned 里、数量不对都是坏档', () => {
    const badSkill = rawOf(save);
    (badSkill.collection as Record<string, unknown>[])[1].learned = ['no-such-skill'];
    expect(parseSave(badSkill, NOW)).toBeNull();

    const outside = rawOf(save);
    (outside.collection as Record<string, unknown>[])[1].loadout = ['stack-refactor'];
    expect(parseSave(outside, NOW)).toBeNull();

    const empty = rawOf(save);
    (empty.collection as Record<string, unknown>[])[1].loadout = [];
    expect(parseSave(empty, NOW)).toBeNull();

    const tooMany = rawOf(save);
    const item = (tooMany.collection as Record<string, unknown>[])[1];
    item.learned = ['common-poke', 'common-spare', 'common-slack', 'common-blame', 'bug-typo'];
    item.loadout = [...(item.learned as string[])];
    expect(parseSave(tooMany, NOW)).toBeNull();
  });

  it('只有进化事件可以写开局赠送的 starter 作为地点', () => {
    const evolved = rawOf(
      appendEvent(save, { at: NOW, type: 'evolved', creatureId: '031', location: 'starter' }),
    );
    expect(parseSave(evolved, NOW)).not.toBeNull();

    const caught = rawOf(save);
    caught.events = [{ at: NOW, type: 'caught', creatureId: '001', location: 'starter' }];
    expect(parseSave(caught, NOW)).toBeNull();
  });
});

function event(at: number): SaveEvent {
  return { at, type: 'released', creatureId: '001', location: 'workspace' };
}
