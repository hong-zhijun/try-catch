import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameClock, createManualClock } from '../core/clock';
import { createRng } from '../core/rng';
import { LOCATION_IDS } from '../core/world';
import { COLLECTION_KEY } from './collection';
import { createGameStore, SAVE_KEY } from './game-store';
import type { KeyValueStorage } from './storage';

function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const MIN = 60_000;
const WED_0930 = at(11, 25, 9, 30);

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
    },
    remove: (key) => {
      data.delete(key);
    },
  };
}

/** 用手动时钟（真实时间）和 1 倍速搭一个游戏状态。 */
function setup(start: number, storage: KeyValueStorage = memoryStorage()) {
  const base = createManualClock(start);
  const clock = createGameClock(base);
  const store = createGameStore({ clock, rng: createRng(12), storage });
  return { base, store, storage };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('游戏状态', () => {
  it('tick 刷出遭遇，并把世界和日志写进存储（带版本号）', () => {
    const { store, storage } = setup(WED_0930);
    store.getState().tick();
    expect(store.getState().world.locations.workspace.encounter).not.toBeNull();

    const saved: unknown = JSON.parse(storage.get(SAVE_KEY) ?? 'null');
    expect(saved).toMatchObject({ version: 1, world: { version: 1 } });
  });

  it('快进 1 小时，未处理的遭遇离开，日志写 left: ??? @工位区，之后倒计时开始', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.advance(60 * MIN);

    const state = store.getState();
    expect(state.log.some((e) => e.text === 'left: ??? @工位区' && e.tone === 'plain')).toBe(true);
    const workspace = state.world.locations.workspace;
    expect(workspace.encounter).toBeNull();
    expect(workspace.nextRefreshAt).toBe(WED_0930 + 60 * MIN + 10 * MIN);
  });

  it('刷新页面（重新创建状态）后，遭遇和倒计时都还在', () => {
    const storage = memoryStorage();
    const first = setup(WED_0930, storage);
    first.store.getState().tick();
    const before = first.store.getState().world;

    const reopened = setup(WED_0930 + 5 * MIN, storage);
    expect(reopened.store.getState().world).toEqual(before);
  });

  it('存档损坏时从新世界开始，不报错', () => {
    const storage = memoryStorage();
    storage.set(SAVE_KEY, '{不是 JSON');
    const { store } = setup(WED_0930, storage);
    const workspace = store.getState().world.locations.workspace;
    expect(workspace).toEqual({ encounter: null, nextRefreshAt: WED_0930, empty: false });
    expect(store.getState().log).toEqual([]);
  });

  it('存档写失败时游戏照常运行，只打印警告', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing: KeyValueStorage = {
      get: () => null,
      set: () => {
        throw new Error('quota exceeded');
      },
      remove: () => undefined,
    };
    const { store } = setup(WED_0930, failing);
    expect(() => store.getState().tick()).not.toThrow();
    expect(store.getState().world.locations.workspace.encounter).not.toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('清空遭遇：所有地点的遭遇结束，清空不写日志', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    const logBefore = store.getState().log.length;
    store.getState().debug.clearEncounters();
    for (const loc of LOCATION_IDS) {
      expect(store.getState().world.locations[loc].encounter).toBeNull();
    }
    expect(store.getState().log).toHaveLength(logBefore);
  });

  it('强制刷出：指定地点换成指定精灵，不检查时段', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.forceSpawn('pantry', '033');
    expect(store.getState().world.locations.pantry.encounter?.creatureId).toBe('033');
  });

  it('日志最多 20 条', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    for (let i = 0; i < 12; i++) {
      store.getState().debug.advance(60 * MIN);
    }
    expect(store.getState().log.length).toBe(20);
  });
});

describe('捕捉与收集', () => {
  /** 刷出工位区的一只警告虫，返回状态。 */
  function withEncounter(start = WED_0930, storage?: KeyValueStorage) {
    const context = setup(start, storage);
    context.store.getState().tick();
    context.store.getState().debug.forceSpawn('workspace', '001');
    return context;
  }

  it('抓到：生成个体、写入 tc.collection.v1、日志 caught、遭遇结束', () => {
    const { store, storage } = withEncounter();
    const before = store.getState().world.locations.workspace.encounter;
    expect(before).not.toBeNull();

    expect(store.getState().attempt('workspace', true)).toBe('caught');

    const state = store.getState();
    expect(state.collection).toHaveLength(1);
    expect(state.collection[0]).toMatchObject({
      creatureId: '001',
      level: before?.level,
      shiny: before?.shiny,
      traits: before?.traits,
      caughtAt: WED_0930,
      location: 'workspace',
    });
    expect(state.log[0]).toMatchObject({ text: 'caught: 警告虫 @工位区', tone: 'ok' });
    expect(state.world.locations.workspace.encounter).toBeNull();
    expect(state.world.locations.workspace.nextRefreshAt).toBe(WED_0930 + 10 * MIN);

    const saved: unknown = JSON.parse(storage.get(COLLECTION_KEY) ?? 'null');
    expect(saved).toMatchObject({ version: 1, items: [{ creatureId: '001' }] });
  });

  it('没中：只减剩余次数，遭遇还在，不写日志', () => {
    const { store } = withEncounter();
    const logBefore = store.getState().log.length;

    expect(store.getState().attempt('workspace', false)).toBe('miss');

    const state = store.getState();
    expect(state.world.locations.workspace.encounter?.attemptsLeft).toBe(2);
    expect(state.collection).toHaveLength(0);
    expect(state.log).toHaveLength(logBefore);
  });

  it('三次没中：精灵逃跑，日志 escaped，遭遇结束', () => {
    const { store } = withEncounter();
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('escaped');

    const state = store.getState();
    expect(state.log[0]).toMatchObject({ text: 'escaped: 警告虫 @工位区', tone: 'bad' });
    expect(state.world.locations.workspace.encounter).toBeNull();
    expect(state.collection).toHaveLength(0);
  });

  it('放走：日志 released，遭遇结束', () => {
    const { store } = withEncounter();
    store.getState().release('workspace');

    const state = store.getState();
    expect(state.log[0]).toMatchObject({ text: 'released: 警告虫 @工位区', tone: 'bad' });
    expect(state.world.locations.workspace.encounter).toBeNull();
    expect(state.world.locations.workspace.nextRefreshAt).toBe(WED_0930 + 10 * MIN);
  });

  it('没有遭遇时尝试和放走都不改变状态', () => {
    const { store } = setup(WED_0930);
    const before = store.getState();
    expect(before.attempt('pantry', true)).toBe('miss');
    before.release('pantry');
    expect(store.getState().world).toBe(before.world);
    expect(store.getState().collection).toHaveLength(0);
  });

  it('收集列表刷新页面后还在', () => {
    const storage = memoryStorage();
    const first = withEncounter(WED_0930, storage);
    first.store.getState().attempt('workspace', true);
    const uid = first.store.getState().collection[0].uid;

    const reopened = setup(WED_0930 + 1 * MIN, storage);
    expect(reopened.store.getState().collection).toHaveLength(1);
    expect(reopened.store.getState().collection[0].uid).toBe(uid);
  });

  it('收集列表存档损坏时按空列表处理', () => {
    const storage = memoryStorage();
    storage.set(COLLECTION_KEY, '{不是 JSON');
    const { store } = setup(WED_0930, storage);
    expect(store.getState().collection).toEqual([]);
  });
});
