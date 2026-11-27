import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyAttempt, type AttemptOutcome } from '../core/capture';
import { createGameClock, createSystemClock, type GameClock } from '../core/clock';
import { makeId } from '../core/individual';
import { createRng, type Rng } from '../core/rng';
import {
  addCaught,
  appendEvent,
  LOG_LIMIT,
  markSeen as markSeenInSave,
  newSave,
  type Individual,
  type LogEntry,
  type SaveEvent,
  type SaveV1,
} from '../core/save';
import { displayInfo, onPageHidden, onPageVisible } from '../core/specials';
import { findCreature } from '../core/spawn';
import {
  LOCATION_IDS,
  endEncounter as endInWorld,
  forceSpawn as spawnInWorld,
  replaceEncounter,
  tick as tickWorld,
  type Encounter,
  type EndReason,
  type WorldEvent,
} from '../core/world';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';
import { loadSave, writeSave } from './save-storage';
import { notifySaveError } from './save-error';
import { localStorageAdapter, type KeyValueStorage } from './storage';
import { encounterIds } from './unseen';

/** 同一条存档错误在这个间隔内只提示一次。 */
const SAVE_ERROR_THROTTLE_MS = 10_000;

/** 页面切回前台时现身的遭遇，界面用它弹 Toast。 */
export interface RevealInfo {
  location: LocationId;
  creatureId: string;
}

export interface GameState {
  /** 游戏时间，每次 tick 更新。 */
  now: number;
  /** 统一存档：世界、日志、收集、图鉴、事件流水都在这里。 */
  save: SaveV1;
  /** 调试用：下一次生成的遭遇为闪光，用掉后自动关闭。 */
  nextShiny: boolean;
  /** 已经看过的遭遇编号。只存在内存里，不写进存档。 */
  viewedEncounterIds: string[];
  /** 用游戏时钟取当前时间，推进世界，写日志，存档。 */
  tick(): void;
  /** 页面前后台切换：让海森堡虫累计后台时长，返回本次现身的遭遇。 */
  pageVisibility(visible: boolean): RevealInfo[];
  endEncounter(location: LocationId, reason: EndReason): void;
  /** 一次捕捉尝试：更新遭遇；抓到则加入存档。返回本次结果。 */
  attempt(location: LocationId, hit: boolean): AttemptOutcome;
  /** 放走这只精灵，结束遭遇。 */
  release(location: LocationId): void;
  /** 记录图鉴的「遇到」。已经记过时什么也不做。 */
  markSeen(creatureId: string): void;
  /** 把当前所有遭遇记为已看（楼层页可见时调用），没有变化时不更新状态。 */
  markEncountersViewed(): void;
  debug: {
    setTime(ms: number): void;
    advance(ms: number): void;
    setSpeed(speed: number): void;
    resetClock(): void;
    forceSpawn(location: LocationId, creatureId: string): void;
    clearEncounters(): void;
    setNextShiny(on: boolean): void;
    resetSave(): void;
  };
}

export interface GameStoreDeps {
  clock: GameClock;
  rng: Rng;
  storage: KeyValueStorage;
  /** 存档写入失败时的通知，界面用它弹 Toast。 */
  onSaveError?: () => void;
}

