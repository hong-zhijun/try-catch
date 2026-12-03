import { catchBlocks, type CatchBlockId } from '../data/catch-blocks';
import { creatures } from '../data/creatures';
import { dispatchConfig, type DispatchDifficulty } from '../data/dispatch';
import { families } from '../data/families';
import { GYM_IDS, type GymClear, type GymId } from '../data/gyms';
import { locations } from '../data/locations';
import { rarities } from '../data/rarities';
import { skills } from '../data/skills';
import { stageConfig } from '../data/stage-config';
import { supplyConfig, type BlockBundle } from '../data/supply-config';
import type { FamilyId, LocationId, RarityId, StageId } from '../data/types';
import { editors, traitConfig } from '../data/traits';
import type { DispatchState, Job, Requirement, Ticket, WorkRecord } from './dispatch';
import { makeId, rollTraits, type Traits } from './individual';
import type { Rng } from './rng';
import { skillFieldsOf } from './stats';
import { defaultTeam, isValidLoadout, TEAM_SIZE } from './team';
import { createWorld, isRecord, parseWorld, sanitizeWorld, type WorldState } from './world';

/** 存档版本。数据结构变化时加一，并在 migrations 里写升级步骤。 */
export const SAVE_VERSION = 10;

/** 事件流水最多保留的条数，超出时丢掉最旧的。 */
export const MAX_EVENTS = 500;

/** 最近日志最多保留的条数，界面只看最近几条。 */
export const LOG_LIMIT = 20;

/** 已经应用过的交付单编号最多保留的条数（S16），超出时丢掉最旧的。 */
export const APPLIED_DELIVERY_LIMIT = 200;

/** 个体差异，遭遇生成时确定，之后不变。 */
export interface Individual {
  /** 个体 ID，随机生成。 */
  uid: string;
  creatureId: string;
  level: number;
  /** 当前等级内已经攒了多少经验（D48）。 */
  exp: number;
  /** 发布阶段（B5）：新抓到的都是 alpha，只能通过合并分支升阶（core/stage.ts）。 */
  stage: StageId;
  traits: Traits;
  shiny: boolean;
  caughtAt: number;
  /** 捕捉地点；开局赠送的个体是 starter，派遣带回来的是 dispatch（W42）。 */
  location: LocationId | 'starter' | 'dispatch';
  /** 学会的全部技能 id，按学会顺序（D17）。 */
  learned: string[];
  /** 出战带的技能，1–4 个，都在 learned 里（D17）。 */
  loadout: string[];
  /** 被交换过至少一次（C4，S5、S27）：Code Review 的进化条件要用它。 */
  reviewed: boolean;
  /** 最近一次从谁那里换来、什么时候（C4，S26）：只记最近一次；没有换来过为 undefined。 */
  received?: { from: string; at: number };
  /** 打工经历（W28、W41）：没打过工的没有这个字段。 */
  work?: WorkRecord;
}

/** 新建个体时传给 addCaught 的字段：技能字段不传就按等级算出来（见 skillFieldsOf）。 */
export type NewIndividual = Omit<Individual, 'learned' | 'loadout'> &
  Partial<Pick<Individual, 'learned' | 'loadout'>>;

/** 图鉴记录：精灵编号，去重、按编号排序。 */
export interface DexState {
  seen: string[];
  caught: string[];
  /**
   * 每种精灵达到过的最高阶段（B5，D38）：只记已抓到的，只升不降；进化后的编号也记。
   * 图鉴的「LTS 收集」数的是值为 lts 的条目，LTS 的档案袋加金边。
   */
  bestStage: Record<string, StageId>;
}

/** 楼层下方的动态日志。 */
export interface LogEntry {
  at: number;
  text: string;
  tone: 'ok' | 'bad' | 'plain';
}

/**
 * 捕获、逃跑、放走、进化的事件流水，为以后的广播和排行预留。
 * evolved 的 location 写的是这只个体的捕捉地点（进化发生在战斗里，结算时不知道地点；开局赠送的是 'starter'，派遣带回的是 'dispatch'）。
 * TODO(规则待定): 进化事件的地点要不要改成战斗发生的地点，等做广播和排行时再定。
 */
export interface SaveEvent {
  at: number;
  type: 'caught' | 'escaped' | 'released' | 'evolved';
  creatureId: string;
  uid?: string;
  shiny?: boolean;
  location: LocationId | 'starter' | 'dispatch';
}

