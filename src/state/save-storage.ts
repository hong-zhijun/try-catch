import { migrate, newSave, LOG_LIMIT, type Individual, type LogEntry, type SaveV1 } from '../core/save';
import type { Rng } from '../core/rng';
import { isRecord, parseWorld, sanitizeWorld, type WorldState } from '../core/world';
import { creatures } from '../data/creatures';
import { loadCollection } from './collection';
import type { KeyValueStorage } from './storage';

/** 统一存档的存储键。 */
export const SAVE_KEY = 'tc.save';

/** M1 的临时世界存档键，M3 启动时并进 tc.save 后删除。 */
export const LEGACY_WORLD_KEY = 'tc.world.v1';

/** M2 的临时收集列表键，M3 启动时并进 tc.save 后删除。 */
export const LEGACY_COLLECTION_KEY = 'tc.collection.v1';

export interface LoadedSave {
  save: SaveV1;
  /** 本次启动做了旧键迁移。 */
  migratedLegacy: boolean;
}

/**
 * 启动时读存档：
 * 1. 有 tc.save：解析并按版本迁移，损坏就从新存档开始；
 * 2. 没有 tc.save 但有 M1/M2 的旧键：以新存档为底并进旧世界、日志、收集，写入 tc.save 后删掉旧键；
 * 3. 都没有：新存档（等第一次 tick 再写入）。
 */
export function loadSave(
  storage: KeyValueStorage,
  now: number,
  rng: Rng,
  onError?: () => void,
): LoadedSave {
  const raw = storage.get(SAVE_KEY);
  if (raw !== null) {
    try {
      return { save: migrate(JSON.parse(raw), now, rng), migratedLegacy: false };
    } catch {
      return { save: newSave(now, rng), migratedLegacy: false };
    }
  }

  const hasLegacyWorld = storage.get(LEGACY_WORLD_KEY) !== null;
  const hasLegacyCollection = storage.get(LEGACY_COLLECTION_KEY) !== null;
  if (!hasLegacyWorld && !hasLegacyCollection) {
    return { save: newSave(now, rng), migratedLegacy: false };
  }

  const save = migrateLegacy(storage, now, rng);
  try {
    writeSave(storage, save);
  } catch (error) {
    console.warn('旧存档迁移写入失败', error);
    onError?.();
    // 写入失败时不删旧键，下次启动还能再迁一次。
    return { save, migratedLegacy: true };
  }

  try {
    storage.remove(LEGACY_WORLD_KEY);
    storage.remove(LEGACY_COLLECTION_KEY);
  } catch (error) {
    console.warn('旧存档键删除失败', error);
    onError?.();
  }
  return { save, migratedLegacy: true };
}

/** 写统一存档。写失败抛出，由调用方提示。 */
export function writeSave(storage: KeyValueStorage, save: SaveV1): void {
  storage.set(SAVE_KEY, JSON.stringify(save));
}

/** 以新存档为底，把 M1 的世界、日志和 M2 的收集并进来。 */
function migrateLegacy(storage: KeyValueStorage, now: number, rng: Rng): SaveV1 {
  const fresh = newSave(now, rng);
  let world: WorldState = fresh.world;
  let log: LogEntry[] = [];

  const rawWorld = storage.get(LEGACY_WORLD_KEY);
  if (rawWorld !== null) {
    try {
      const data: unknown = JSON.parse(rawWorld);
      if (isRecord(data) && data.version === 1) {
        const parsed = parseWorld(data.world);
        if (parsed !== null) {
          world = sanitizeWorld(parsed, now);
        }
        log = parseLegacyLog(data.log);
      }
    } catch {
      // 旧世界坏了就只迁收集，不阻塞启动。
    }
  }

  let save: SaveV1 = { ...fresh, world, log };
  for (const item of loadCollection(storage)) {
    // 旧数据里可能留着已经删掉的精灵编号；跳过，免得写出一份读不回来的存档。
    if (!creatures.some((creature) => creature.id === item.creatureId)) {
      continue;
    }
    const individual: Individual = {
      uid: item.uid,
      creatureId: item.creatureId,
      level: item.level,
      exp: 0,
      stage: 'alpha',
      traits: item.traits,
      shiny: item.shiny,
      caughtAt: item.caughtAt,
      location: item.location,
    };
    save = {
      ...save,
      collection: [...save.collection, individual],
      dex: {
        seen: save.dex.seen.includes(individual.creatureId)
          ? save.dex.seen
          : [...save.dex.seen, individual.creatureId].sort(),
        caught: save.dex.caught.includes(individual.creatureId)
          ? save.dex.caught
          : [...save.dex.caught, individual.creatureId].sort(),
      },
    };
  }

  return save;
}

/** M1 旧存档里的日志，结构不对的条目丢掉。 */
function parseLegacyLog(value: unknown): LogEntry[] {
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