/** 创建游戏状态。时钟、随机数、存储都由参数注入，测试里可以换成假的。 */
export function createGameStore(deps: GameStoreDeps): StoreApi<GameState> {
  const { clock, rng, storage, onSaveError } = deps;
  let lastSaveErrorAt: number | null = null;

  const reportSaveError = (at: number): void => {
    if (lastSaveErrorAt !== null && Math.abs(at - lastSaveErrorAt) < SAVE_ERROR_THROTTLE_MS) {
      return;
    }
    lastSaveErrorAt = at;
    onSaveError?.();
  };

  const loaded = loadSave(storage, clock.now(), rng, () => reportSaveError(clock.now()));

  return createStore<GameState>()((set, get) => {
    const persist = (save: SaveV1): void => {
      try {
        writeSave(storage, save);
      } catch (error) {
        console.warn('存档写入失败', error);
        reportSaveError(save.updatedAt);
      }
    };

    /** 用一个新存档替换当前存档，更新 updatedAt 并写入。 */
    const replaceSave = (next: SaveV1, now: number): void => {
      const save = { ...next, updatedAt: now };
      set({ now, save });
      persist(save);
    };

    /** 合并一处改动，日志按「本次新增在前」排列，并写入。 */
    const commit = (
      patch: Partial<Pick<SaveV1, 'world' | 'collection' | 'dex' | 'events'>>,
      now: number,
      extraLog: LogEntry[] = [],
    ): void => {
      const prev = get().save;
      const log = [...extraLog, ...prev.log].slice(0, LOG_LIMIT);
      replaceSave({ ...prev, ...patch, log }, now);
    };

    const runTick = (): void => {
      const now = clock.now();
      const current = get().save;
      const result = tickWorld(current.world, now, rng);
      let world = result.world;
      let nextShiny = get().nextShiny;

      // 「下一只闪光」：本轮自然刷新出的第一只改为闪光，然后自动关闭。
      if (nextShiny) {
        const spawned = result.events.find((event) => event.type === 'spawn');
        const encounter =
          spawned === undefined ? null : world.locations[spawned.location].encounter;
        if (spawned !== undefined && encounter !== null) {
          world = replaceEncounter(world, spawned.location, { ...encounter, shiny: true });
          nextShiny = false;
          set({ nextShiny });
        }
      }

      commit({ world }, now, eventsToLog(result.events));
    };

    return {
      now: clock.now(),
      save: loaded.save,
      nextShiny: false,
      viewedEncounterIds: [],
      tick: runTick,
      pageVisibility(visible) {
        const now = clock.now();
        const save = get().save;
        const current = save.world;
        const locationsNext = { ...current.locations };
        const reveals: RevealInfo[] = [];
        let changed = false;

        for (const location of LOCATION_IDS) {
          const encounter = current.locations[location].encounter;
          if (encounter === null) {
            continue;
          }
          if (visible) {
            const result = onPageVisible(encounter, now);
            if (result.encounter !== encounter) {
              locationsNext[location] = {
                ...current.locations[location],
                encounter: result.encounter,
              };
              changed = true;
            }
            if (result.revealed) {
              reveals.push({ location, creatureId: result.encounter.creatureId });
            }
          } else {
            const hidden = onPageHidden(encounter, now);
            if (hidden !== encounter) {
              locationsNext[location] = { ...current.locations[location], encounter: hidden };
              changed = true;
            }
          }
        }

        if (changed) {
          commit({ world: { ...current, locations: locationsNext } }, now);
        }
        return reveals;
      },
      endEncounter(location, reason) {
        const now = clock.now();
        const result = endInWorld(get().save.world, location, now, reason);
        commit({ world: result.world }, now, eventsToLog(result.events));
      },
      attempt(location, hit) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null) {
          // 页面停留期间遭遇被 tick 收走时，点击已经没有意义，按没中处理，什么也不改。
          return 'miss';
        }
        const result = applyAttempt(encounter, hit);

        if (result.outcome === 'caught') {
          const individual: Individual = {
            uid: makeId(rng),
            creatureId: encounter.creatureId,
            level: encounter.level,
            exp: 0,
            stage: 'alpha',
            traits: encounter.traits,
            shiny: encounter.shiny,
            caughtAt: now,
            location,
          };
          const withCaught = addCaught(save, individual);
          const ended = endInWorld(withCaught.world, location, now, 'caught');
          const event: SaveEvent = {
            at: now,
            type: 'caught',
            creatureId: encounter.creatureId,
            uid: individual.uid,
            shiny: individual.shiny,
            location,
          };
          commit(
            {
              world: ended.world,
              collection: withCaught.collection,
              dex: withCaught.dex,
              events: appendEvent(save, event).events,
            },
            now,
            [outcomeLog('caught', encounter, now, save.dex.caught)],
          );
        } else if (result.outcome === 'escaped') {
          const ended = endInWorld(save.world, location, now, 'escaped');
          const event: SaveEvent = {
            at: now,
            type: 'escaped',
            creatureId: encounter.creatureId,
            location,
          };
          commit({ world: ended.world, events: appendEvent(save, event).events }, now, [
            outcomeLog('escaped', encounter, now, save.dex.caught),
          ]);
        } else {
          // 失败一次：只更新剩余次数，遭遇留在原地。
          commit({ world: replaceEncounter(save.world, location, result.encounter) }, now);
        }
        return result.outcome;
      },
      release(location) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null) {
          return;
        }
        const ended = endInWorld(save.world, location, now, 'released');
        const event: SaveEvent = {
          at: now,
          type: 'released',
          creatureId: encounter.creatureId,
          location,
        };
        commit({ world: ended.world, events: appendEvent(save, event).events }, now, [
          outcomeLog('released', encounter, now, save.dex.caught),
        ]);
      },
      markSeen(creatureId) {
        const save = get().save;
        const next = markSeenInSave(save, creatureId);
        if (next === save) {
          return;
        }
        commit({ dex: next.dex }, clock.now());
      },
      markEncountersViewed() {
        const ids = encounterIds(get().save.world);
        const viewed = get().viewedEncounterIds;
        if (viewed.length === ids.length && ids.every((id, index) => viewed[index] === id)) {
          return;
        }
        set({ viewedEncounterIds: ids });
      },
      debug: {
        setTime(ms) {
          clock.setTime(ms);
          runTick();
        },
        advance(ms) {
          clock.advance(ms);
          runTick();
        },
        setSpeed(speed) {
          clock.setSpeed(speed);
          runTick();
        },
        resetClock() {
          clock.reset();
          runTick();
        },
        forceSpawn(location, creatureId) {
          const now = clock.now();
          const shiny = get().nextShiny;
          const result = spawnInWorld(
            get().save.world,
            location,
            creatureId,
            now,
            rng,
            shiny ? { shiny: true } : undefined,
          );
          if (shiny) {
            set({ nextShiny: false });
          }
          commit({ world: result.world }, now);
        },
        clearEncounters() {
          const now = clock.now();
          let world = get().save.world;
          for (const location of LOCATION_IDS) {
            world = endInWorld(world, location, now, 'cleared').world;
          }
          commit({ world }, now);
        },
        setNextShiny(on) {
          set({ nextShiny: on });
        },
        resetSave() {
          const now = clock.now();
          set({ nextShiny: false, viewedEncounterIds: [] });
          replaceSave(newSave(now, rng), now);
        },
      },
    };
  });
}

