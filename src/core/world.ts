import { locations } from '../data/locations';
import { spawnConfig } from '../data/spawn-config';
import { specialConfig } from '../data/special-config';
import type { LocationId } from '../data/types';
import type { Schedule } from '../data/traits';
import { encounterLevel } from './areas';
import { makeId, rollShiny, rollTraits, type Traits } from './individual';
import type { Rng } from './rng';
import { findCreature, findCreatureBySpecial, rollDisguise, rollSpawn } from './spawn';

/**
 * 竞态双子（B8，D41、D42）的遭遇状态。encounter 的精灵数据永远是「当前显示的那只」：
 * left 是遭遇里还剩几只（2 = 两只都在，1 = 先抓到了一只，另一只留下）；
 * firstSchedule 是先抓到的那只的作息（它决定另一只的作息，相反）。
 */
export interface TwinState {
  left: number;
  firstSchedule?: Schedule;
}

/** 一次遭遇：地点上出现的一只精灵。 */
export interface Encounter {
  id: string;
  creatureId: string;
  location: LocationId;
  level: number;
  traits: Traits;
  shiny: boolean;
  createdAt: number;
  attemptsLeft: number;
  /** 海森堡虫：是否隐身。旧存档没有这个字段，按默认值 false 处理。 */
  hidden?: boolean;
  /** 海森堡虫：已在后台累计的毫秒数。 */
  hiddenAccumMs?: number;
  /** 海森堡虫：本次切到后台的时刻（页面可见时为 undefined）。 */
  hiddenSince?: number;
  /** 滴答姆变成溢出姆后，记录原来的精灵编号。 */
  origin?: string;
  /** 竞态双子（B8）：只有 special === 'race-twins' 的遭遇有。 */
  twins?: TwinState;
  /** 回滚鼹鼠（085）：这个遭遇里已经用掉的免费没抓到次数。没有这个字段等于 0。 */
  rolledBack?: number;
  /** 注释幽灵（114）：是否已经点过「取消注释」。刚出现时为 false。 */
  uncommented?: boolean;
  /** 弹窗水母（060）：第一次打开遭遇时的权限请求是否已经回答过（允许或拒绝）。 */
  popupAnswered?: boolean;
  /** 僵尸进程蟹（077）：已经回来过几次。新刷的为 0；老遭遇没有这个字段，也按 0 算。 */
  returns?: number;
  /** 标签页仓鼠（058）：这是一窝里的第几只，新刷的为 1。 */
  litter?: number;
  /** 脏读狐（084）：伪装成的精灵编号。抓到之前界面显示的是它（名字、立绘、稀有度）；开战或抓到时揭晓，字段去掉。 */
  disguise?: string;
  /** 广播喇叭花（081）：是别人的广播引来的。这种遭遇不再往外广播（J3，12 文档 2.3）。没有这个字段等于 false。 */
  fromHorn?: boolean;
}

/** 僵尸进程蟹（077）逃跑后待回来的记录：到点在同一地点刷出 creatureId（新个体）。returns 是它已经回来过几次。 */
export interface Respawn {
  creatureId: string;
  returns: number;
}

export interface LocationState {
  encounter: Encounter | null;
  /** 下一次刷新的时刻。遭遇存在时不使用。 */
  nextRefreshAt: number;
  /** 上次刷新没有候选，界面显示「这会儿没人」。 */
  empty: boolean;
  /** 僵尸进程蟹（077）逃跑后等着回来：到 nextRefreshAt 时直接刷出这只，不走 rollSpawn。没有就是空。 */
  respawn?: Respawn;
}

export interface WorldState {
  version: 1;
  locations: Record<LocationId, LocationState>;
}

export type EndReason = 'left' | 'caught' | 'escaped' | 'released' | 'cleared' | 'defeated';

