import type { Traits } from '../core/individual';
import { isRecord } from '../core/world';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';
import type { KeyValueStorage } from './storage';

/** M2 的个体结构。M3 起只用于把旧键迁移进统一存档，不再写入。 */
export interface CaughtIndividual {
  uid: string;
  creatureId: string;
  level: number;
  traits: Traits;
  shiny: boolean;
  caughtAt: number;
  location: LocationId;
}

/** M2 收集列表的存档键，带版本号。M3 起只读，用来迁移。 */
export const COLLECTION_KEY = 'tc.collection.v1';

/** 读 M2 收集列表。没有存档或解析失败都按空列表处理。 */
export function loadCollection(storage: KeyValueStorage): CaughtIndividual[] {
  const raw = storage.get(COLLECTION_KEY);
  if (raw === null) {
    return [];
  }
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data.version !== 1) {
      return [];
    }
    return parseCollection(data.items) ?? [];
  } catch {
    return [];
  }
}

/** 把存档里读出的未知数据还原成收集列表，结构不对返回 null。 */
export function parseCollection(value: unknown): CaughtIndividual[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: CaughtIndividual[] = [];
  for (const item of value) {
    if (!isCaughtIndividual(item)) {
      return null;
    }
    items.push(item);
  }
  return items;
}

function isCaughtIndividual(value: unknown): value is CaughtIndividual {
  if (!isRecord(value) || !isRecord(value.traits)) {
    return false;
  }
  const traits = value.traits;
  return (
    typeof value.uid === 'string' &&
    typeof value.creatureId === 'string' &&
    typeof value.level === 'number' &&
    typeof value.shiny === 'boolean' &&
    typeof value.caughtAt === 'number' &&
    typeof value.location === 'string' &&
    Object.hasOwn(locations, value.location) &&
    typeof traits.indent === 'string' &&
    typeof traits.schedule === 'string' &&
    typeof traits.editor === 'string'
  );
}