/**
 * 捕获块和复用点（09 文档，R27）。
 * blocks 记有数量的四级；拼写捕获块不限量（unlimited），它的数量不用、始终是 0。
 */
export interface Supplies {
  blocks: Record<CatchBlockId, number>;
  /** 复用点：归档精灵得到，用来兑换捕获块（R6）。 */
  points: number;
  /** 上次领用的那一天（core/supply.ts 的 gameDay）；从来没领过为 null。 */
  lastClaimDay: number | null;
  /** 到上次领用为止连续领了几天（R5、R17）；从来没领过为 0。 */
  streak: number;
}

/**
 * 道馆的存档（G23，10 文档）。
 * cleared：每座道馆已经通过到第几轮（0–3）。轮次是顺序解锁的，所以「第一次通过第 t 轮」就是 cleared 从 t−1 变成 t。
 * dayKey / dayCount：今天是哪一天（core/supply.ts 的 gameDay）、今天用了几次；weekKey / weekCount 同理（周，core/gym.ts 的 gameWeek）。
 * 从来没挑战过是 null 和 0。
 */
export interface GymState {
  cleared: Record<GymId, GymClear>;
  dayKey: number | null;
  dayCount: number;
  weekKey: number | null;
  weekCount: number;
}

export interface SaveV10 {
  version: 10;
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
  /** 防守队（C3，S17）：个体 uid，0 到 TEAM_SIZE 个，有顺序，不重复，都在收藏里。被别人挑战时由 AI 代打。 */
  defense: string[];
  /** 已经应用过的交付单编号（C4，S16），最近 APPLIED_DELIVERY_LIMIT 个，同一张单不应用两次。 */
  appliedDeliveries: string[];
  /** 捕获块和复用点（R27）。 */
  supplies: Supplies;
  /** 道馆（G23）：通过到第几轮、今天和本周用了几次。 */
  gym: GymState;
  /** 已经收过的礼包编号（src/data/gift-config.ts）：每个礼包每份存档只发一次。 */
  gifts: string[];
  /** 派遣打工（11 文档 W40）：今天的工单、进行中的工单、已发现的组合。 */
  dispatch: DispatchState;
  /** 重构工坊（v0.6）：每日结对走查计数；老存档可缺省。 */
  refactor?: RefactorState;
  /** 悬赏看板（v0.6）：每日通缉单与 git bisect 追踪计数；老存档可缺省。 */
  bounty?: BountyState;
  /** 祖传考古（v0.6）：每日 5×5 封存扇区挖掘盘面；老存档可缺省。 */
  archeology?: ArcheologyState;
}

/** 重构工坊的存档状态。 */
export interface RefactorState {
  dayKey: number | null;
  pairCount: number;
}

/** 悬赏单的类型。 */
export type BountyOrderKind = 'catch-any' | 'catch-family' | 'catch-rarity' | 'submit';

/** 一张每日悬赏通缉单。 */
export interface BountyOrder {
  id: string;
  templateId: string;
  title: string;
  kind: BountyOrderKind;
  target: number;
  family?: FamilyId;
  minRarity?: RarityId;
  minLevel?: number;
  indent?: 'tab' | 'space';
  schedule?: 'early' | 'night';
  editor?: string;
  minStage?: StageId;
  points: number;
  blocks: BlockBundle;
  claimed: boolean;
}

/** 悬赏看板的存档状态。 */
export interface BountyState {
  dayKey: number | null;
  orders: BountyOrder[];
  bisectCount: number;
}

/** 考古扇区的格子类型。 */
export type ArcheologyCellKind = 'empty' | 'points' | 'block' | 'fossil' | 'trap';

/** 祖传考古 5×5 盘面里的一格。 */
export interface ArcheologyCell {
  hash: string;
  kind: ArcheologyCellKind;
  message: string;
  points?: number;
  blockId?: CatchBlockId;
  creatureId?: string;
  dug: boolean;
  flagged: boolean;
}

/** 祖传考古的存档状态。 */
export interface ArcheologyState {
  dayKey: number | null;
  extraBoards: number;
  probes: number;
  perfectClaimed: boolean;
  cells: ArcheologyCell[];
}

/** 一级迁移：把上一个版本的数据改写成下一个版本。返回的数据 version 必须变大。 */
export type Migration = (save: Record<string, unknown>) => Record<string, unknown>;

