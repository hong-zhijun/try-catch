import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyAttempt, type AttemptOutcome } from '../core/capture';
import { createGameClock, createSystemClock, type GameClock } from '../core/clock';
import { makeId } from '../core/individual';
import { createRng, type Rng } from '../core/rng';
import { displayInfo } from '../core/specials';
import {
  LOCATION_IDS,
  createWorld,
  endEncounter as endInWorld,
  forceSpawn as spawnInWorld,
  isRecord,
  parseWorld,
  replaceEncounter,
  sanitizeWorld,
  tick as tickWorld,
  type Encounter,
  type EndReason,
  type WorldEvent,
  type WorldState,
} from '../core/world';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';
import { loadCollection, saveCollection, type CaughtIndividual } from './collection';
import { localStorageAdapter, type KeyValueStorage } from './storage';

/** 存档键，带版本号。 */
export const SAVE_KEY = 'tc.world.v1';
const LOG_LIMIT = 20;

export interface LogEntry {
  at: number;
  text: string;
  tone: 'ok' | 'bad' | 'plain';
}

export interface GameState {
  /** 游戏时间，每次 tick 更新。 */
  now: number;
  world: WorldState;
  /** 抓到的个体，按抓到的时间先后排列。 */
  collection: CaughtIndividual[];
  /** 最多 20 条，最新在前。 */
  log: LogEntry[];
  /** 用游戏时钟取当前时间，推进世界，写日志，存档。 */
  tick(): void;
  endEncounter(location: LocationId, reason: EndReason): void;
  /** 一次捕捉尝试：更新遭遇；抓到则加入收集列表。返回本次结果。 */
  attempt(location: LocationId, hit: boolean): AttemptOutcome;
  /** 放走这只精灵，结束遭遇。 */
  release(location: LocationId): void;
  debug: {
    setTime(ms: number): void;
    advance(ms: number): void;
    setSpeed(speed: number): void;
    resetClock(): void;
    forceSpawn(location: LocationId, creatureId: string): void;
    clearEncounters(): void;
  };
}

export interface GameStoreDeps {
  clock: GameClock;
  rng: Rng;
  storage: KeyValueStorage;
}

/** 创建游戏状态。时钟、随机数、存储都由参数注入，测试里可以换成假的。 */
export function createGameStore(deps: GameStoreDeps): StoreApi<GameState> {
  const { clock, rng, storage } = deps;
  const saved = loadSave(storage, clock.now());
  const savedCollection = loadCollection(storage);

  return createStore<GameState>()((set, get) => {
    const commit = (
      world: WorldState,
      events: WorldEvent[],
      now: number,
      extraLog: LogEntry[] = [],
    ): void => {
      const log = [...extraLog, ...eventsToLog(events), ...get().log].slice(0, LOG_LIMIT);
      set({ now, world, log });
      writeSave(storage, world, log);
    };

    const runTick = (): void => {
      const now = clock.now();
      const result = tickWorld(get().world, now, rng);
      commit(result.world, result.events, now);
    };

    return {
      now: clock.now(),
      world: saved.world,
      collection: savedCollection,
      log: saved.log,
      tick: runTick,
      endEncounter(location, reason) {
        const now = clock.now();
        const result = endInWorld(get().world, location, now, reason);
        commit(result.world, result.events, now);
      },
      attempt(location, hit) {
        const now = clock.now();
        const encounter = get().world.locations[location].encounter;
        if (encounter === null) {
          // 页面停留期间遭遇被 tick 收走时，点击已经没有意义，按没中处理，什么也不改。
          return 'miss';
        }
        const result = applyAttempt(encounter, hit);

        if (result.outcome === 'caught') {
          const individual: CaughtIndividual = {
            uid: makeId(rng),
            creatureId: encounter.creatureId,
            level: encounter.level,
            traits: encounter.traits,
            shiny: encounter.shiny,
            caughtAt: now,
            location,
          };
          const collection = [...get().collection, individual];
          set({ collection });
          saveCollection(storage, collection);
          const ended = endInWorld(get().world, location, now, 'caught');
          commit(ended.world, ended.events, now, [outcomeLog('caught', encounter, now)]);
        } else if (result.outcome === 'escaped') {
          const ended = endInWorld(get().world, location, now, 'escaped');
          commit(ended.world, ended.events, now, [outcomeLog('escaped', encounter, now)]);
        } else {
          // 失败一次：只更新剩余次数，遭遇留在原地。
          commit(replaceEncounter(get().world, location, result.encounter), [], now);
        }
        return result.outcome;
      },
      release(location) {
        const now = clock.now();
        const encounter = get().world.locations[location].encounter;
        if (encounter === null) {
          return;
        }
        const ended = endInWorld(get().world, location, now, 'released');
        commit(ended.world, ended.events, now, [outcomeLog('released', encounter, now)]);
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
          const result = spawnInWorld(get().world, location, creatureId, now, rng);
          commit(result.world, result.events, now);
        },
        clearEncounters() {
          const now = clock.now();
          let world = get().world;
          const events: WorldEvent[] = [];
          for (const location of LOCATION_IDS) {
            const result = endInWorld(world, location, now, 'cleared');
            world = result.world;
            events.push(...result.events);
          }
          commit(world, events, now);
        },
      },
    };
  });
}

