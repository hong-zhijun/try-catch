import { describe, expect, it, vi } from 'vitest';
import { creatures } from '../data/creatures';
import { traitConfig } from '../data/traits';
import { applyBattleGrowth } from './growth';
import { createWorld } from './world';
import { createRng } from './rng';
import {
  addCaught,
  addToCollection,
  appendEvent,
  emptyGym,
  markCaught,
  MAX_EVENTS,
  migrate,
  markSeen,
  newSave,
  parseSave,
  recordBestStage,
  SAVE_VERSION,
  type Individual,
  type SaveEvent,
  type SaveV10,
} from './save';
import { defaultLoadout, expToNext, skillFieldsOf, skillsKnownAt } from './stats';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const STARTER = creatures.find((c) => c.special === 'starter');
const STARTER_ID = STARTER?.id ?? '';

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
    reviewed: false,
    ...skillFieldsOf(creatureId, level),
    ...overrides,
  };
}

/** 把 v3 存档还原成 v1 的样子：没有 team 和 bestStage，个体没有 learned / loadout，版本号是 1。 */
function asV1(save: SaveV10): Record<string, unknown> {
  const raw: Record<string, unknown> = JSON.parse(JSON.stringify(save));
  raw.version = 1;
  delete raw.team;
  delete (raw.dex as Record<string, unknown>).bestStage;
  const items = (raw.collection as Record<string, unknown>[]).map((item) => {
    const copy = { ...item };
    delete copy.learned;
    delete copy.loadout;
    return copy;
  });
  raw.collection = items;
  return raw;
}

/** 把 v3 存档还原成 v2 的样子：版本号是 2，图鉴没有 bestStage（个体本来就带 stage）。 */
function asV2(save: SaveV10): Record<string, unknown> {
  const raw = rawOf(save);
  raw.version = 2;
  delete (raw.dex as Record<string, unknown>).bestStage;
  return raw;
}

/** 当前版本存档的可变副本，用来改坏某个字段后再 parseSave。 */
function rawOf(save: SaveV10): Record<string, unknown> {
  return JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
}

