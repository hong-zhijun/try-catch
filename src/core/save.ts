import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import { skills } from '../data/skills';
import type { LocationId } from '../data/types';
import { makeId, rollTraits, type Traits } from './individual';
import type { Rng } from './rng';
import { skillFieldsOf } from './stats';
import { defaultTeam, isValidLoadout, TEAM_SIZE } from './team';
import { createWorld, isRecord, parseWorld, sanitizeWorld, type WorldState } from './world';

/** 存档版本。数据结构变化时加一，并在 migrations 里写升级步骤。 */
export const SAVE_VERSION = 2;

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
  /** 当前等级内已经攒了多少经验（D48）。 */
  exp: number;
  /** 发布阶段，v0.2 升阶用；v0.1 固定 alpha，界面不显示。 */
  stage: 'alpha';
  traits: Traits;
  shiny: boolean;
  caughtAt: number;
  /** 捕捉地点；开局赠送的个体是 starter。 */
  location: LocationId | 'starter';
  /** 学会的全部技能 id，按学会顺序（D17）。 */
  learned: string[];
  /** 出战带的技能，1–4 个，都在 learned 里（D17）。 */
  loadout: string[];
}

/** 新建个体时传给 addCaught 的字段：技能字段不传就按等级算出来（见 skillFieldsOf）。 */
export type NewIndividual = Omit<Individual, 'learned' | 'loadout'> &
  Partial<Pick<Individual, 'learned' | 'loadout'>>;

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

/**
 * 捕获、逃跑、放走、进化的事件流水，为以后的广播和排行预留。
 * evolved 的 location 写的是这只个体的捕捉地点（进化发生在战斗里，结算时不知道地点；开局赠送的是 'starter'）。
 * TODO(规则待定): 进化事件的地点要不要改成战斗发生的地点，等做广播和排行时再定。
 */
export interface SaveEvent {
  at: number;
  type: 'caught' | 'escaped' | 'released' | 'evolved';
  creatureId: string;
  uid?: string;
  shiny?: boolean;
  location: LocationId | 'starter';
}

export interface SaveV2 {
  version: 2;
  /** 新存档时生成的随机 ID，为以后的账号系统预留。 */
  playerId: string;
  createdAt: number;
  updatedAt: number;
  collection: Individual[];
  dex: DexState;
  world: WorldState;
  log: LogEntry[];
  events: SaveEvent[];
  /** 队伍：个体 uid，0 到 TEAM_SIZE 个，有顺序，第一只先上场（D25）。 */
  team: string[];
}

/** 一级迁移：把上一个版本的数据改写成下一个版本。返回的数据 version 必须变大。 */
export type Migration = (save: Record<string, unknown>) => Record<string, unknown>;

/**
 * 逐级迁移表。
 * 1 → 2（B4）：每只个体补 learned / loadout（D17），队伍默认是等级最高的 3 只（D26）。
 * 这里只补字段，不做校验；结构不对的留给 parseSave 判成坏档。
 */
export const migrations: Record<number, Migration> = {
  1: (save) => {
    const collection = Array.isArray(save.collection)
      ? save.collection.map(withSkillFields)
      : save.collection;
    return { ...save, version: 2, collection, team: defaultTeamOf(collection) };
  },
};

const STARTER_LEVEL = 5;
const STAGE = 'alpha' as const;
const TONES = new Set<LogEntry['tone']>(['ok', 'bad', 'plain']);
const EVENT_TYPES = new Set<SaveEvent['type']>(['caught', 'escaped', 'released', 'evolved']);