/**
 * 逐级迁移表。
 * 1 → 2（B4）：每只个体补 learned / loadout（D17），队伍默认是等级最高的 3 只（D26）。
 * 2 → 3（B5）：图鉴补 bestStage，按收藏里每种精灵的最高阶段算（v2 里都是 alpha）。
 * 3 → 4（B8）：等级 ≥ 编辑器技能等级（20）且还没学会对应编辑器技能的个体，补进 learned（D45）；loadout 不动。
 * 4 → 5（C3）：加防守队 defense，等于当时的出战队伍（S17）。
 * 5 → 6（C4）：每只个体补 reviewed: false（S27），加交付单编号表 appliedDeliveries 为空（S16）。
 * 6 → 7（09 文档）：加 supplies，里面是入职礼包（R12），复用点 0，没领过。
 * 7 → 8（10 文档 G23）：加 gym，全部道馆没通过、今天和本周都没挑战过。
 * 8 → 9：加 gifts（收过的礼包编号）为空，礼包在进游戏后补发。
 * 9 → 10（11 文档 W40）：加 dispatch（工单、进行中的、已发现的组合），全部为空。
 * 这里只补字段，不做校验；结构不对的留给 parseSave 判成坏档。
 * 1 → 2 用的 withSkillFields 不传个体差异（当时还没有编辑器技能），编辑器技能由 3 → 4 补上。
 */
export const migrations: Record<number, Migration> = {
  1: (save) => {
    const collection = Array.isArray(save.collection)
      ? save.collection.map(withSkillFields)
      : save.collection;
    return { ...save, version: 2, collection, team: defaultTeamOf(collection) };
  },
  2: (save) => {
    const dex = isRecord(save.dex)
      ? { ...save.dex, bestStage: bestStageOf(save.collection) }
      : save.dex;
    return { ...save, version: 3, dex };
  },
  3: (save) => {
    const collection = Array.isArray(save.collection)
      ? save.collection.map(withEditorSkill)
      : save.collection;
    return { ...save, version: 4, collection };
  },
  4: (save) => {
    const defense = Array.isArray(save.team) ? [...save.team] : save.team;
    return { ...save, version: 5, defense };
  },
  5: (save) => {
    const collection = Array.isArray(save.collection)
      ? save.collection.map(withReviewed)
      : save.collection;
    return { ...save, version: 6, collection, appliedDeliveries: [] };
  },
  6: (save) => ({ ...save, version: 7, supplies: starterSupplies() }),
  7: (save) => ({ ...save, version: 8, gym: emptyGym() }),
  8: (save) => ({ ...save, version: 9, gifts: [] }),
  9: (save) => ({ ...save, version: 10, dispatch: emptyDispatch() }),
};

const STARTER_LEVEL = 5;
const STAGE: StageId = 'alpha';
const TONES = new Set<LogEntry['tone']>(['ok', 'bad', 'plain']);
const EVENT_TYPES = new Set<SaveEvent['type']>(['caught', 'escaped', 'released', 'evolved']);

/** 新存档：空世界，收集里放一只开局赠送的 Hello World 蛋（Lv.5），队伍就是它。 */
export function newSave(now: number, rng: Rng): SaveV10 {
  const starter = creatures.find((c) => c.special === 'starter');
  if (!starter) {
    throw new Error('找不到 special === "starter" 的精灵，检查 src/data/creatures.ts');
  }

  const base: SaveV10 = {
    version: SAVE_VERSION,
    playerId: makeId(rng),
    createdAt: now,
    updatedAt: now,
    collection: [],
    dex: { seen: [], caught: [], bestStage: {} },
    world: createWorld(now),
    log: [],
    events: [],
    team: [],
    defense: [],
    appliedDeliveries: [],
    supplies: starterSupplies(),
    gym: emptyGym(),
    gifts: [],
    dispatch: emptyDispatch(),
  };

  const withStarter = addCaught(base, {
    uid: makeId(rng),
    creatureId: starter.id,
    level: STARTER_LEVEL,
    exp: 0,
    stage: STAGE,
    traits: rollTraits(rng),
    shiny: false,
    caughtAt: now,
    location: 'starter',
    reviewed: false,
  });
  // 新存档的防守队和出战队伍一样（S17），开局那只蛋
  return { ...withStarter, defense: [...withStarter.team] };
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
): SaveV10 {
  return upgradeSave(raw, now, table) ?? newSave(now, rng);
}