export interface WorldEvent {
  at: number;
  type:
    | 'spawn'
    | 'empty'
    | 'left'
    | 'caught'
    | 'escaped'
    | 'released'
    | 'cleared'
    | 'overflow'
    | 'defeated'
    | 'return'
    | 'moved';
  location: LocationId;
  creatureId?: string;
  /** 滴答姆变成溢出姆时，变身前的精灵编号。 */
  fromCreatureId?: string;
  /** 迷路羊（067）搬走时，搬到的地点（location 是原来的地点）。 */
  toLocation?: LocationId;
}

/** 地点编号，顺序与 src/data/locations.ts 一致。 */
export const LOCATION_IDS = Object.keys(locations) as LocationId[];

/** 遭遇结束后到下一轮刷新的倒计时（毫秒）：在配置的最短和最长之间随机。 */
export function refreshDelay(rng: Rng): number {
  const { min, max } = spawnConfig.refreshIntervalMs;
  return rng.int(min, max);
}

/** 新世界：每个地点的 nextRefreshAt 都是 now，第一次 tick 就会刷一次。 */
export function createWorld(now: number): WorldState {
  const states = {} as Record<LocationId, LocationState>;
  for (const location of LOCATION_IDS) {
    states[location] = { encounter: null, nextRefreshAt: now, empty: false };
  }
  return { version: 1, locations: states };
}

/** 生成一个遭遇：编号、等级、个体差异、闪光（可指定）、出现时间。 */
export function createEncounter(
  creatureId: string,
  location: LocationId,
  now: number,
  rng: Rng,
  opts?: { shiny?: boolean },
): Encounter {
  const creature = findCreature(creatureId);
  const encounter: Encounter = {
    id: makeId(rng),
    creatureId,
    location,
    level: encounterLevel(creature, location, rng),
    traits: rollTraits(rng),
    shiny: opts?.shiny ?? rollShiny(rng),
    createdAt: now,
    attemptsLeft: spawnConfig.attempts,
  };
  // 海森堡虫出场即隐身，后台累计够了再通过 onPageVisible 现身。
  if (creature.special === 'heisenberg') {
    encounter.hidden = true;
    encounter.hiddenAccumMs = 0;
  }
  // 竞态双子（B8）：一次遭遇是两只，先抓哪只由玩家定。
  if (creature.special === 'race-twins') {
    encounter.twins = { left: 2 };
  }
  // 注释幽灵（114）：刚出现时是被注释掉的，要点「取消注释」才恢复。
  if (creature.special === 'commented') {
    encounter.uncommented = false;
  }
  // 弹窗水母（060）：第一次打开遭遇时要先回答权限请求。
  if (creature.special === 'popup') {
    encounter.popupAnswered = false;
  }
  // 回滚鼹鼠（085）：免费次数从 0 开始。
  if (creature.special === 'rollback') {
    encounter.rolledBack = 0;
  }
  // 僵尸进程蟹（077）：新刷的还没回来过（0 次）。
  if (creature.special === 'zombie') {
    encounter.returns = 0;
  }
  // 标签页仓鼠（058）：这是一窝里的第 1 只。
  if (creature.special === 'tab-litter') {
    encounter.litter = 1;
  }
  // 脏读狐（084）：伪装成同地点的其他普通精灵，抓到之前显示的是它。没有可选的就不伪装。
  if (creature.special === 'dirty-read') {
    const disguise = rollDisguise(creature, location, rng);
    if (disguise !== undefined) {
      encounter.disguise = disguise.id;
    }
  }
  return encounter;
}

/**
 * 推进世界到 now。纯函数，不修改入参。每个地点按顺序处理：
 * 1. 有遭遇且已到 60 分钟：遭遇离开，倒计时从到期时刻起算。frozen 指定的地点（正在战斗）跳过这一条（D11）；
 * 2. 没有遭遇且到了刷新时间：刷新一次。每次 tick 每个地点最多刷一次，离线很久回来也只补一次。
 * active 是这次要推进的地点（07 E2，没解锁的区域不刷新）；不传就是全部地点。不在 active 里的地点原样保留。
 */