/** 新存档：空世界，收集里放一只开局赠送的 Hello World 蛋（Lv.5），队伍就是它。 */
export function newSave(now: number, rng: Rng): SaveV2 {
  const starter = creatures.find((c) => c.special === 'starter');
  if (!starter) {
    throw new Error('找不到 special === "starter" 的精灵，检查 src/data/creatures.ts');
  }

  const base: SaveV2 = {
    version: SAVE_VERSION,
    playerId: makeId(rng),
    createdAt: now,
    updatedAt: now,
    collection: [],
    dex: { seen: [], caught: [] },
    world: createWorld(now),
    log: [],
    events: [],
    team: [],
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
): SaveV2 {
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
export function markSeen(save: SaveV2, creatureId: string): SaveV2 {
  if (save.dex.seen.includes(creatureId)) {
    return save;
  }
  return {
    ...save,
    dex: { ...save.dex, seen: sortIds([...save.dex.seen, creatureId]) },
  };
}

/**
 * 记录图鉴「抓到」：同时写 dex.seen 和 dex.caught，但不加入收集。
 * 进化后的新形态用它（D22：图鉴里进化形态记为已捕获）。已经记过时原样返回。
 */
export function markCaught(save: SaveV2, creatureId: string): SaveV2 {
  const seen = markSeen(save, creatureId);
  if (seen.dex.caught.includes(creatureId)) {
    return seen;
  }
  return {
    ...seen,
    dex: { ...seen.dex, caught: sortIds([...seen.dex.caught, creatureId]) },
  };
}

/**
 * 记录一只抓到的个体：加入 collection，写图鉴的 seen 和 caught。
 * 技能字段不传时按等级补齐（skillFieldsOf）；队伍不满 TEAM_SIZE 时自动加到队尾（D27）。
 */
export function addCaught(save: SaveV2, ind: NewIndividual): SaveV2 {
  const fields = skillFieldsOf(ind.creatureId, ind.level);
  const individual: Individual = {
    ...ind,
    learned: ind.learned ?? fields.learned,
    loadout: ind.loadout ?? fields.loadout,
  };
  const withDex = markCaught(save, individual.creatureId);
  const team = withDex.team.length < TEAM_SIZE ? [...withDex.team, individual.uid] : withDex.team;
  return { ...withDex, collection: [...withDex.collection, individual], team };
}

/** 追加一条事件，超过 MAX_EVENTS 时丢掉最旧的。 */
export function appendEvent(save: SaveV2, event: SaveEvent): SaveV2 {
  return { ...save, events: [...save.events, event].slice(-MAX_EVENTS) };
}

/** 把存档里读出的未知数据还原成 SaveV2，结构不对返回 null。 */
export function parseSave(value: unknown, now: number): SaveV2 | null {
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
  const team = parseTeam(value.team, collection);
  if (team === null) {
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
    team,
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

/** 队伍：uid 都在收藏里、不重复、最多 TEAM_SIZE 个。 */
function parseTeam(value: unknown, collection: readonly Individual[]): string[] | null {
  if (!Array.isArray(value) || value.length > TEAM_SIZE) {
    return null;
  }
  const uids: string[] = [];
  for (const uid of value) {
    if (
      typeof uid !== 'string' ||
      uids.includes(uid) ||
      !collection.some((item) => item.uid === uid)
    ) {
      return null;
    }
    uids.push(uid);
  }
  return uids;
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
  const { learned, loadout } = value;
  if (!isSkillIdArray(learned) || !isSkillIdArray(loadout)) {
    return false;
  }
  if (new Set(learned).size !== learned.length || !isValidLoadout(learned, loadout)) {
    return false;
  }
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
    typeof value.location !== 'string'
  ) {
    return false;
  }
  // 只有进化事件可以写开局赠送的 'starter'（见 SaveEvent 的注释）
  const placeOk =
    Object.hasOwn(locations, value.location) ||
    (value.type === 'evolved' && value.location === 'starter');
  if (!placeOk) {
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

function isSkillIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string' && isSkillId(id));
}

function isSkillId(id: string): boolean {
  return skills.some((skill) => skill.id === id);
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

/** 迁移 1 → 2 用：旧个体补上 learned / loadout；结构不对的原样留给 parseSave。 */
function withSkillFields(item: unknown): unknown {
  if (
    !isRecord(item) ||
    typeof item.creatureId !== 'string' ||
    typeof item.level !== 'number' ||
    !isCreatureId(item.creatureId)
  ) {
    return item;
  }
  return { ...item, ...skillFieldsOf(item.creatureId, item.level) };
}

/** 迁移 1 → 2 用：按等级、抓到时间选默认队伍；缺字段的项不参与，parseSave 会判坏档。 */
function defaultTeamOf(collection: unknown): string[] {
  if (!Array.isArray(collection)) {
    return [];
  }
  const candidates: { uid: string; level: number; caughtAt: number }[] = [];
  for (const item of collection) {
    if (
      isRecord(item) &&
      typeof item.uid === 'string' &&
      typeof item.level === 'number' &&
      typeof item.caughtAt === 'number'
    ) {
      candidates.push({ uid: item.uid, level: item.level, caughtAt: item.caughtAt });
    }
  }
  return defaultTeam(candidates);
}