/**
 * 按 migrations 表逐级升级到当前版本并校验结构；不是存档、版本比当前新、缺迁移步骤、结构不对时返回 null。
 * migrate 在它的基础上把 null 换成新存档；服务端读别人的云端存档（可能还是旧版本）时直接用它（C3）。
 */
export function upgradeSave(
  raw: unknown,
  now: number,
  table: Record<number, Migration> = migrations,
): SaveV10 | null {
  if (!isRecord(raw) || !isVersion(raw.version) || raw.version > SAVE_VERSION) {
    return null;
  }

  let version = raw.version;
  let data: Record<string, unknown> = raw;
  while (version < SAVE_VERSION) {
    const step = table[version];
    if (!step) {
      return null;
    }
    const next = step(data);
    if (!isRecord(next) || !isVersion(next.version) || next.version <= version) {
      return null;
    }
    data = next;
    version = next.version;
  }

  return parseSave(data, now);
}

/** 记录「遇到」：加入 dex.seen，去重、排序。已经记过时原样返回。 */
export function markSeen(save: SaveV10, creatureId: string): SaveV10 {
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
export function markCaught(save: SaveV10, creatureId: string): SaveV10 {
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
 * 记录达到过的最高阶段（dex.bestStage，D38）：只升不降。已经记过更高的，原样返回。
 * 抓到、进化、升阶时都要调用。
 */
export function recordBestStage(save: SaveV10, creatureId: string, stage: StageId): SaveV10 {
  const prev: StageId | undefined = save.dex.bestStage[creatureId];
  if (prev !== undefined && higherStage(prev, stage) === prev) {
    return save;
  }
  return {
    ...save,
    dex: { ...save.dex, bestStage: { ...save.dex.bestStage, [creatureId]: stage } },
  };
}

/**
 * 把一只个体放进收藏：图鉴记为抓到（seen、caught），更新 bestStage。不动队伍。
 * 开局之外的「复制」之类的调试操作用它，免得自动上阵。
 */
export function addToCollection(save: SaveV10, ind: NewIndividual): SaveV10 {
  return insertIndividual(save, individualOf(ind));
}

/**
 * 记录一只抓到的个体：加入 collection，写图鉴的 seen 和 caught。
 * 技能字段不传时按等级补齐（skillFieldsOf）；队伍不满 TEAM_SIZE 时自动加到队尾（D27）。
 */
export function addCaught(save: SaveV10, ind: NewIndividual): SaveV10 {
  const individual = individualOf(ind);
  const added = insertIndividual(save, individual);
  const team = added.team.length < TEAM_SIZE ? [...added.team, individual.uid] : added.team;
  return { ...added, team };
}

/** 追加一条事件，超过 MAX_EVENTS 时丢掉最旧的。 */
export function appendEvent(save: SaveV10, event: SaveEvent): SaveV10 {
  return { ...save, events: [...save.events, event].slice(-MAX_EVENTS) };
}

/** 把存档里读出的未知数据还原成 SaveV10，结构不对返回 null。 */
export function parseSave(value: unknown, now: number): SaveV10 | null {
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
  const defense = parseTeam(value.defense, collection);
  const appliedDeliveries = parseDeliveryIds(value.appliedDeliveries);
  const supplies = parseSupplies(value.supplies);
  const gym = parseGym(value.gym);
  const gifts = parseGiftIds(value.gifts);
  const dispatch = parseDispatch(value.dispatch);
  const refactor = value.refactor === undefined ? undefined : parseRefactor(value.refactor);
  const bounty = value.bounty === undefined ? undefined : parseBounty(value.bounty);
  const archeology = value.archeology === undefined ? undefined : parseArcheology(value.archeology);
  if (
    team === null ||
    defense === null ||
    appliedDeliveries === null ||
    supplies === null ||
    gym === null ||
    gifts === null ||
    dispatch === null ||
    refactor === null ||
    bounty === null ||
    archeology === null
  ) {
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
    defense,
    appliedDeliveries,
    supplies,
    gym,
    gifts,
    dispatch,
    ...(refactor !== undefined ? { refactor } : {}),
    ...(bounty !== undefined ? { bounty } : {}),
    ...(archeology !== undefined ? { archeology } : {}),
  };
}

/** 一份捕获块加到数量表上（不限量的那级不记）。 */
export function addBundle(
  blocks: Record<CatchBlockId, number>,
  bundle: BlockBundle,
  times = 1,
): Record<CatchBlockId, number> {
  const next = { ...blocks };
  for (const block of catchBlocks) {
    const amount = bundle[block.id] ?? 0;
    if (!block.unlimited && amount > 0) {
      next[block.id] += amount * times;
    }
  }
  return next;
}

/** 全部为 0 的数量表。 */
export function emptyBlocks(): Record<CatchBlockId, number> {
  const blocks = {} as Record<CatchBlockId, number>;
  for (const block of catchBlocks) {
    blocks[block.id] = 0;
  }
  return blocks;
}

/** 新存档、旧存档升级时的 supplies：入职礼包（R12），复用点 0，没领过。 */
export function starterSupplies(): Supplies {
  return {
    blocks: addBundle(emptyBlocks(), supplyConfig.starterPack),
    points: 0,
    lastClaimDay: null,
    streak: 0,
  };
}

/** supplies 的结构检查（R27）：各级数量、复用点、连续天数都是不小于 0 的整数。结构不对返回 null。 */
function parseSupplies(value: unknown): Supplies | null {
  if (!isRecord(value) || !isRecord(value.blocks)) {
    return null;
  }
  const raw = value.blocks;
  const blocks = emptyBlocks();
  for (const block of catchBlocks) {
    const count = raw[block.id];
    if (!isCount(count)) {
      return null;
    }
    blocks[block.id] = block.unlimited ? 0 : count;
  }
  const { points, lastClaimDay, streak } = value;
  if (!isCount(points) || !isCount(streak)) {
    return null;
  }
  if (
    lastClaimDay !== null &&
    (typeof lastClaimDay !== 'number' || !Number.isInteger(lastClaimDay))
  ) {
    return null;
  }
  return { blocks, points, lastClaimDay, streak };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** 道馆的初始存档（G23）：没通过过，今天和本周都没挑战过。新存档、7 → 8 迁移用。 */
export function emptyGym(): GymState {
  const cleared = {} as Record<GymId, GymClear>;
  for (const id of GYM_IDS) {
    cleared[id] = 0;
  }
  return { cleared, dayKey: null, dayCount: 0, weekKey: null, weekCount: 0 };
}

/**
 * 道馆的结构检查（G23）：每座道馆都有、等级是 0–3 的整数（多出来的未知道馆忽略）；
 * 计数是不小于 0 的整数，日期编号是整数或 null。结构不对返回 null。
 */
function parseGym(value: unknown): GymState | null {
  if (!isRecord(value) || !isRecord(value.cleared)) {
    return null;
  }
  const raw = value.cleared;
  const cleared = {} as Record<GymId, GymClear>;
  // TODO(规则待定): cleared 里多出来的未知道馆直接忽略，不让老存档因为道馆被删而整份作废；文档没写。
  for (const id of GYM_IDS) {
    const level = raw[id];
    if (!isGymClear(level)) {
      return null;
    }
    cleared[id] = level;
  }
  const { dayKey, dayCount, weekKey, weekCount } = value;
  if (!isKeyOrNull(dayKey) || !isCount(dayCount) || !isKeyOrNull(weekKey) || !isCount(weekCount)) {
    return null;
  }
  return { cleared, dayKey, dayCount, weekKey, weekCount };
}

/** 徽章等级：0–3 的整数（G11）。 */
export function isGymClear(value: unknown): value is GymClear {
  return isCount(value) && value <= 3;
}

/** 日期编号：整数，或者 null（从来没挑战过）。 */
function isKeyOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value));
}