export function tick(
  world: WorldState,
  now: number,
  rng: Rng,
  frozen?: LocationId | null,
  active?: readonly LocationId[],
): { world: WorldState; events: WorldEvent[] } {
  const events: WorldEvent[] = [];
  const next = {} as Record<LocationId, LocationState>;

  for (const location of LOCATION_IDS) {
    if (active !== undefined && !active.includes(location)) {
      next[location] = world.locations[location];
      continue;
    }
    let state = world.locations[location];

    const encounter = state.encounter;
    if (encounter !== null) {
      const leavesAt = encounter.createdAt + spawnConfig.encounterLifetimeMs;
      // TODO(规则待定): D11 写的是「暂停计时」，这里只做到「战斗中不判超时」：createdAt 不变，
      // 战斗拖过 60 分钟上限后，战斗结束的下一次 tick 就离开。另外，战斗中的滴答姆仍按 30 分钟变身（文档没说要不要停）。
      if (now >= leavesAt && location !== frozen) {
        events.push({ at: leavesAt, type: 'left', location, creatureId: encounter.creatureId });
        state = {
          encounter: null,
          nextRefreshAt: leavesAt + refreshDelay(rng),
          empty: false,
        };
      } else {
        const overflow = evolveTickSlime(encounter, now, rng);
        if (overflow !== null) {
          state = { ...state, encounter: overflow };
          events.push({
            at: now,
            type: 'overflow',
            location,
            creatureId: overflow.creatureId,
            fromCreatureId: encounter.creatureId,
          });
        }
      }
    }

    if (state.encounter === null && now >= state.nextRefreshAt) {
      if (state.respawn !== undefined) {
        // 僵尸进程蟹（077）逃跑后到点回来：同一只（新个体、机会满），不走 rollSpawn，也不看时段。回来的那一刻清掉记录。
        const back = createEncounter(state.respawn.creatureId, location, now, rng);
        state = {
          encounter: { ...back, returns: state.respawn.returns + 1 },
          nextRefreshAt: state.nextRefreshAt,
          empty: false,
        };
        events.push({ at: now, type: 'return', location, creatureId: back.creatureId });
      } else {
        const creatureId = rollSpawn(location, now, rng);
        if (creatureId === null) {
          state = {
            encounter: null,
            nextRefreshAt: now + refreshDelay(rng),
            empty: true,
          };
          events.push({ at: now, type: 'empty', location });
        } else {
          state = {
            encounter: createEncounter(creatureId, location, now, rng),
            nextRefreshAt: state.nextRefreshAt,
            empty: false,
          };
          events.push({ at: now, type: 'spawn', location, creatureId });
        }
      }
    }

    next[location] = state;
  }

  return { world: { ...world, locations: next }, events };
}

/**
 * 滴答姆存在满 30 分钟时原地变成溢出姆：等级按溢出姆重新生成，createdAt 不变。
 * 不是滴答姆、没到时间，或配置里找不到溢出姆时返回 null。
 */
function evolveTickSlime(encounter: Encounter, now: number, rng: Rng): Encounter | null {
  if (findCreature(encounter.creatureId).special !== 'tick-slime') {
    return null;
  }
  if (now - encounter.createdAt < specialConfig.tickSlime.overflowAfterMs) {
    return null;
  }
  const overflow = findCreatureBySpecial('overflow');
  if (overflow === undefined) {
    return null;
  }
  return {
    ...encounter,
    creatureId: overflow.id,
    level: encounterLevel(overflow, encounter.location, rng),
    origin: encounter.creatureId,
  };
}

/**
 * 结束遭遇（抓到、离开、逃跑、放生、清空），该地点开始下一轮倒计时。
 * 僵尸进程蟹（077）机会用完逃跑（escaped）且还能回来的，倒计时改成 returnAfterMs，并记下待回来的那只；
 * 其他结束方式（包括离开、放走、打倒）不回来。没有遭遇时原样返回。
 */
