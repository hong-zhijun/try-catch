import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameClock, createManualClock } from '../core/clock';
import { createRng } from '../core/rng';
import { LOCATION_IDS } from '../core/world';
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