/** 已应用的交付单编号：字符串数组，超过 APPLIED_DELIVERY_LIMIT 时只留最近的。结构不对返回 null。 */
function parseDeliveryIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string')) {
    return null;
  }
  return value.slice(-APPLIED_DELIVERY_LIMIT);
}

/** 收过的礼包编号：字符串数组，去掉重复。结构不对返回 null。 */
function parseGiftIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string')) {
    return null;
  }
  return [...new Set(value)];
}

/** 派遣的初始存档（W40）：没有工单、没有进行中的、没有发现过的组合。新存档、9 → 10 迁移用。 */
export function emptyDispatch(): DispatchState {
  return { dayKey: null, board: [], jobs: [], found: [] };
}

/**
 * 派遣的结构检查（W40，照 parseGym 的写法）：日期编号是整数或 null；今天的工单和进行中的工单结构要对；
 * 进行中的最多 maxJobs 个；已发现的组合是字符串，去掉重复。结构不对返回 null。
 */
function parseDispatch(value: unknown): DispatchState | null {
  if (!isRecord(value) || !isKeyOrNull(value.dayKey)) {
    return null;
  }
  if (!Array.isArray(value.board) || !Array.isArray(value.jobs) || !Array.isArray(value.found)) {
    return null;
  }
  if (value.jobs.length > dispatchConfig.maxJobs) {
    return null;
  }
  const board: Ticket[] = [];
  for (const item of value.board) {
    if (!isTicket(item)) {
      return null;
    }
    board.push(item);
  }
  const jobs: Job[] = [];
  for (const item of value.jobs) {
    if (!isJob(item)) {
      return null;
    }
    jobs.push(item);
  }
  if (!value.found.every((id) => typeof id === 'string')) {
    return null;
  }
  return { dayKey: value.dayKey, board, jobs, found: [...new Set(value.found)] };
}

