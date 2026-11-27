import { describe, expect, it, vi } from 'vitest';
import { creatures } from '../data/creatures';
import { createRng } from './rng';
import {
  addCaught,
  appendEvent,
  MAX_EVENTS,
  migrate,
  markSeen,
  newSave,
  type Individual,
  type SaveEvent,
  type SaveV1,
} from './save';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const STARTER = creatures.find((c) => c.special === 'starter');

function rng() {
  return createRng(7);
}

function individual(overrides: Partial<Individual> = {}): Individual {
  return {
    uid: 'aaaaaaaaaaaa',
    creatureId: '001',
    level: 3,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    ...overrides,
  };
}

describe('newSave', () => {
  it('创建 v1 空存档，并送一只 Lv.5 的开局精灵', () => {
    const save = newSave(NOW, rng());

    expect(save.version).toBe(1);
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
  it('v1 存档原样升级，并保留收集、图鉴和世界', () => {
    const first = addCaught(newSave(NOW, rng()), individual());
    const cloned: unknown = JSON.parse(JSON.stringify(first));

    const again = migrate(cloned, NOW + 60_000, rng());
    expect(again.playerId).toBe(first.playerId);
    expect(again.collection).toEqual(first.collection);
    expect(again.dex).toEqual(first.dex);
    expect(again.world).toEqual(first.world);
    expect(again.createdAt).toBe(first.createdAt);
  });

  it('null、非对象、缺字段、结构不对都返回新存档', () => {
    const fresh = newSave(NOW, rng());
    for (const raw of [null, 'x', 42, [], {}, { version: 1 }, { version: 1, world: {} }]) {
      const save = migrate(raw, NOW, rng());
      expect(save.collection).toEqual(fresh.collection);
      expect(save.playerId).not.toBe(undefined);
      expect(save.version).toBe(1);
    }
  });

  it('比当前版本新的存档按新存档处理', () => {
    const save = migrate({ version: 99 }, NOW, rng());
    expect(save.version).toBe(1);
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
    const raw: { version: number; world: unknown } = JSON.parse(JSON.stringify(first));
    raw.world = { version: 1, locations: {} };
    const save = migrate(raw, NOW, rng());
    expect(save.collection).toHaveLength(1);
    expect(save.collection[0].location).toBe('starter');
  });

  it('存档里的未知精灵编号会让整份存档作废', () => {
    const first = newSave(NOW, rng());
    const raw = JSON.parse(JSON.stringify(first)) as SaveV1;
    raw.dex.seen.push('999');
    const save = migrate(raw, NOW, rng());
    expect(save.dex.seen).toEqual([STARTER?.id]);
  });
});

function event(at: number): SaveEvent {
  return { at, type: 'released', creatureId: '001', location: 'workspace' };
}