describe('newSave', () => {
  it('创建 v3 空存档，并送一只 Lv.5 的开局精灵，队伍就是它', () => {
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
      reviewed: false,
    });
    expect(save.collection[0].learned).toEqual(skillsKnownAt(STARTER?.id ?? '', 5));
    expect(save.collection[0].loadout).toEqual(defaultLoadout(STARTER?.id ?? '', 5));
    expect(save.team).toEqual([save.collection[0].uid]);
    expect(save.dex).toEqual({
      seen: [STARTER?.id],
      caught: [STARTER?.id],
      bestStage: { [STARTER_ID]: 'alpha' },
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
    const { uid, creatureId, level, exp, stage, traits, shiny, caughtAt, location, reviewed } =
      individual({ level: 12 });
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
      reviewed,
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

  it('抓到的个体按阶段记入 bestStage；同种再抓一只较低的阶段不会降下来（B5）', () => {
    const beta = addCaught(newSave(NOW, rng()), individual({ uid: 'bbbbbbbbbbbb', stage: 'beta' }));
    expect(beta.dex.bestStage['001']).toBe('beta');

    const again = addCaught(beta, individual({ uid: 'cccccccccccc', stage: 'alpha' }));
    expect(again.dex.bestStage['001']).toBe('beta');
  });
});

describe('addToCollection（B5：放进收藏，不自动上阵）', () => {
  it('收藏和图鉴都写，队伍不变', () => {
    const one = newSave(NOW, rng());
    const added = addToCollection(one, individual({ uid: 'bbbbbbbbbbbb' }));
    expect(added.collection).toHaveLength(2);
    expect(added.dex.caught).toContain('001');
    expect(added.team).toEqual(one.team);
  });
});

describe('recordBestStage（D38）', () => {
  it('只升不降：比已记的低时原样返回，升高时更新', () => {
    const save = newSave(NOW, rng());
    const beta = recordBestStage(save, '001', 'beta');
    expect(beta.dex.bestStage['001']).toBe('beta');
    expect(recordBestStage(beta, '001', 'alpha')).toBe(beta);
    expect(recordBestStage(beta, '001', 'beta')).toBe(beta);
    expect(recordBestStage(beta, '001', 'rc').dex.bestStage['001']).toBe('rc');
  });

  it('不影响其他精灵的记录', () => {
    const save = recordBestStage(newSave(NOW, rng()), '001', 'lts');
    expect(save.dex.bestStage).toEqual({ [STARTER_ID]: 'alpha', '001': 'lts' });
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
  it('v3 存档原样读回，并保留收集、图鉴（含 bestStage）、世界和队伍', () => {
    const first = addCaught(newSave(NOW, rng()), individual({ stage: 'rc' }));
    const cloned: unknown = JSON.parse(JSON.stringify(first));

    const again = migrate(cloned, NOW + 60_000, rng());
    expect(again.playerId).toBe(first.playerId);
    expect(again.collection).toEqual(first.collection);
    expect(again.dex).toEqual(first.dex);
    expect(again.world).toEqual(first.world);
    expect(again.createdAt).toBe(first.createdAt);
    expect(again.team).toEqual(first.team);
  });

  it('v1 存档升到当前版本：每只补 learned / loadout，队伍是等级最高的 3 只（D26），图鉴补 bestStage', () => {
    const base = newSave(NOW, rng());
    const save: SaveV10 = {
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

    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.playerId).toBe(save.playerId);
    expect(migrated.collection).toHaveLength(5);
    // 3 → 4（B8）会给等级 ≥ 20 的补上编辑器技能（追加在 learned 末尾），出战技能不动
    const editorSkills: Record<string, string> = traitConfig.editorSkill;
    for (const item of migrated.collection) {
      const editorSkill = item.level >= 20 ? [editorSkills[item.traits.editor]] : [];
      expect(item.learned).toEqual([...skillsKnownAt(item.creatureId, item.level), ...editorSkill]);
      expect(item.loadout).toEqual(defaultLoadout(item.creatureId, item.level));
    }
    // 30 级最高，然后两只 20 级（caughtAt 早的在前），第 4 名（9 级）不进队伍
    expect(migrated.team).toEqual(['dddddddddddd', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
    expect(migrated.dex.bestStage).toEqual({
      [STARTER_ID]: 'alpha',
      '015': 'alpha',
      '012': 'alpha',
      '001': 'alpha',
      '002': 'alpha',
    });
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
          reviewed: false,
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
          reviewed: false,
        },
      ],
      dex: { seen: ['001', '030'], caught: ['001', '030'] },
      world: createWorld(NOW),
      log: [],
      events: [],
    });

    const save = migrate(JSON.parse(text), NOW, rng());

    expect(save.version).toBe(SAVE_VERSION);
    expect(save.playerId).toBe('abcdef012345');
    expect(save.team).toEqual(['bbbbbbbbbbbb', 'aaaaaaaaaaaa']);
    expect(save.collection[1]).toMatchObject({
      uid: 'bbbbbbbbbbbb',
      learned: skillsKnownAt('001', 10),
      loadout: defaultLoadout('001', 10),
    });
    expect(save.collection[0].loadout).toEqual(defaultLoadout('030', 5));
    expect(save.dex.bestStage).toEqual({ '030': 'alpha', '001': 'alpha' });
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
    const raw = rawOf(first);
    (raw.dex as { seen: string[] }).seen.push('999');
    const save = migrate(raw, NOW, rng());
    expect(save.dex.seen).toEqual([STARTER?.id]);
  });
});

describe('v2 → v3 迁移（B5）', () => {
  it('v2 存档升到 v3：图鉴的 bestStage 按收藏里每种精灵的最高阶段算（v2 里都是 alpha）', () => {
    const v2 = asV2(addCaught(newSave(NOW, rng()), individual({ uid: 'bbbbbbbbbbbb' })));
    const migrated = migrate(v2, NOW, rng());

    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.dex.bestStage).toEqual({ [STARTER_ID]: 'alpha', '001': 'alpha' });
    expect(migrated.collection.every((item) => item.stage === 'alpha')).toBe(true);
  });

  it('bestStage 只看收藏：图鉴里有、收藏里已经没有的编号（进化走的形态）不记', () => {
    const raw = asV2(newSave(NOW, rng()));
    const dex = raw.dex as { seen: string[]; caught: string[] };
    dex.seen.push('003');
    dex.caught.push('003');

    const migrated = migrate(raw, NOW, rng());

    expect(migrated.dex.caught).toContain('003');
    expect(migrated.dex.bestStage).toEqual({ [STARTER_ID]: 'alpha' });
  });

  it('迁移后的存档能正常读回，之后的 bestStage 只升不降', () => {
    const migrated = migrate(asV2(newSave(NOW, rng())), NOW, rng());
    const rc = recordBestStage(migrated, STARTER_ID, 'rc');
    const again = migrate(JSON.parse(JSON.stringify(rc)) as unknown, NOW, rng());
    expect(again.dex.bestStage).toEqual({ [STARTER_ID]: 'rc' });
    expect(recordBestStage(again, STARTER_ID, 'alpha')).toBe(again);
  });
});

describe('parseSave 的 v2 字段校验（坏档按新存档处理）', () => {
  const save = addCaught(newSave(NOW, rng()), individual());

  it('正常的存档通过', () => {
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

  it('个体的阶段必须是五个阶段之一（B5）', () => {
    const bad = rawOf(save);
    (bad.collection as Record<string, unknown>[])[1].stage = 'mythic';
    expect(parseSave(bad, NOW)).toBeNull();

    const lts = rawOf(save);
    (lts.collection as Record<string, unknown>[])[1].stage = 'lts';
    expect(parseSave(lts, NOW)).not.toBeNull();
  });

  it('图鉴的 bestStage 必须是精灵编号到阶段的映射，缺了也是坏档（B5）', () => {
    const badStage = rawOf(save);
    (badStage.dex as Record<string, unknown>).bestStage = { '001': 'mythic' };
    expect(parseSave(badStage, NOW)).toBeNull();

    const unknownCreature = rawOf(save);
    (unknownCreature.dex as Record<string, unknown>).bestStage = { '999': 'alpha' };
    expect(parseSave(unknownCreature, NOW)).toBeNull();

    const missing = rawOf(save);
    delete (missing.dex as Record<string, unknown>).bestStage;
    expect(parseSave(missing, NOW)).toBeNull();

    const ok = rawOf(save);
    (ok.dex as Record<string, unknown>).bestStage = { '001': 'lts' };
    expect(parseSave(ok, NOW)).not.toBeNull();
  });
});

describe('进化记 bestStage（B5，D37、D38）', () => {
  it('进化后的编号也记入 bestStage，阶段保留（rc 个体进化后仍是 rc）', () => {
    const ind = individual({ creatureId: '001', level: 15, stage: 'rc' });
    const save = addCaught(newSave(NOW, rng()), ind);

    const result = applyBattleGrowth(save, [{ uid: ind.uid, exp: expToNext(15) }], false, NOW);

    expect(result.save.collection.find((item) => item.uid === ind.uid)).toMatchObject({
      creatureId: '002',
      stage: 'rc',
    });
    expect(result.save.dex.bestStage['002']).toBe('rc');
    expect(result.save.dex.bestStage['001']).toBe('rc');
  });
});

function event(at: number): SaveEvent {
  return { at, type: 'released', creatureId: '001', location: 'workspace' };
}

describe('v3 → v4 迁移（B8）', () => {
  /** v3 存档：和 v4 的结构一样，只是 version 是 3、个体没有补编辑器技能。 */
  function asV3(save: SaveV10): Record<string, unknown> {
    const raw = rawOf(save);
    raw.version = 3;
    return raw;
  }

  it('SAVE_VERSION 是 10（派遣起）', () => {
    expect(SAVE_VERSION).toBe(10);
    expect(newSave(NOW, rng()).version).toBe(10);
  });

  it('等级 ≥ 20 且还没学会编辑器技能的个体，补进 learned 末尾；loadout 不动', () => {
    const base = newSave(NOW, rng());
    const v3 = asV3({
      ...base,
      collection: [
        individual({
          uid: 'aaaaaaaaaaaa',
          creatureId: '001',
          level: 25,
          traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
          learned: ['common-poke', 'bug-typo'],
          loadout: ['common-poke', 'bug-typo'],
        }),
      ],
      team: ['aaaaaaaaaaaa'],
    });
    const migrated = migrate(v3, NOW, rng());
    const item = migrated.collection.find((x) => x.uid === 'aaaaaaaaaaaa');
    expect(item?.learned).toEqual(['common-poke', 'bug-typo', 'editor-vim']);
    expect(item?.loadout).toEqual(['common-poke', 'bug-typo']);
  });

  it('等级不到 20 的不补；已经学会的不重复补；不在编辑器表里的不补', () => {
    const base = newSave(NOW, rng());
    const v3 = asV3({
      ...base,
      collection: [
        individual({
          uid: 'aaaaaaaaaaaa',
          creatureId: '001',
          level: 19,
          traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
          learned: ['common-poke'],
          loadout: ['common-poke'],
        }),
        individual({
          uid: 'bbbbbbbbbbbb',
          creatureId: '001',
          level: 30,
          traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
          learned: ['common-poke', 'editor-vim'],
          loadout: ['common-poke', 'editor-vim'],
        }),
      ],
      team: [],
    });
    const migrated = migrate(v3, NOW, rng());
    const low = migrated.collection.find((x) => x.uid === 'aaaaaaaaaaaa');
    const high = migrated.collection.find((x) => x.uid === 'bbbbbbbbbbbb');
    expect(low?.learned).toEqual(['common-poke']);
    expect(high?.learned).toEqual(['common-poke', 'editor-vim']);
  });

  it('迁移后的存档通过 parseSave 校验，队伍不变', () => {
    const base = newSave(NOW, rng());
    const withCaught = addCaught(
      base,
      individual({ uid: 'cccccccccccc', creatureId: '002', level: 22 }),
    );
    const migrated = migrate(asV3(withCaught), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.collection.find((x) => x.uid === 'cccccccccccc')?.learned).toContain(
      'editor-vim',
    );
    // 队伍没满，抓到的那只自动上阵（D27），迁移不改队伍
    expect(migrated.team).toEqual(withCaught.team);
  });
});

describe('编辑器技能：新抓到的个体（B8）', () => {
  it('新抓的 Lv.25 个体自带编辑器技能：learned 里有，出战技能取最后 4 个', () => {
    // 不传 learned / loadout：和真实抓到时一样，由 skillFieldsOf 按个体差异算
    const caught = addCaught(newSave(NOW, rng()), {
      uid: 'dddddddddddd',
      creatureId: '001',
      level: 25,
      exp: 0,
      stage: 'alpha',
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      shiny: false,
      caughtAt: NOW + 5,
      location: 'workspace',
      reviewed: false,
    });
    const item = caught.collection.find((x) => x.uid === 'dddddddddddd');
    expect(item?.learned).toContain('editor-vim');
    expect(item?.loadout).toEqual(defaultLoadout('001', 25, item?.traits));
    expect(item?.loadout).toHaveLength(4);
  });
});

/** 把当前版本存档还原成 v4 的样子：版本号是 4，没有防守队（C3）。 */
function asV4(save: SaveV10): Record<string, unknown> {
  const raw = rawOf(save);
  raw.version = 4;
  delete raw.defense;
  return raw;
}

describe('v4 → v5 迁移（C3，S17）', () => {
  it('v4 存档升到当前版本：防守队等于当时的出战队伍', () => {
    const base = newSave(NOW, rng());
    const withCaught = addCaught(
      base,
      individual({ uid: 'cccccccccccc', creatureId: '002', level: 22 }),
    );
    const migrated = migrate(asV4(withCaught), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.team).toEqual(withCaught.team);
    expect(migrated.defense).toEqual(withCaught.team);
  });

  it('新存档的防守队和出战队伍一样（开局那只蛋）', () => {
    const save = newSave(NOW, rng());
    expect(save.defense).toEqual(save.team);
    expect(save.defense).toHaveLength(1);
  });

  it('parseSave 校验 defense，规则和 team 一样：不在收藏里、重复、超过 3 只、不是数组都是坏档', () => {
    const save = newSave(NOW, rng());
    const uid = save.team[0];
    const bad = (defense: unknown): unknown => ({ ...rawOf(save), defense });
    expect(parseSave(bad([uid]), NOW)).not.toBeNull();
    expect(parseSave(bad(['zzzzzzzzzzzz']), NOW)).toBeNull();
    expect(parseSave(bad([uid, uid]), NOW)).toBeNull();
    expect(parseSave(bad([uid, uid, uid, uid]), NOW)).toBeNull();
    expect(parseSave(bad(uid), NOW)).toBeNull();
    const withoutDefense = rawOf(save);
    delete withoutDefense.defense;
    expect(parseSave(withoutDefense, NOW)).toBeNull();
  });

  it('防守队可以和出战队伍不同，且可以为空', () => {
    const save = newSave(NOW, rng());
    const raw = { ...rawOf(save), defense: [] };
    expect(parseSave(raw, NOW)?.defense).toEqual([]);
  });
});

/** 把当前存档改回 v5 的样子：没有 appliedDeliveries，个体没有 reviewed、received。 */
function asV5(save: SaveV10): Record<string, unknown> {
  const raw = rawOf(save);
  raw.version = 5;
  delete raw.appliedDeliveries;
  raw.collection = save.collection.map((item) => {
    const copy: Record<string, unknown> = { ...item };
    delete copy.reviewed;
    delete copy.received;
    return copy;
  });
  return raw;
}

describe('v5 → v6 迁移（C4，S16、S27）', () => {
  it('每只个体补 reviewed: false，存档补空的 appliedDeliveries', () => {
    const base = newSave(NOW, rng());
    const withCaught = addCaught(
      base,
      individual({ uid: 'cccccccccccc', creatureId: '002', level: 22 }),
    );
    const migrated = migrate(asV5(withCaught), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.appliedDeliveries).toEqual([]);
    expect(migrated.collection.map((item) => item.reviewed)).toEqual([false, false]);
    expect(migrated.collection[1].uid).toBe('cccccccccccc');
    expect(migrated.collection[1].received).toBeUndefined();
  });

  it('新存档：开局那只蛋 reviewed 为 false，appliedDeliveries 为空', () => {
    const save = newSave(NOW, rng());
    expect(save.collection[0].reviewed).toBe(false);
    expect(save.appliedDeliveries).toEqual([]);
  });

  it('parseSave 要求 reviewed 是布尔值，received 可以没有但有的话结构要对', () => {
    const save = newSave(NOW, rng());
    // 开局那只蛋的个体，覆盖个别字段后整份存档再解析
    const withItem = (extra: Record<string, unknown>) => ({
      ...rawOf(save),
      collection: [{ ...save.collection[0], ...extra }],
    });
    expect(parseSave(withItem({ reviewed: true }), NOW)?.collection[0].reviewed).toBe(true);
    expect(parseSave(withItem({ reviewed: 'yes' }), NOW)).toBeNull();
    expect(parseSave(withItem({ reviewed: false }), NOW)).not.toBeNull();
    const received = { from: '甲', at: NOW };
    expect(parseSave(withItem({ reviewed: true, received }), NOW)?.collection[0].received).toEqual(
      received,
    );
    expect(parseSave(withItem({ reviewed: true, received: { from: 1, at: NOW } }), NOW)).toBeNull();
    expect(parseSave(withItem({ reviewed: false }), NOW)?.collection[0].received).toBeUndefined();
  });

  it('parseSave 校验 appliedDeliveries：不是字符串数组是坏档；超过 200 个只留最近的', () => {
    const save = newSave(NOW, rng());
    expect(parseSave({ ...rawOf(save), appliedDeliveries: 'x' }, NOW)).toBeNull();
    expect(parseSave({ ...rawOf(save), appliedDeliveries: [1] }, NOW)).toBeNull();
    const ids = Array.from({ length: 205 }, (_, i) => `d${i}`);
    const parsed = parseSave({ ...rawOf(save), appliedDeliveries: ids }, NOW);
    expect(parsed?.appliedDeliveries).toHaveLength(200);
    expect(parsed?.appliedDeliveries[0]).toBe('d5');
    expect(parsed?.appliedDeliveries.at(-1)).toBe('d204');
  });
});

/** 7 版的存档：没有 gym 字段，版本号 7。 */
function asV7(save: SaveV10): Record<string, unknown> {
  const raw = rawOf(save);
  raw.version = 7;
  delete raw.gym;
  delete raw.gifts;
  return raw;
}

describe('v7 → v8 迁移（G2，10 文档 G23）', () => {
  it('v7 存档升到 v8：道馆记录补成全 0 / null，其他字段不动', () => {
    const base = addCaught(
      newSave(NOW, rng()),
      individual({ uid: 'cccccccccccc', creatureId: '002', level: 22 }),
    );
    const migrated = migrate(asV7(base), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.gym).toEqual(emptyGym());
    expect(migrated.collection).toEqual(base.collection);
    expect(migrated.supplies).toEqual(base.supplies);
  });

  it('v1 一路迁到 v8：道馆记录补全，队伍和收藏照旧', () => {
    const v1 = {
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
      ],
      dex: { seen: ['030'], caught: ['030'] },
      world: createWorld(NOW),
      log: [],
      events: [],
    };
    const save = migrate(v1, NOW, rng());
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.gym).toEqual(emptyGym());
    expect(save.collection).toHaveLength(1);
    expect(save.team).toEqual(['aaaaaaaaaaaa']);
  });

  it('parseSave 校验 gym：每座道馆都要有、等级 0–3 的整数；计数不小于 0；日期是整数或 null', () => {
    const save = newSave(NOW, rng());
    const withGym = (gym: unknown) => ({ ...rawOf(save), gym });
    const good = emptyGym();
    expect(parseSave(withGym(good), NOW)?.gym).toEqual(good);
    expect(parseSave({ ...rawOf(save), gym: undefined }, NOW)).toBeNull();
    const missing = { ...good, cleared: { ...good.cleared } } as {
      cleared: Record<string, number>;
    };
    delete missing.cleared.cto;
    expect(parseSave(withGym(missing), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, cleared: { ...good.cleared, qa: 4 } }), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, cleared: { ...good.cleared, ops: 1.5 } }), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, dayCount: -1 }), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, weekCount: '3' }), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, dayKey: 'today' }), NOW)).toBeNull();
    expect(parseSave(withGym({ ...good, weekKey: 20_000.5 }), NOW)).toBeNull();
    const used = {
      cleared: { ...good.cleared, qa: 3 },
      dayKey: 20_000,
      dayCount: 2,
      weekKey: 2_857,
      weekCount: 9,
    };
    expect(parseSave(withGym(used), NOW)?.gym).toEqual(used);
  });

  it('parseSave 忽略 cleared 里多出来的未知道馆（以后删了道馆，老存档不会整份作废）', () => {
    const save = newSave(NOW, rng());
    const parsed = parseSave(
      withGymOf(save, { ...emptyGym().cleared, retired: 2 } as Record<string, number>),
      NOW,
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.gym.cleared).not.toHaveProperty('retired');
  });
});