function parseRefactor(value: unknown): RefactorState | null {
  if (!isRecord(value) || !isKeyOrNull(value.dayKey) || !isCount(value.pairCount)) {
    return null;
  }
  return { dayKey: value.dayKey, pairCount: value.pairCount };
}

function isBountyKind(value: unknown): value is BountyOrderKind {
  return (
    value === 'catch-any' ||
    value === 'catch-family' ||
    value === 'catch-rarity' ||
    value === 'submit'
  );
}

function isSaveBlockBundle(value: unknown): value is BlockBundle {
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).every(
    ([id, amount]) =>
      catchBlocks.some((block) => block.id === id) && isCount(amount),
  );
}

function isBountyOrder(value: unknown): value is BountyOrder {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.templateId !== 'string' ||
    typeof value.title !== 'string' ||
    !isBountyKind(value.kind) ||
    !isPositiveInt(value.target) ||
    !isCount(value.points) ||
    !isSaveBlockBundle(value.blocks) ||
    typeof value.claimed !== 'boolean'
  ) {
    return false;
  }
  if (value.family !== undefined && !isFamilyId(value.family)) return false;
  if (value.minRarity !== undefined && !isRarityId(value.minRarity)) return false;
  if (value.minLevel !== undefined && !isPositiveInt(value.minLevel)) return false;
  if (value.indent !== undefined && value.indent !== 'tab' && value.indent !== 'space') return false;
  if (value.schedule !== undefined && value.schedule !== 'early' && value.schedule !== 'night')
    return false;
  if (
    value.editor !== undefined &&
    (typeof value.editor !== 'string' || !(editors as readonly string[]).includes(value.editor))
  ) {
    return false;
  }
  if (value.minStage !== undefined && !isStageId(value.minStage)) return false;
  return true;
}

function parseBounty(value: unknown): BountyState | null {
  if (
    !isRecord(value) ||
    !isKeyOrNull(value.dayKey) ||
    !isCount(value.bisectCount) ||
    !Array.isArray(value.orders)
  ) {
    return null;
  }
  const orders: BountyOrder[] = [];
  for (const item of value.orders) {
    if (!isBountyOrder(item)) return null;
    orders.push(item);
  }
  return { dayKey: value.dayKey, orders, bisectCount: value.bisectCount };
}

function isArcheologyCellKind(value: unknown): value is ArcheologyCellKind {
  return (
    value === 'empty' ||
    value === 'points' ||
    value === 'block' ||
    value === 'fossil' ||
    value === 'trap'
  );
}

function isArcheologyCell(value: unknown): value is ArcheologyCell {
  if (
    !isRecord(value) ||
    typeof value.hash !== 'string' ||
    !isArcheologyCellKind(value.kind) ||
    typeof value.message !== 'string' ||
    typeof value.dug !== 'boolean' ||
    typeof value.flagged !== 'boolean'
  ) {
    return false;
  }
  if (value.points !== undefined && !isPositiveInt(value.points)) return false;
  if (
    value.blockId !== undefined &&
    !catchBlocks.some((block) => block.id === value.blockId)
  ) {
    return false;
  }
  if (
    value.creatureId !== undefined &&
    (typeof value.creatureId !== 'string' || !isCreatureId(value.creatureId))
  ) {
    return false;
  }
  return true;
}

