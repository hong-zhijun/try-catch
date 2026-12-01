import { describe, expect, it } from 'vitest';
import { createGameClock, createManualClock } from '../core/clock';
import { createRng } from '../core/rng';
import { LOCATION_IDS, type Encounter, type WorldState } from '../core/world';
import { spawnConfig } from '../data/spawn-config';
import { createGameStore, type GameState } from './game-store';
import { SAVE_KEY } from './save-storage';
import type { KeyValueStorage } from './storage';
import { countUnseenEncounters } from './unseen';

const WED_0930 = new Date(2026, 10, 25, 9, 30).getTime();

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

function setup(storage: KeyValueStorage = memoryStorage()) {
  const base = createManualClock(WED_0930);
  const store = createGameStore({
    clock: createGameClock(base),
    rng: createRng(12),
    storage,
  });
  return { store, storage };
}

/** 当前世界里的遭遇。 */
function encounters(world: WorldState): Encounter[] {
  return LOCATION_IDS.map((location) => world.locations[location].encounter).filter(
    (encounter): encounter is Encounter => encounter !== null,
  );
}

function unseen(state: GameState): number {
  return countUnseenEncounters(state.save.world, state.viewedEncounterIds);
}

describe('未看遭遇计数', () => {
  it('刷新出的新遭遇算未看，markEncountersViewed 之后清零', () => {
    const { store } = setup();
    store.getState().tick();

    const current = encounters(store.getState().save.world);
    expect(current.length).toBeGreaterThan(0);
    expect(unseen(store.getState())).toBe(current.length);

    store.getState().markEncountersViewed();
    expect(store.getState().viewedEncounterIds).toEqual(current.map((e) => e.id));
    expect(unseen(store.getState())).toBe(0);
  });

  it('已看之后又刷出的遭遇重新计数，旧编号不影响新遭遇', () => {
    const { store } = setup();
    store.getState().tick();
    store.getState().markEncountersViewed();
    const viewedIds = [...store.getState().viewedEncounterIds];

    // 旧遭遇到期离开，快进到最长刷新间隔之后，同一轮 tick 里刷新出新的
    store.getState().debug.advance(
      spawnConfig.encounterLifetimeMs + spawnConfig.refreshIntervalMs.max,
    );

    const current = encounters(store.getState().save.world);
    expect(current.length).toBeGreaterThan(0);
    expect(current.some((encounter) => viewedIds.includes(encounter.id))).toBe(false);
    expect(unseen(store.getState())).toBe(current.length);
  });

  it('遭遇结束后不再计数（即使没有标记为已看）', () => {
    const { store } = setup();
    store.getState().tick();
    expect(unseen(store.getState())).toBeGreaterThan(0);

    store.getState().debug.clearEncounters();
    expect(encounters(store.getState().save.world)).toHaveLength(0);
    expect(unseen(store.getState())).toBe(0);
  });

  it('没有变化时 markEncountersViewed 不改状态', () => {
    const { store } = setup();
    store.getState().tick();
    store.getState().markEncountersViewed();

    const before = store.getState().viewedEncounterIds;
    store.getState().markEncountersViewed();
    expect(store.getState().viewedEncounterIds).toBe(before);
  });

  it('viewedEncounterIds 只存在内存里，不写进存档', () => {
    const { store, storage } = setup();
    store.getState().tick();
    store.getState().markEncountersViewed();
    expect(store.getState().viewedEncounterIds.length).toBeGreaterThan(0);

    const raw = storage.get(SAVE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    expect(parsed).not.toHaveProperty('viewedEncounterIds');
  });
});