/** 模块级的游戏时钟和随机数，后续里程碑直接导入使用。 */
export const gameClock = createGameClock(createSystemClock());
export const rng = createRng();

export const gameStore = createGameStore({
  clock: gameClock,
  rng,
  storage: localStorageAdapter,
  onSaveError: notifySaveError,
});

/** 界面里取游戏状态的 hook，selector 与 zustand 相同。 */
export function useGame<T>(selector: (state: GameState) => T): T {
  return useStore(gameStore, selector);
}

function eventsToLog(events: WorldEvent[]): LogEntry[] {
  return events.flatMap(describeEvent).sort((a, b) => b.at - a.at);
}

/**
 * 把一次尝试的结局写成日志。名称走 displayInfo：
 * 空指针抓到之前这里写 null，图鉴里已经有它之后写真实名称。
 * TODO(规则待定): 隐身中的海森堡虫被放走时，日志是否也要隐瞒名称？M4 只规定了遭遇页，
 * 这里沿用原有行为写真实名称。
 */
function outcomeLog(
  type: 'caught' | 'escaped' | 'released',
  encounter: Encounter,
  at: number,
  caughtIds: readonly string[],
): LogEntry {
  const place = locations[encounter.location].name;
  return {
    at,
    text: `${type}: ${displayInfo(encounter, caughtIds).name} @${place}`,
    tone: type === 'caught' ? 'ok' : 'bad',
  };
}

/** 事件 → 日志文案。刷出和空位不写日志；这三类结局由 attempt / release 写。 */
function describeEvent(event: WorldEvent): LogEntry[] {
  const place = locations[event.location].name;
  switch (event.type) {
    case 'left':
      return [{ at: event.at, text: `left: ??? @${place}`, tone: 'plain' }];
    case 'spawn':
    case 'empty':
      return [];
    case 'caught':
    case 'escaped':
    case 'released':
      return [];
    case 'overflow': {
      const from =
        event.fromCreatureId === undefined ? '???' : findCreature(event.fromCreatureId).name;
      const to = event.creatureId === undefined ? '???' : findCreature(event.creatureId).name;
      return [{ at: event.at, text: `overflow: ${from} → ${to} @${place}`, tone: 'bad' }];
    }
    case 'cleared':
      // TODO(规则待定): 文档没写调试面板「清空遭遇」要不要写日志，这里先不写。
      return [];
  }
}