function parseArcheology(value: unknown): ArcheologyState | null {
  if (
    !isRecord(value) ||
    !isKeyOrNull(value.dayKey) ||
    !isCount(value.extraBoards) ||
    !isCount(value.probes) ||
    typeof value.perfectClaimed !== 'boolean' ||
    !Array.isArray(value.cells) ||
    (value.cells.length !== 0 && value.cells.length !== 25)
  ) {
    return null;
  }
  const cells: ArcheologyCell[] = [];
  for (const item of value.cells) {
    if (!isArcheologyCell(item)) return null;
    cells.push(item);
  }
  return {
    dayKey: value.dayKey,
    extraBoards: value.extraBoards,
    probes: value.probes,
    perfectClaimed: value.perfectClaimed,
    cells,
  };
}

/** 工单的结构检查（W9）：编号和模板编号是字符串，难度是三个之一，人数 1 到 TEAM_SIZE，等级是不小于 1 的整数，要求是对的。 */
function isTicket(value: unknown): value is Ticket {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.templateId === 'string' &&
    isDifficulty(value.difficulty) &&
    isPositiveInt(value.slots) &&
    value.slots <= TEAM_SIZE &&
    isPositiveInt(value.level) &&
    Array.isArray(value.reqs) &&
    value.reqs.every(isRequirement)
  );
}

function isDifficulty(value: unknown): value is DispatchDifficulty {
  return value === 'easy' || value === 'normal' || value === 'hard';
}

/** 派人的一条要求的结构检查（W10）。 */
function isRequirement(value: unknown): value is Requirement {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.kind) {
    case 'family':
      return isFamilyId(value.family) && isPositiveInt(value.count);
    case 'level':
      return isPositiveInt(value.level);
    case 'rarity':
      return isRarityId(value.rarity);
    case 'trait':
      return isTraitReq(value.trait);
    default:
      return false;
  }
}

function isFamilyId(value: unknown): value is FamilyId {
  return typeof value === 'string' && Object.hasOwn(families, value);
}

function isRarityId(value: unknown): value is RarityId {
  return typeof value === 'string' && Object.hasOwn(rarities, value);
}

/** 个体特点要求的一个选项：作息、缩进或编辑器（W10 ④）。 */
function isTraitReq(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (value.schedule !== undefined) {
    return value.schedule === 'early' || value.schedule === 'night';
  }
  if (value.indent !== undefined) {
    return value.indent === 'space' || value.indent === 'tab';
  }
  return typeof value.editor === 'string' && (editors as readonly string[]).includes(value.editor);
}

/** 进行中的工单的结构检查（W40）：工单、派出去的 uid（字符串数组）、两个时间（有限数）、成功率（0 到 1）。 */
function isJob(value: unknown): value is Job {
  return (
    isRecord(value) &&
    isTicket(value.ticket) &&
    Array.isArray(value.uids) &&
    value.uids.every((uid) => typeof uid === 'string') &&
    isFiniteNumber(value.startedAt) &&
    isFiniteNumber(value.endsAt) &&
    isFiniteNumber(value.chance) &&
    value.chance >= 0 &&
    value.chance <= 1
  );
}

/** 打工经历的结构检查（W41）：五个计数都是不小于 0 的整数。 */
function isWorkRecord(value: unknown): value is WorkRecord {
  return (
    isRecord(value) &&
    isCount(value.shifts) &&
    isCount(value.overnight) &&
    isCount(value.incidents) &&
    isCount(value.failed) &&
    isCount(value.combos)
  );
}