/** 模块级的游戏时钟和随机数，后续里程碑直接导入使用。 */
export const gameClock = createGameClock(createSystemClock());
export const rng = createRng();

export const gameStore = createGameStore({ clock: gameClock, rng, storage: localStorageAdapter });

/** 界面里取游戏状态的 hook，selector 与 zustand 相同。 */
export function useGame<T>(selector: (state: GameState) => T): T {
  return useStore(gameStore, selector);
}

function eventsToLog(events: WorldEvent[]): LogEntry[] {
  return events.flatMap(describeEvent).sort((a, b) => b.at - a.at);
}

/** 把一次尝试的结局写成日志。名称走 displayInfo，M4 隐藏名称时这里会跟着变。 */
function outcomeLog(type: 'caught' | 'escaped' | 'released', encounter: Encounter, at: number): LogEntry {
  const place = locations[encounter.location].name;
  return {
    at,
    text: `${type}: ${displayInfo(encounter).name} @${place}`,
    tone: type === 'caught' ? 'ok' : 'bad',
  };
}

/** 事件 → 日志文案。刷出和空位不写日志；left 不暴露精灵名字。 */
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
      // 这三类由 attempt / release 通过 displayInfo 写日志（见 outcomeLog），这里不重复写。
      return [];
    case 'cleared':
      // TODO(规则待定): 文档没写调试面板「清空遭遇」要不要写日志，这里先不写。
      return [];
  }
}

/** 启动时读存档。读不到或解析失败，就从新世界开始。 */
function loadSave(storage: KeyValueStorage, now: number): { world: WorldState; log: LogEntry[] } {
  const fresh = { world: createWorld(now), log: [] };
  const raw = storage.get(SAVE_KEY);
  if (raw === null) {
    return fresh;
  }
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.version !== 1) {
      return fresh;
    }
    const world = parseWorld(data.world);
    if (world === null) {
      return fresh;
    }
    return { world: sanitizeWorld(world, now), log: parseLog(data.log) };
  } catch {
    return fresh;
  }
}

function parseLog(value: unknown): LogEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isLogEntry).slice(0, LOG_LIMIT);
}

function isLogEntry(value: unknown): value is LogEntry {
  return (
    isRecord(value) &&
    typeof value.at === 'number' &&
    typeof value.text === 'string' &&
    (value.tone === 'ok' || value.tone === 'bad' || value.tone === 'plain')
  );
}

/** 写存档。写失败只打印警告，游戏照常运行（M3 再接 Toast）。 */
function writeSave(storage: KeyValueStorage, world: WorldState, log: LogEntry[]): void {
  try {
    storage.set(SAVE_KEY, JSON.stringify({ version: 1, world, log }));
  } catch (error) {
    console.warn('存档写入失败', error);
  }
}