function withGymOf(save: SaveV10, cleared: Record<string, number>): Record<string, unknown> {
  const gym = { ...emptyGym(), cleared };
  return { ...rawOf(save), gym };
}

describe('v8 → v9 迁移（礼包）', () => {
  it('v8 存档升到 v9：gifts 补成空，其他字段不动', () => {
    const base = newSave(NOW, rng());
    const raw = rawOf(base);
    raw.version = 8;
    delete raw.gifts;
    const migrated = migrate(raw, NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.gifts).toEqual([]);
    expect(migrated.supplies).toEqual(base.supplies);
    expect(migrated.gym).toEqual(base.gym);
  });

  it('新存档没收过礼包', () => {
    expect(newSave(NOW, rng()).gifts).toEqual([]);
  });

  it('parseSave 校验 gifts：字符串数组，重复的去掉；不是数组判坏档', () => {
    const save = newSave(NOW, rng());
    expect(parseSave({ ...rawOf(save), gifts: ['a', 'a', 'b'] }, NOW)?.gifts).toEqual(['a', 'b']);
    expect(parseSave({ ...rawOf(save), gifts: 'a' }, NOW)).toBeNull();
    expect(parseSave({ ...rawOf(save), gifts: [1] }, NOW)).toBeNull();
  });
});

