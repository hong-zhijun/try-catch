import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';
import { makeId, rollTraits, type Traits } from './individual';
import type { Rng } from './rng';
import {
  createWorld,
  isRecord,
  parseWorld,
  sanitizeWorld,
  type WorldState,
} from './world';

/** 存档版本。数据结构变化时加一，并在 migrations 里写升级步骤。 */
export const SAVE_VERSION = 1;

/** 事件流水最多保留的条数，超出时丢掉最旧的。 */
export const MAX_EVENTS = 500;

/** 最近日志最多保留的条数，界面只看最近几条。 */
export const LOG_LIMIT = 20;

/** 个体差异，遭遇生成时确定，之后不变。 */
export interface Individual {
  /** 个体 ID，随机生成。 */
  uid: string;
  creatureId: string;
  level: number;
  exp: number;
  /** 发布阶段，v0.2 升阶用；v0.1 固定 alpha，界面不显示。 */
  stage: 'alpha';
  traits: Traits;
  shiny: boolean;
  caughtAt: number;
  /** 捕捉地点；开局赠送的个体是 starter。 */
  location: LocationId | 'starter';
}

/** 图鉴记录：精灵编号，去重、按编号排序。 */
export interface DexState {
  seen: string[];
  caught: string[];
}

/** 楼层下方的动态日志。 */
export interface LogEntry {
  at: number;
  text: string;
  tone: 'ok' | 'bad' | 'plain';
}

/** 捕获、逃跑、放走的事件流水，为以后的广播和排行预留。 */
export interface SaveEvent {
  at: number;
  type: 'caught' | 'escaped' | 'released';
  creatureId: string;
  uid?: string;
  shiny?: boolean;
  location: LocationId;
}

export interface SaveV1 {
  version: 1;
  /** 新存档时生成的随机 ID，为以后的账号系统预留。 */
  playerId: string;
  createdAt: number;
  updatedAt: number;
  collection: Individual[];
  dex: DexState;
  world: WorldState;
  log: LogEntry[];
  events: SaveEvent[];
}

/** 一级迁移：把上一个版本的数据改写成下一个版本。返回的数据 version 必须变大。 */
export type Migration = (save: Record<string, unknown>) => Record<string, unknown>;

/**
 * 逐级迁移表。现在只有 v1，所以是空的；以后加 v2 时在这里写
 * `1: (save) => ({ ...save, version: 2, ... })`。
 */
export const migrations: Record<number, Migration> = {};

const STARTER_LEVEL = 5;
const STAGE = 'alpha' as const;
const TONES = new Set<LogEntry['tone']>(['ok', 'bad', 'plain']);
const EVENT_TYPES = new Set<SaveEvent['type']>(['caught', 'escaped', 'released']);

/** 新存档：空世界，收集里放一只开局赠送的 Hello World 蛋（Lv.5）。 */
export function newSave(now: number, rng: Rng): SaveV1 {
  const starter = creatures.find((c) => c.special === 'starter');
  if (!starter) {
    throw new Error('找不到 special === "starter" 的精灵，检查 src/data/creatures.ts');
  }

  const base: SaveV1 = {
    version: SAVE_VERSION,
    playerId: makeId(rng),
    createdAt: now,
    updatedAt: now,
    collection: [],
    dex: { seen: [], caught: [] },
    world: createWorld(now),
    log: [],
    events: [],
  };

  return addCaught(base, {
    uid: makeId(rng),
    creatureId: starter.id,
    level: STARTER_LEVEL,
    exp: 0,
    stage: STAGE,
    traits: rollTraits(rng),
    shiny: false,
    caughtAt: now,
    location: 'starter',
  });
}

/**
 * 把任意输入升级成当前版本的存档。
 * - 带 version 的对象：按 migrations 表逐级升级，升级完校验结构；
 * - 其他输入（null、解析失败、结构不对、版本比当前新）：返回 newSave。
 */
export function migrate(
  raw: unknown,
  now: number,
  rng: Rng,
  table: Record<number, Migration> = migrations,
): SaveV1 {
  if (!isRecord(raw) || !isVersion(raw.version)) {
    return newSave(now, rng);
  }
  if (raw.version > SAVE_VERSION) {
    return newSave(now, rng);
  }

  let version = raw.version;
  let data: Record<string, unknown> = raw;
  while (version < SAVE_VERSION) {
    const step = table[version];
    if (!step) {
      return newSave(now, rng);
    }
    const next = step(data);
    if (!isRecord(next) || !isVersion(next.version) || next.version <= version) {
      return newSave(now, rng);
    }
    data = next;
    version = next.version;
  }

  return parseSave(data, now) ?? newSave(now, rng);
}

/** 记录「遇到」：加入 dex.seen，去重、排序。已经记过时原样返回。 */
export function markSeen(save: SaveV1, creatureId: string): SaveV1 {
  if (save.dex.seen.includes(creatureId)) {
    return save;
  }
  return {
    ...save,
    dex: { ...save.dex, seen: sortIds([...save.dex.seen, creatureId]) },
  };
}