function isPositiveInt(value: unknown): value is number {
  return isCount(value) && value >= 1;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 个体的技能字段不传时按等级补齐，然后就是存进收藏的样子。 */
function individualOf(ind: NewIndividual): Individual {
  const fields = skillFieldsOf(ind.creatureId, ind.level, ind.traits);
  return {
    ...ind,
    learned: ind.learned ?? fields.learned,
    loadout: ind.loadout ?? fields.loadout,
  };
}

/** 放进收藏并写图鉴（seen、caught、bestStage），不动队伍。 */
function insertIndividual(save: SaveV10, individual: Individual): SaveV10 {
  const withDex = recordBestStage(
    markCaught(save, individual.creatureId),
    individual.creatureId,
    individual.stage,
  );
  return { ...withDex, collection: [...withDex.collection, individual] };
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

/** 队伍和防守队（C3）共用：uid 都在收藏里、不重复、最多 TEAM_SIZE 个。 */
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
  const bestStage = parseBestStage(value.bestStage);
  if (bestStage === null) {
    return null;
  }
  return {
    seen: sortIds([...new Set(value.seen)]),
    caught: sortIds([...new Set(value.caught)]),
    bestStage,
  };
}

/** 图鉴的最高阶段：键是精灵编号，值是阶段；结构不对返回 null。 */
function parseBestStage(value: unknown): Record<string, StageId> | null {
  if (!isRecord(value)) {
    return null;
  }
  const best: Record<string, StageId> = {};
  for (const [creatureId, stage] of Object.entries(value)) {
    if (!isCreatureId(creatureId) || !isStageId(stage)) {
      return null;
    }
    best[creatureId] = stage;
  }
  return best;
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

/** 一只个体的结构检查（parseSave 用，交付单里的个体也用它）。 */
export function isIndividual(value: unknown): value is Individual {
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
    isStageId(value.stage) &&
    typeof value.shiny === 'boolean' &&
    typeof value.caughtAt === 'number' &&
    isIndividualLocation(value.location) &&
    typeof traits.indent === 'string' &&
    typeof traits.schedule === 'string' &&
    typeof traits.editor === 'string' &&
    typeof value.reviewed === 'boolean' &&
    (value.received === undefined || isReceived(value.received)) &&
    (value.work === undefined || isWorkRecord(value.work))
  );
}

/** 个体的 received（C4，S26）：从谁那里换来、什么时候。 */
function isReceived(value: unknown): value is { from: string; at: number } {
  return isRecord(value) && typeof value.from === 'string' && typeof value.at === 'number';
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
  // 只有进化事件可以写开局赠送的 'starter'，以及派遣带回来的 'dispatch'（见 SaveEvent 的注释）
  const placeOk =
    Object.hasOwn(locations, value.location) ||
    (value.type === 'evolved' && (value.location === 'starter' || value.location === 'dispatch'));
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

/** 是不是合法的发布阶段（B5：五个值之一）。 */
export function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && (stageConfig.order as readonly string[]).includes(value);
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
  return (
    value === 'starter' ||
    value === 'dispatch' ||
    (typeof value === 'string' && Object.hasOwn(locations, value))
  );
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function sortIds(ids: string[]): string[] {
  return [...ids].sort();
}

/** 两个阶段里靠后（序号大）的那个。 */
function higherStage(a: StageId, b: StageId): StageId {
  return stageConfig.order.indexOf(a) >= stageConfig.order.indexOf(b) ? a : b;
}

/** 迁移 5 → 6 用（C4，S27）：旧个体补上 reviewed: false；结构不对的原样留给 parseSave。 */
function withReviewed(item: unknown): unknown {
  if (!isRecord(item)) {
    return item;
  }
  return { ...item, reviewed: false };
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

/**
 * 迁移 3 → 4 用（B8，D45）：等级到了编辑器技能等级、还没学会对应的编辑器技能，就补进 learned（追加在末尾）。
 * loadout 不动。结构不对、编辑器没有对应技能的原样返回，留给 parseSave 判断。
 */
function withEditorSkill(item: unknown): unknown {
  if (
    !isRecord(item) ||
    typeof item.level !== 'number' ||
    !isRecord(item.traits) ||
    typeof item.traits.editor !== 'string' ||
    !Array.isArray(item.learned) ||
    item.level < traitConfig.editorSkillLevel
  ) {
    return item;
  }
  const table: Record<string, string> = traitConfig.editorSkill;
  if (!Object.hasOwn(table, item.traits.editor)) {
    return item;
  }
  const skill = table[item.traits.editor];
  const learned: unknown[] = item.learned;
  if (learned.includes(skill)) {
    return item;
  }
  return { ...item, learned: [...learned, skill] };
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

/**
 * 迁移 2 → 3 用：收藏里每种精灵的最高阶段（v2 里都是 alpha）。
 * 结构不对的项跳过，parseSave 会判坏档。
 */
function bestStageOf(collection: unknown): Record<string, StageId> {
  const best: Record<string, StageId> = {};
  if (!Array.isArray(collection)) {
    return best;
  }
  for (const item of collection) {
    if (!isRecord(item) || typeof item.creatureId !== 'string') {
      continue;
    }
    const stage = item.stage;
    if (!isStageId(stage)) {
      continue;
    }
    const prev: StageId | undefined = best[item.creatureId];
    best[item.creatureId] = prev === undefined ? stage : higherStage(prev, stage);
  }
  return best;
}