export function endEncounter(
  world: WorldState,
  location: LocationId,
  now: number,
  reason: EndReason,
  rng: Rng,
): { world: WorldState; events: WorldEvent[] } {
  const encounter = world.locations[location].encounter;
  if (encounter === null) {
    return { world, events: [] };
  }
  const respawn = reason === 'escaped' ? zombieRespawnOf(encounter) : null;
  const state: LocationState =
    respawn === null
      ? { encounter: null, nextRefreshAt: now + refreshDelay(rng), empty: false }
      : {
          encounter: null,
          nextRefreshAt: now + specialConfig.zombie.returnAfterMs,
          empty: false,
          respawn,
        };
  return {
    world: withLocation(world, location, state),
    events: [{ at: now, type: reason, location, creatureId: encounter.creatureId }],
  };
}

/**
 * 僵尸进程蟹（077）逃跑后还能不能回来：是僵尸，且已经回来的次数还没到 maxReturns。
 * 能回来就返回待回来的记录（返回次数记在遭遇上）；否则返回 null。
 */
function zombieRespawnOf(encounter: Encounter): Respawn | null {
  if (findCreature(encounter.creatureId).special !== 'zombie') {
    return null;
  }
  const returns = encounter.returns ?? 0;
  if (returns >= specialConfig.zombie.maxReturns) {
    return null;
  }
  return { creatureId: encounter.creatureId, returns };
}

/**
 * 标签页仓鼠（058）抓到一只后，原地再冒出一只：新个体（编号不变，等级、个体差异、闪光重新生成），
 * 机会给满，litter 加一，出现时间用现在。一窝最多 maxLitter 只：已经是最后一只（或不是仓鼠）时返回 null，遭遇照常结束。
 * TODO(规则待定): 文档写的是「新个体」，这里闪光也重新掷（1/1000），没有沿用这一只的闪光；文档没写要不要沿用。
 */
export function nextLitter(encounter: Encounter, now: number, rng: Rng): Encounter | null {
  if (findCreature(encounter.creatureId).special !== 'tab-litter') {
    return null;
  }
  const litter = encounter.litter ?? 1;
  if (litter >= specialConfig.tabLitter.maxLitter) {
    return null;
  }
  return {
    ...createEncounter(encounter.creatureId, encounter.location, now, rng),
    litter: litter + 1,
  };
}

/**
 * 迷路羊（067）直接捕捉没打中、还没逃跑时，要搬去的地点：先看地点上是不是迷路羊，不是就返回 null。
 * 候选是 open（已开放的地点）里除了原地点、当前没有遭遇的，从中随机选一个；没有候选返回 null，留在原地。
 * TODO(规则待定): 文档写的是「当前没有遭遇」，这里顺便排除了还在等回来的僵尸进程蟹（搬进去会把它的回来记录盖掉）。
 */
export function lostSheepTarget(
  world: WorldState,
  from: LocationId,
  open: readonly LocationId[],
  rng: Rng,
): LocationId | null {
  const encounter = world.locations[from].encounter;
  if (encounter === null || findCreature(encounter.creatureId).special !== 'lost-sheep') {
    return null;
  }
  const empty = open.filter(
    (location) =>
      location !== from &&
      world.locations[location].encounter === null &&
      world.locations[location].respawn === undefined,
  );
  return empty.length === 0 ? null : rng.pick(empty);
}

/**
 * 迷路羊（067）搬走：遭遇从 from 搬到 to（to 原来必须没有遭遇）。from 开始下一轮刷新倒计时（now + 随机的刷新间隔）；
 * 遭遇的剩余机会（已经扣过）和出现时间不变，location 改成 to。不修改入参。
 */