/** 记录一只抓到的个体：加入 collection，同时写 dex.seen 和 dex.caught。 */
export function addCaught(save: SaveV1, ind: Individual): SaveV1 {
  const seen = save.dex.seen.includes(ind.creatureId)
    ? save.dex.seen
    : sortIds([...save.dex.seen, ind.creatureId]);
  const caught = save.dex.caught.includes(ind.creatureId)
    ? save.dex.caught
    : sortIds([...save.dex.caught, ind.creatureId]);

  return {
    ...save,
    collection: [...save.collection, ind],
    dex: { seen, caught },
  };
}

/** 追加一条事件，超过 MAX_EVENTS 时丢掉最旧的。 */
export function appendEvent(save: SaveV1, event: SaveEvent): SaveV1 {
  return { ...save, events: [...save.events, event].slice(-MAX_EVENTS) };
}

/** 把存档里读出的未知数据还原成 SaveV1，结构不对返回 null。 */
export function parseSave(value: unknown, now: number): SaveV1 | null {
  if (
    !isRecord(value) ||
    value.version !== SAVE_VERSION ||
    typeof value.playerId !== 'string' ||
    value.playerId.length === 0 ||
    typeof value.createdAt !== 'number' ||
    typeof value.updatedAt !== 'number'
  ) {
    return null;
  }

  const collection = parseCollection(value.collection);
  const dex = parseDex(value.dex);
  const world = parseWorld(value.world);
  const log = parseLog(value.log);
  const events = parseEvents(value.events);
  if (collection === null || dex === null || world === null || log === null || events === null) {
    return null;
  }

  return {
    version: SAVE_VERSION,
    playerId: value.playerId,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    collection,
    dex,
    // 读档后把调试面板拨到未来留下的时间戳拉回来，避免地点卡住。
    world: sanitizeWorld(world, now),
    log,
    events,
  };
}

function parseCollection(value: unknown): Individual[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: Individual[] = [];
  for (const item of value) {
    if (!isIndividual(item)) {
      return null;
    }
    items.push(item);
  }
  return items;
}

function parseDex(value: unknown): DexState | null {
  if (!isRecord(value) || !isCreatureIdArray(value.seen) || !isCreatureIdArray(value.caught)) {
    return null;
  }
  return {
    seen: sortIds([...new Set(value.seen)]),
    caught: sortIds([...new Set(value.caught)]),
  };
}

function parseLog(value: unknown): LogEntry[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries: LogEntry[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.at !== 'number' || typeof entry.text !== 'string') {
      return null;
    }
    if (typeof entry.tone !== 'string' || !TONES.has(entry.tone as LogEntry['tone'])) {
      return null;
    }
    entries.push({ at: entry.at, text: entry.text, tone: entry.tone as LogEntry['tone'] });
  }
  return entries.slice(0, LOG_LIMIT);
}

function parseEvents(value: unknown): SaveEvent[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const events: SaveEvent[] = [];
  for (const event of value) {
    if (!isSaveEvent(event)) {
      return null;
    }
    events.push(event);
  }
  return events.slice(-MAX_EVENTS);
}

function isIndividual(value: unknown): value is Individual {
  if (!isRecord(value) || !isRecord(value.traits)) {
    return false;
  }
  const traits = value.traits;
  return (
    typeof value.uid === 'string' &&
    typeof value.creatureId === 'string' &&
    isCreatureId(value.creatureId) &&
    typeof value.level === 'number' &&
    typeof value.exp === 'number' &&
    value.stage === STAGE &&
    typeof value.shiny === 'boolean' &&
    typeof value.caughtAt === 'number' &&
    isIndividualLocation(value.location) &&
    typeof traits.indent === 'string' &&
    typeof traits.schedule === 'string' &&
    typeof traits.editor === 'string'
  );
}

function isSaveEvent(value: unknown): value is SaveEvent {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false;
  }
  if (!EVENT_TYPES.has(value.type as SaveEvent['type'])) {
    return false;
  }
  if (
    typeof value.at !== 'number' ||
    typeof value.creatureId !== 'string' ||
    !isCreatureId(value.creatureId) ||
    typeof value.location !== 'string' ||
    !Object.hasOwn(locations, value.location)
  ) {
    return false;
  }
  if (value.uid !== undefined && typeof value.uid !== 'string') {
    return false;
  }
  if (value.shiny !== undefined && typeof value.shiny !== 'boolean') {
    return false;
  }
  return true;
}

function isCreatureIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string' && isCreatureId(id));
}

function isCreatureId(id: string): boolean {
  return creatures.some((c) => c.id === id);
}

function isIndividualLocation(value: unknown): value is Individual['location'] {
  return value === 'starter' || (typeof value === 'string' && Object.hasOwn(locations, value));
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function sortIds(ids: string[]): string[] {
  return [...ids].sort();
}
