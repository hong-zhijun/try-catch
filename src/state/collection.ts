import type { Traits } from '../core/individual';
import { isRecord } from '../core/world';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';
import type { KeyValueStorage } from './storage';

/** 一只抓到的个体。M3 会把这里并进统一存档。 */
export interface CaughtIndividual {
  uid: string;
  creatureId: string;
  level: number;
  traits: Traits;
  shiny: boolean;
  caughtAt: number;
  location: LocationId;
}

/** 收集列表的存档键，带版本号。 */
export const COLLECTION_KEY = 'tc.collection.v1';

/** 读收集列表。没有存档或解析失败都按空列表处理。 */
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

/** 写收集列表。写失败只打印警告，游戏照常运行。 */
export function saveCollection(storage: KeyValueStorage, items: CaughtIndividual[]): void {
  try {
    storage.set(COLLECTION_KEY, JSON.stringify({ version: 1, items }));
  } catch (error) {
    console.warn('收集列表写入失败', error);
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