export function moveEncounter(
  world: WorldState,
  from: LocationId,
  to: LocationId,
  now: number,
  rng: Rng,
): { world: WorldState; events: WorldEvent[] } {
  const encounter = world.locations[from].encounter;
  if (encounter === null) {
    return { world, events: [] };
  }
  if (world.locations[to].encounter !== null) {
    throw new Error(`${to} 已经有遭遇，不能搬过去`);
  }
  const moved: Encounter = { ...encounter, location: to };
  const left: LocationState = {
    encounter: null,
    nextRefreshAt: now + refreshDelay(rng),
    empty: false,
  };
  const arrived: LocationState = { ...world.locations[to], encounter: moved, empty: false };
  const next = withLocation(withLocation(world, from, left), to, arrived);
  return {
    world: next,
    events: [
      { at: now, type: 'moved', location: from, toLocation: to, creatureId: encounter.creatureId },
    ],
  };
}

/** 用新的遭遇替换该地点的遭遇（捕捉失败后剩余次数变化）。 */
export function replaceEncounter(
  world: WorldState,
  location: LocationId,
  encounter: Encounter,
): WorldState {
  return withLocation(world, location, { ...world.locations[location], encounter });
}

/**
 * 找出编号为 encounterId 的遭遇在哪个地点（C6，S34：协作捕捉的交付单用它结束发起人的遭遇）。
 * 遭遇的 id 就是生成时随机的编号（Encounter.id），不用另写 key。找不到返回 null。
 */
export function locationOfEncounter(world: WorldState, encounterId: string): LocationId | null {
  for (const location of LOCATION_IDS) {
    if (world.locations[location].encounter?.id === encounterId) {
      return location;
    }
  }
  return null;
}

/**
 * 别人的广播（J3，12 文档 2.3）把一只广播喇叭花引到这个地点：地点上没有遭遇时生成一只（新个体，机会满，出现时间用现在，
 * 标记 fromHorn，不会再往外广播）。地点上已经有遭遇、或者有等着回来的僵尸进程蟹时返回 null，什么也不改。
 * TODO(规则待定): 文档只写了「当前没有遭遇」；这里顺便排除了还在等回来的僵尸进程蟹（生成会把它的回来记录盖掉），和迷路羊的规则一致。
 */
export function hornArrival(
  world: WorldState,
  location: LocationId,
  creatureId: string,
  now: number,
  rng: Rng,
): WorldState | null {
  const state = world.locations[location];
  if (state.encounter !== null || state.respawn !== undefined) {
    return null;
  }
  const arrived = createEncounter(creatureId, location, now, rng);
  const encounter: Encounter = { ...arrived, fromHorn: true };
  return withLocation(world, location, { ...state, encounter, empty: false });
}

/** 调试用：直接用指定精灵替换该地点的遭遇，不检查出没。 */
export function forceSpawn(
  world: WorldState,
  location: LocationId,
  creatureId: string,
  now: number,
  rng: Rng,
  opts?: { shiny?: boolean },
): { world: WorldState; events: WorldEvent[] } {
  const encounter = createEncounter(creatureId, location, now, rng, opts);
  const state: LocationState = { ...world.locations[location], encounter, empty: false };
  return {
    world: withLocation(world, location, state),
    events: [{ at: now, type: 'spawn', location, creatureId }],
  };
}

/**
 * 读档后把比当前时间还晚的时间戳拉回来。
 * TODO(规则待定): 文档没写。调试面板把时间拨到未来后刷新页面，游戏时钟回到真实时间，
 * 存档里的未来时间戳会让地点卡住很久。这里把遭遇的出现时间拉到现在，倒计时最多拉到最长的刷新间隔。
 */
export function sanitizeWorld(world: WorldState, now: number): WorldState {
  const cleaned = {} as Record<LocationId, LocationState>;
  for (const location of LOCATION_IDS) {
    const state = world.locations[location];
    const encounter = state.encounter;
    cleaned[location] = {
      ...state,
      encounter:
        encounter !== null && encounter.createdAt > now
          ? { ...encounter, createdAt: now }
          : encounter,
      nextRefreshAt: Math.min(state.nextRefreshAt, now + spawnConfig.refreshIntervalMs.max),
    };
  }
  return { ...world, locations: cleaned };
}