/** 把 v10 存档还原成 v9 的样子：没有 dispatch，版本号是 9。 */
function asV9(save: SaveV10): Record<string, unknown> {
  const raw = rawOf(save);
  raw.version = 9;
  delete raw.dispatch;
  return raw;
}

/** 一张合法的工单和一个合法的进行中工单（只用来测结构检查）。 */
const TICKET = {
  id: 'cccccccccccc',
  templateId: 'hotfix',
  difficulty: 'easy',
  slots: 1,
  level: 5,
  reqs: [
    { kind: 'family', family: 'bug', count: 1 },
    { kind: 'level', level: 5 },
  ],
};
const JOB = {
  ticket: TICKET,
  uids: ['aaaaaaaaaaaa'],
  startedAt: NOW,
  endsAt: NOW + 2 * 3_600_000,
  chance: 0.95,
};

describe('v9 → v10 迁移（派遣，11 文档 W40–W42）', () => {
  it('v9 存档升到 v10：dispatch 补成全空，其他字段不动', () => {
    const base = newSave(NOW, rng());
    const migrated = migrate(asV9(base), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.dispatch).toEqual({ dayKey: null, board: [], jobs: [], found: [] });
    expect(migrated.collection).toEqual(base.collection);
    expect(migrated.gym).toEqual(base.gym);
    expect(migrated.gifts).toEqual(base.gifts);
  });

  it('v1 一路迁到 v10：派遣为空，队伍和收藏照旧', () => {
    const base = addCaught(newSave(NOW, rng()), individual());
    const migrated = migrate(asV1(base), NOW, rng());
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.dispatch).toEqual({ dayKey: null, board: [], jobs: [], found: [] });
    expect(migrated.team).toEqual(base.team);
  });

  it('新存档的派遣是全空的', () => {
    expect(newSave(NOW, rng()).dispatch).toEqual({ dayKey: null, board: [], jobs: [], found: [] });
  });

  it('parseSave 校验 dispatch：结构不对都是坏档', () => {
    const save = newSave(NOW, rng());
    const withDispatch = (dispatch: unknown) => parseSave({ ...rawOf(save), dispatch }, NOW);
    const ok = { dayKey: 1, board: [TICKET], jobs: [JOB], found: ['friday-legacy'] };
    expect(withDispatch(ok)).not.toBeNull();
    expect(withDispatch(undefined)).toBeNull();
    expect(withDispatch({ ...ok, dayKey: 1.5 })).toBeNull();
    expect(withDispatch({ ...ok, board: {} })).toBeNull();
    expect(withDispatch({ ...ok, found: [1] })).toBeNull();
    expect(withDispatch({ ...ok, board: [{ ...TICKET, difficulty: 'impossible' }] })).toBeNull();
    expect(withDispatch({ ...ok, board: [{ ...TICKET, slots: 4 }] })).toBeNull();
    expect(withDispatch({ ...ok, jobs: [JOB, JOB, JOB] })).toBeNull();
    expect(withDispatch({ ...ok, jobs: [{ ...JOB, chance: 1.5 }] })).toBeNull();
    expect(withDispatch({ ...ok, jobs: [{ ...JOB, endsAt: Number.NaN }] })).toBeNull();
    expect(withDispatch({ ...ok, jobs: [{ ...JOB, uids: [1] }] })).toBeNull();
  });

  it('parseSave 对 found 去重', () => {
    const save = newSave(NOW, rng());
    const parsed = parseSave(
      { ...rawOf(save), dispatch: { dayKey: null, board: [], jobs: [], found: ['a', 'a', 'b'] } },
      NOW,
    );
    expect(parsed?.dispatch.found).toEqual(['a', 'b']);
  });

  it('个体的 work 五个计数都是不小于 0 的整数，否则是坏档；没有 work 也行', () => {
    const rawWith = (work: unknown) => {
      const raw = rawOf(addToCollection(newSave(NOW, rng()), individual({ uid: 'bbbbbbbbbbbb' })));
      const items = raw.collection as Record<string, unknown>[];
      items[items.length - 1].work = work;
      return raw;
    };
    const full = { shifts: 1, overnight: 0, incidents: 0, failed: 0, combos: 0 };
    expect(parseSave(rawWith(full), NOW)).not.toBeNull();
    expect(parseSave(rawWith({ ...full, shifts: -1 }), NOW)).toBeNull();
    expect(parseSave(rawWith({ ...full, failed: 0.5 }), NOW)).toBeNull();
    expect(parseSave(rawWith({ shifts: 1 }), NOW)).toBeNull();
    expect(parseSave(rawWith(null), NOW)).toBeNull();
  });

  it('派遣带回来的个体（location 为 dispatch）能通过校验', () => {
    const save = addToCollection(
      newSave(NOW, rng()),
      individual({ uid: 'bbbbbbbbbbbb', location: 'dispatch' }),
    );
    const parsed = parseSave(rawOf(save), NOW);
    expect(parsed?.collection.find((item) => item.uid === 'bbbbbbbbbbbb')?.location).toBe(
      'dispatch',
    );
  });

  it('地点 dispatch 只能出现在进化事件里（同 starter）；捕获事件写 dispatch 是坏档', () => {
    const withEvent = (event: SaveEvent) =>
      parseSave(rawOf(appendEvent(newSave(NOW, rng()), event)), NOW);
    expect(
      withEvent({ at: NOW, type: 'evolved', creatureId: STARTER_ID, location: 'dispatch' }),
    ).not.toBeNull();
    expect(
      withEvent({ at: NOW, type: 'caught', creatureId: STARTER_ID, location: 'dispatch' }),
    ).toBeNull();
  });
});