/**
 * 把存档里读出的未知数据还原成 WorldState，结构不对返回 null。
 * 存档里缺的地点（新加的区域，07 E8）补成空的、立即可刷新，不算坏档；不认识的地点直接丢掉。
 */
export function parseWorld(value: unknown): WorldState | null {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.locations)) {
    return null;
  }
  const saved = value.locations;
  const parsed = {} as Record<LocationId, LocationState>;
  for (const location of LOCATION_IDS) {
    const state = saved[location];
    if (state === undefined) {
      parsed[location] = { encounter: null, nextRefreshAt: 0, empty: false };
      continue;
    }
    if (
      !isRecord(state) ||
      typeof state.nextRefreshAt !== 'number' ||
      typeof state.empty !== 'boolean'
    ) {
      return null;
    }
    const { nextRefreshAt, empty } = state;
    const respawn = parseRespawn(state.respawn);
    if (respawn === null) {
      return null;
    }
    // 没有僵尸回来记录（老存档）时不写这个字段
    const withRespawn: Pick<LocationState, 'respawn'> = respawn === undefined ? {} : { respawn };
    if (state.encounter === null) {
      parsed[location] = { encounter: null, nextRefreshAt, empty, ...withRespawn };
    } else if (isEncounter(state.encounter)) {
      parsed[location] = { encounter: state.encounter, nextRefreshAt, empty, ...withRespawn };
    } else {
      return null;
    }
  }
  return { version: 1, locations: parsed };
}

/** 读出的僵尸回来记录：没有这个字段返回 undefined，结构不对返回 null。 */
function parseRespawn(value: unknown): Respawn | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (
    !isRecord(value) ||
    typeof value.creatureId !== 'string' ||
    typeof value.returns !== 'number' ||
    !Number.isInteger(value.returns) ||
    value.returns < 0
  ) {
    return null;
  }
  return { creatureId: value.creatureId, returns: value.returns };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEncounter(value: unknown): value is Encounter {
  if (!isRecord(value) || !isRecord(value.traits)) {
    return false;
  }
  const traits = value.traits;
  return (
    typeof value.id === 'string' &&
    typeof value.creatureId === 'string' &&
    typeof value.location === 'string' &&
    typeof value.level === 'number' &&
    typeof value.shiny === 'boolean' &&
    typeof value.createdAt === 'number' &&
    typeof value.attemptsLeft === 'number' &&
    (value.hidden === undefined || typeof value.hidden === 'boolean') &&
    (value.hiddenAccumMs === undefined || typeof value.hiddenAccumMs === 'number') &&
    (value.hiddenSince === undefined || typeof value.hiddenSince === 'number') &&
    (value.origin === undefined || typeof value.origin === 'string') &&
    (value.twins === undefined || isTwinState(value.twins)) &&
    (value.rolledBack === undefined || typeof value.rolledBack === 'number') &&
    (value.uncommented === undefined || typeof value.uncommented === 'boolean') &&
    (value.popupAnswered === undefined || typeof value.popupAnswered === 'boolean') &&
    (value.returns === undefined || typeof value.returns === 'number') &&
    (value.litter === undefined || typeof value.litter === 'number') &&
    (value.disguise === undefined || typeof value.disguise === 'string') &&
    (value.fromHorn === undefined || typeof value.fromHorn === 'boolean') &&
    typeof traits.indent === 'string' &&
    typeof traits.schedule === 'string' &&
    typeof traits.editor === 'string'
  );
}

/** 竞态双子的状态：left 只能是 1 或 2，firstSchedule 有就必须是合法的作息。 */
function isTwinState(value: unknown): value is TwinState {
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.left === 1 || value.left === 2) &&
    (value.firstSchedule === undefined ||
      value.firstSchedule === 'early' ||
      value.firstSchedule === 'night')
  );
}

function withLocation(world: WorldState, location: LocationId, state: LocationState): WorldState {
  return { ...world, locations: { ...world.locations, [location]: state } };
}
