/**
 * 回合制战斗引擎（B2 规则见 docs/05-v0.2-decisions.md 第 1–3 节；B6a 的状态与被动见 docs/tasks/B6.md）。
 * 纯逻辑：所有函数都不修改入参，随机数只通过传入的 rng 取得，时间只用 startBattle 传入的 now（游戏时钟）。
 */
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import type {
  BaseStats,
  CreatureDef,
  FamilyId,
  Passive,
  SkillDef,
  StageId,
  Status,
  StatusKind,
} from '../data/types';
import type { Rng } from './rng';
import { calcStats, defaultLoadout, expGain, findSkill } from './stats';
import { isWindowActive } from './time';

/** 战斗里的一只精灵。 */
export interface Fighter {
  uid: string | null; // 我方个体的 uid；野生精灵为 null
  creatureId: string;
  /** 界面和日志里显示的名字。缺省取精灵配置里的名字；野生空指针没抓到时由界面传 null，避免文案提前揭晓。 */
  name?: string;
  level: number;
  stats: BaseStats; // calcStats 的结果，stats.hp 是最大体力
  hp: number; // 当前体力，0 表示倒下
  skills: string[]; // 出战技能 id，1–4 个
  participated: boolean; // 是否上过场（算经验用）
  statuses: Status[]; // 挂着的状态（B6a）；换下场后保留，不在场时不倒数
}

export type BattleResult =
  | 'win' // 野生精灵被打倒（D5）
  | 'caught' // 战斗中抓到
  | 'escaped' // 捕捉机会用完，野生精灵逃跑（D4）
  | 'lose' // 我方全部倒下（D6）
  | 'fled' // 玩家逃跑（D8）
  | 'timeout'; // 到回合上限（D10）

export interface BattleState {
  turn: number; // 已经结束的回合数，开始时为 0
  player: Fighter[]; // 我方队伍，按队伍顺序
  active: number; // 我方在场的下标
  wild: Fighter;
  attemptsLeft: number; // 剩余捕捉机会
  needSwitch: boolean; // 我方在场的倒下了、还有能上场的，等玩家选下一只
  result: BattleResult | null; // 不为 null 表示战斗结束
  /** 开战时的游戏时间（毫秒）。按时段触发的效果都按它判断，一场战斗内不变（B6a）。 */
  startedAt: number;
}

export type PlayerAction =
  | { kind: 'skill'; skill: string }
  | { kind: 'switch'; to: number }
  | { kind: 'capture'; hit: boolean } // 时机条的判定由界面做，这里只收结果
  | { kind: 'flee' };

/**
 * 效果结算的时机（B6 总体设计）。被动按 triggerOf 归到其中一个时机上结算。
 * battle-start 在 openBattle 里；enter 是上场时；before-move 是出招前（状态的动不了、技能失效）；
 * after-hit 是命中之后；faint 是倒下时（B6b 的复活）；turn-end 是回合结束时。
 */
export type Trigger = 'battle-start' | 'enter' | 'before-move' | 'after-hit' | 'faint' | 'turn-end';

/** 给界面播动画和写日志用的事件，按发生顺序排列。 */
export type BattleEvent =
  | { type: 'switch'; side: 'player'; to: number }
  | { type: 'capture'; hit: boolean; attemptsLeft: number }
  | {
      type: 'move';
      side: 'player' | 'wild';
      skill: string;
      hit: boolean;
      damage: number;
      crit: boolean;
      effectiveness: number;
      healed: number;
    }
  /**
   * 状态、被动等效果（B6a）。text 是给日志用的完整句子（不带 `> `）。
   * side 是受影响的精灵所在的一方：伤害、回复都飘在这一侧；没有数字时只写日志。
   */
  | { type: 'effect'; side: 'player' | 'wild'; text: string; damage?: number; healed?: number }
  | { type: 'faint'; side: 'player' | 'wild' }
  | { type: 'end'; result: BattleResult };

/** 队伍里的一只我方精灵。stage 决定属性倍率（B5，D34）。 */
export interface TeamMember {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  skills: string[];
}

type Side = 'player' | 'wild';
type MoveEvent = Extract<BattleEvent, { type: 'move' }>;

const SIDES: readonly Side[] = ['player', 'wild'];

const creatureById = new Map<string, CreatureDef>(
  creatures.map((c): [string, CreatureDef] => [c.id, c]),
);

function creatureDefOf(creatureId: string): CreatureDef {
  const def = creatureById.get(creatureId);
  if (!def) throw new Error(`找不到精灵 ${creatureId}`);
  return def;
}

function familyOf(creatureId: string): FamilyId {
  return creatureDefOf(creatureId).family;
}

/**
 * 每种被动在哪个时机结算。null 表示它不走时机：时段攻击倍率在出招时直接算，
 * 挂状态时的免疫和反弹在 applyStatus 里查。Record 要求写全，B6b 加了被动这里会提示。
 */
const triggerOf: Record<Passive['kind'], Trigger | null> = {
  'nullify-on-hit': 'after-hit',
  'enter-slow-all': 'enter',
  'enter-chaos': 'enter',
  'time-heal-team': 'turn-end',
  'time-atk': null,
  'reflect-status': null,
  'team-immune': null,
};

/** 状态在日志里的说法（「便利贴雀 被粘住了，速度下降」）。 */
const STATUS_PHRASE: Record<StatusKind, string> = {
  slow: '速度下降',
  stun: '动不了',
  nullify: '技能失效',
};

/**
 * 族群克制倍率：攻击技能族群 → 防守方精灵族群。通用技能（family 为 null）恒为 1。
 * strongAgainst[攻击族群] 是防守族群 → 克制（strong）；反过来 → 被克制（weak）；其余（含同族群）为 1。
 */
export function effectivenessOf(skillId: string, defenderCreatureId: string): number {
  const { family } = findSkill(skillId);
  if (family === null) return 1;
  const defender = familyOf(defenderCreatureId);
  const { strongAgainst, effectiveness } = battleConfig;
  if (strongAgainst[family] === defender) return effectiveness.strong;
  if (strongAgainst[defender] === family) return effectiveness.weak;
  return 1;
}

/** 伤害公式里还没乘克制、随机、暴击的部分：floor(floor(2 × L / 5 + 2) × 威力 × 攻击 / 防御) / 50 + 2。 */
function baseDamage(attacker: Fighter, defender: Fighter, power: number): number {
  const levelFactor = Math.floor((2 * attacker.level) / 5 + 2);
  const scaled = Math.floor((levelFactor * power * attacker.stats.atk) / defender.stats.def);
  return scaled / 50 + 2;
}

/** 只有 heal 效果、不造成伤害的技能（如摸鱼）。 */
function isHealOnly(skill: SkillDef): boolean {
  const effects = skill.effects ?? [];
  return skill.power === 0 && effects.length > 0 && effects.every((e) => e.kind === 'heal');
}

/**
 * 一次出招的结果。
 * - 先按 accuracy 判定命中（rng.chance(accuracy / 100)），没中则 damage 0，效果也不生效（D47，这回合白打）。
 * - power 为 0 的技能不造成伤害，只结算效果。
 * - 伤害 = floor( (floor(floor(2 × L / 5 + 2) × power × 攻击 / 防御) / 50 + 2) × 克制 × 随机 × 暴击 )，至少 1。
 *   随机取 battleConfig.damageRandom 区间内均匀分布；暴击概率 critChance，倍率 critMultiplier。
 * - spare：伤害最多到让对方剩 1 点体力（对方只剩 1 点时伤害为 0）。
 * - drain：回复 floor(伤害 × ratio)，伤害 > 0 时至少回复 1。
 * - heal：回复 floor(最大体力 × ratio)。
 * - 回复不超过最大体力，healed 记实际回复量。
 *
 * event.damage 是对方实际少掉的体力（不超过它剩下的体力）。
 * event.side 由攻击方的 uid 决定：uid 为 null 即野生精灵。
 * 随机数的取用顺序：命中 → 浮动 → 暴击。状态效果的掷骰在 strike 里，排在这之后。
 */
export function useSkill(
  attacker: Fighter,
  defender: Fighter,
  skillId: string,
  rng: Rng,
): { attacker: Fighter; defender: Fighter; event: MoveEvent } {
  const skill = findSkill(skillId);
  const effects = skill.effects ?? [];
  const effectiveness = effectivenessOf(skillId, defender.creatureId);
  const hit = rng.chance(skill.accuracy / 100);

  let damage = 0;
  let crit = false;
  let healed = 0;
  let attackerHp = attacker.hp;
  let defenderHp = defender.hp;

  if (hit) {
    if (skill.power > 0) {
      const [min, max] = battleConfig.damageRandom;
      const roll = min + (max - min) * rng.next();
      const critRoll = rng.chance(battleConfig.critChance);
      const multiplier = critRoll ? battleConfig.critMultiplier : 1;
      let dealt = Math.max(
        1,
        Math.floor(baseDamage(attacker, defender, skill.power) * effectiveness * roll * multiplier),
      );
      if (effects.some((e) => e.kind === 'spare')) {
        dealt = Math.min(dealt, Math.max(0, defender.hp - 1));
      }
      // TODO(规则待定): 伤害不超过对方剩下的体力，打倒时超出的部分不算（event.damage 和吸血都按这个算）；文档只写了公式
      dealt = Math.min(dealt, defender.hp);
      damage = dealt;
      crit = critRoll && dealt > 0;
      defenderHp = defender.hp - dealt;
    }

    const maxHp = attacker.stats.hp;
    const recover = (amount: number): void => {
      const after = Math.min(maxHp, attackerHp + amount);
      healed += after - attackerHp;
      attackerHp = after;
    };
    for (const effect of effects) {
      if (effect.kind === 'drain' && damage > 0) {
        recover(Math.max(1, Math.floor(damage * effect.ratio)));
      } else if (effect.kind === 'heal') {
        recover(Math.floor(maxHp * effect.ratio));
      }
    }
  }

  return {
    attacker: { ...attacker, hp: attackerHp },
    defender: { ...defender, hp: defenderHp },
    event: {
      type: 'move',
      side: attacker.uid === null ? 'wild' : 'player',
      skill: skillId,
      hit,
      damage,
      crit,
      effectiveness,
      healed,
    },
  };
}

/**
 * 野生精灵选技能：在它的技能里随机挑；体力满时不选只有 heal 的技能（如果只剩这种就照常选）。
 */
export function chooseWildSkill(wild: Fighter, rng: Rng): string {
  if (wild.skills.length === 0) throw new Error(`野生精灵 ${wild.creatureId} 没有可用的技能`);
  // D51：体力还在一半以上就不回血，免得野生精灵一受伤就摸鱼、把战斗拖长
  const healthy = wild.hp >= wild.stats.hp * battleConfig.wildHealBelow;
  const usable = healthy ? wild.skills.filter((id) => !isHealOnly(findSkill(id))) : wild.skills;
  return rng.pick(usable.length > 0 ? usable : wild.skills);
}

/** 按队伍顺序取值的数组替换，不修改原数组。 */
function replaceAt<T>(list: readonly T[], index: number, item: T): T[] {
  return list.map((x, i) => (i === index ? item : x));
}

/** 一方在场的精灵。 */
function fighterOn(state: BattleState, side: Side): Fighter {
  return side === 'wild' ? state.wild : state.player[state.active];
}

/** 一方的全部成员（我方含替补，野生只有它自己）。 */
function teamOf(state: BattleState, side: Side): Fighter[] {
  return side === 'wild' ? [state.wild] : state.player;
}

/** 把一只精灵的新状态写回战斗状态，不修改原状态。 */
function withFighter(state: BattleState, side: Side, fighter: Fighter): BattleState {
  if (side === 'wild') return { ...state, wild: fighter };
  return { ...state, player: replaceAt(state.player, state.active, fighter) };
}

/** 检查出战技能：1 到 loadoutSize 个，且都是已知技能（D17）。 */
function checkSkills(creatureId: string, skills: string[]): void {
  if (skills.length < 1 || skills.length > battleConfig.loadoutSize) {
    throw new RangeError(
      `${creatureId} 的出战技能需要 1–${battleConfig.loadoutSize} 个，收到 ${skills.length} 个`,
    );
  }
  for (const id of skills) findSkill(id); // 找不到会抛错
}

/** 被动：精灵配置上的 passives（没有则为空）。 */
function passivesOf(fighter: Fighter): Passive[] {
  return creatureDefOf(fighter.creatureId).passives ?? [];
}

function hasPassive(fighter: Fighter, kind: Passive['kind']): boolean {
  return passivesOf(fighter).some((p) => p.kind === kind);
}

/** 在某个时机结算的被动。 */
function passivesAt(fighter: Fighter, trigger: Trigger): Passive[] {
  return passivesOf(fighter).filter((p) => triggerOf[p.kind] === trigger);
}

/** 日志里用的名字。 */
function nameOf(fighter: Fighter): string {
  return fighter.name ?? creatureDefOf(fighter.creatureId).name;
}

function hasStatus(fighter: Fighter, kind: StatusKind): boolean {
  return fighter.statuses.some((s) => s.kind === kind);
}

function withoutStatus(statuses: Status[], kind: StatusKind): Status[] {
  return statuses.filter((s) => s.kind !== kind);
}

/**
 * 挂上一个状态：同种不叠加，只把回合数重置为较大的那个（B6.md 第 2 节）。
 * 总是产生新的 Status 对象：本回合挂上 / 刷新的状态不会在本回合结束时倒数（见 tickStatuses）。
 */
function gainStatus(statuses: Status[], status: Status): Status[] {
  const current = statuses.find((s) => s.kind === status.kind);
  if (current === undefined) return [...statuses, { kind: status.kind, turns: status.turns }];
  const turns = Math.max(current.turns, status.turns);
  return statuses.map((s) => (s === current ? { kind: s.kind, turns } : s));
}

/** 减速后的速度（比先后手时用）。 */
function effectiveSpeed(fighter: Fighter): number {
  return hasStatus(fighter, 'slow')
    ? fighter.stats.spd * battleConfig.mechanics.slowMultiplier
    : fighter.stats.spd;
}

/** 出招时的攻击：时段窗口内生效的 time-atk（029）按倍率放大，窗口按开战时间判断。 */
function attackOf(fighter: Fighter, now: number): number {
  const multiplier = passivesOf(fighter).reduce(
    (product, p) =>
      p.kind === 'time-atk' && isWindowActive(p.window, now) ? product * p.multiplier : product,
    1,
  );
  return Math.floor(fighter.stats.atk * multiplier);
}

/** 这一方的队伍里有没有倒下的 team-immune（034）：有就整队免疫状态。 */
function teamIsImmune(state: BattleState, side: Side): boolean {
  return teamOf(state, side).some((f) => f.hp > 0 && hasPassive(f, 'team-immune'));
}

/** 写一条效果事件。 */
function say(events: BattleEvent[], side: Side, text: string): void {
  events.push({ type: 'effect', side, text });
}

/**
 * 开始战斗：我方体力全满（D7），第一只在场并标记 participated；野生精灵带 defaultLoadout（D18）。
 * attemptsLeft 是整场战斗共享的捕捉机会（D4）。now 是开战时的游戏时间（B6a），按时段触发的效果都用它判断。
 * 这里不结算上场效果（需要随机数）：界面在它之后调用 openBattle。
 */
export function startBattle(
  team: TeamMember[],
  wild: { creatureId: string; level: number; name?: string },
  attemptsLeft: number,
  now: number,
): BattleState {
  if (team.length === 0) throw new RangeError('队伍为空，不能开始战斗');
  const player = team.map((member, index): Fighter => {
    checkSkills(member.creatureId, member.skills);
    const stats = calcStats(member.creatureId, member.level, member.stage);
    return {
      uid: member.uid,
      creatureId: member.creatureId,
      level: member.level,
      stats,
      hp: stats.hp,
      skills: [...member.skills],
      participated: index === 0,
      statuses: [],
    };
  });
  const wildStats = calcStats(wild.creatureId, wild.level);
  return {
    turn: 0,
    player,
    active: 0,
    wild: {
      uid: null,
      creatureId: wild.creatureId,
      name: wild.name,
      level: wild.level,
      stats: wildStats,
      hp: wildStats.hp,
      skills: defaultLoadout(wild.creatureId, wild.level),
      participated: false,
      statuses: [],
    },
    attemptsLeft,
    needSwitch: false,
    result: null,
    startedAt: now,
  };
}

/** 让我方的第 to 只上场：必须存在、活着、且不是当前在场的。 */
function enter(state: BattleState, to: number, events: BattleEvent[]): BattleState {
  const target: Fighter | undefined = state.player[to];
  if (target === undefined) throw new RangeError(`队伍里没有第 ${to} 只精灵`);
  if (target.hp <= 0) throw new RangeError(`第 ${to} 只精灵已经倒下，不能上场`);
  if (to === state.active) throw new RangeError(`第 ${to} 只精灵已经在场上`);
  events.push({ type: 'switch', side: 'player', to });
  return {
    ...state,
    active: to,
    player: replaceAt(state.player, to, { ...target, participated: true }),
  };
}

/** 倒下处理（D5、D6）：野生倒下即胜利；我方在场倒下，有后备就等玩家选人，否则全灭。 */
function onFaint(state: BattleState, side: Side): BattleState {
  if (side === 'wild') return { ...state, result: 'win', needSwitch: false };
  const hasBackup = state.player.some((f, i) => i !== state.active && f.hp > 0);
  return hasBackup
    ? { ...state, needSwitch: true }
    : { ...state, result: 'lose', needSwitch: false };
}

/**
 * 挂状态（B6a 第 2 节）：
 * 1. 目标一方的队伍里有没倒下的 team-immune（034）→ 免疫，文案「{名} 免疫了」。
 * 2. 目标自己有 reflect-status（032）→ 文案「{名} 把效果弹了回去」，状态改挂到施加者一方的在场精灵身上（只弹一次）；
 *    施加者一方免疫就作罢。
 * 3. 都不是 → 挂上，文案 describe(名字)。目标已经倒下时什么都不做。
 */
function applyStatus(
  state: BattleState,
  target: Side,
  status: Status,
  source: Side,
  describe: (name: string) => string,
  events: BattleEvent[],
): BattleState {
  const fighter = fighterOn(state, target);
  if (fighter.hp <= 0) return state;
  if (teamIsImmune(state, target)) {
    say(events, target, `${nameOf(fighter)} 免疫了`);
    return state;
  }
  if (hasPassive(fighter, 'reflect-status')) {
    // TODO(规则待定): 反弹给施加者一方的在场精灵。施加者和目标是同一方时（只可能是 003 挂给自己一方的 032），等于挂回目标自己。
    say(events, target, `${nameOf(fighter)} 把效果弹了回去`);
    const applier = fighterOn(state, source);
    if (applier.hp <= 0) return state;
    if (teamIsImmune(state, source)) {
      say(events, source, `${nameOf(applier)} 免疫了`);
      return state;
    }
    return setStatus(state, source, status, describe, events);
  }
  return setStatus(state, target, status, describe, events);
}

/** 直接挂上（不再检查免疫和反弹）。 */
function setStatus(
  state: BattleState,
  side: Side,
  status: Status,
  describe: (name: string) => string,
  events: BattleEvent[],
): BattleState {
  const fighter = fighterOn(state, side);
  if (fighter.hp <= 0) return state;
  say(events, side, describe(nameOf(fighter)));
  return withFighter(state, side, { ...fighter, statuses: gainStatus(fighter.statuses, status) });
}

/**
 * 命中之后（after-hit）：
 * - 技能自带的状态效果（如「粘住」「卡纸」）按 chance 掷骰；
 * - 攻击方的 nullify-on-hit（002）在命中造成伤害时掷骰，给对方挂「技能失效」。
 * 只在对方还活着时调用。
 */
function afterHit(
  state: BattleState,
  from: Side,
  skillId: string,
  damage: number,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const to: Side = from === 'wild' ? 'player' : 'wild';
  const skill = findSkill(skillId);
  let next = state;
  for (const effect of skill.effects ?? []) {
    if (effect.kind !== 'status') continue;
    if (rng.chance(effect.chance)) {
      next = applyStatus(
        next,
        to,
        { kind: effect.status, turns: effect.turns },
        from,
        (name) => `${name} 被${skill.name}了，${STATUS_PHRASE[effect.status]}`,
        events,
      );
    }
  }
  for (const passive of passivesAt(fighterOn(next, from), 'after-hit')) {
    if (passive.kind === 'nullify-on-hit' && damage > 0 && rng.chance(passive.chance)) {
      next = applyStatus(
        next,
        to,
        { kind: 'nullify', turns: battleConfig.mechanics.nullifyTurns },
        from,
        (name) => `${name} 被打乱了，${STATUS_PHRASE.nullify}`,
        events,
      );
    }
  }
  return next;
}

/**
 * 出招（B6a 的 before-move 也在这里）：
 * 1. 挂着 stun：这次动不了，stun 用掉即移除，不做别的。
 * 2. 挂着 nullify：这次技能失效，不判定命中、不造成伤害，nullify 用掉即移除。
 * 3. 否则按技能结算（时段攻击倍率 29 在这里乘进去），倒下则走 onFaint；没倒下再结算命中之后的效果。
 *
 * 随机数顺序：useSkill（命中 → 浮动 → 暴击）→ 技能的状态效果（每个一次）→ 002 的概率（仅命中造成伤害时）。
 */
function strike(
  state: BattleState,
  from: Side,
  skillId: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const attacker = fighterOn(state, from);
  // TODO(规则待定): 动不了（stun）和技能失效（nullify）都是用掉即移除、不看 turns；两个都挂着时先判动不了。
  if (hasStatus(attacker, 'stun')) {
    say(events, from, `${nameOf(attacker)} 动不了`);
    return withFighter(state, from, {
      ...attacker,
      statuses: withoutStatus(attacker.statuses, 'stun'),
    });
  }
  if (hasStatus(attacker, 'nullify')) {
    say(events, from, `${nameOf(attacker)} 的技能失效了`);
    return withFighter(state, from, {
      ...attacker,
      statuses: withoutStatus(attacker.statuses, 'nullify'),
    });
  }

  const defenderSide: Side = from === 'wild' ? 'player' : 'wild';
  const defender = fighterOn(state, defenderSide);
  const boosted: Fighter = {
    ...attacker,
    stats: { ...attacker.stats, atk: attackOf(attacker, state.startedAt) },
  };
  const outcome = useSkill(boosted, defender, skillId, rng);
  events.push(outcome.event);
  const next = withFighter(
    withFighter(state, from, { ...attacker, hp: outcome.attacker.hp }),
    defenderSide,
    outcome.defender,
  );
  if (outcome.defender.hp <= 0) {
    events.push({ type: 'faint', side: defenderSide });
    return onFaint(next, defenderSide);
  }
  return outcome.event.hit
    ? afterHit(next, from, skillId, outcome.event.damage, rng, events)
    : next;
}

/**
 * 双方都出技能：速度高的先出手，速度相同由 rng 决定（D3）。
 * 先手把对方打倒后，对方这回合不再出手。
 * 野生精灵的技能在回合开始时选定，再决定先后。速度按减速（slow）后的值比较。
 */
function exchangeBlows(
  state: BattleState,
  playerSkill: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const wildSkill = chooseWildSkill(state.wild, rng);
  const mySpd = effectiveSpeed(state.player[state.active]);
  const foeSpd = effectiveSpeed(state.wild);
  const playerFirst = mySpd === foeSpd ? rng.chance(0.5) : mySpd > foeSpd;
  const order: Side[] = playerFirst ? ['player', 'wild'] : ['wild', 'player'];
  const skillOf = (side: Side): string => (side === 'player' ? playerSkill : wildSkill);

  let next = strike(state, order[0], skillOf(order[0]), rng, events);
  if (next.wild.hp > 0 && next.player[next.active].hp > 0) {
    next = strike(next, order[1], skillOf(order[1]), rng, events);
  }
  return next;
}

/** 上场（enter 时机，B6a）：side 一方刚上场的精灵，它的 enter 被动依次结算。 */
function fireEnter(state: BattleState, side: Side, rng: Rng, events: BattleEvent[]): BattleState {
  let next = state;
  const holder = fighterOn(next, side);
  if (holder.hp <= 0) return next; // 已经倒下的不算上场
  for (const passive of passivesAt(holder, 'enter')) {
    if (passive.kind === 'enter-slow-all') {
      // 003：双方在场的精灵都挂 slow（玩家在前，野生在后）
      say(events, side, `${nameOf(holder)} 拉响了警报`);
      for (const target of SIDES) {
        next = applyStatus(
          next,
          target,
          { kind: 'slow', turns: passive.turns },
          side,
          (name) => `${name} 被警报吓到了，${STATUS_PHRASE.slow}`,
          events,
        );
      }
    } else if (passive.kind === 'enter-chaos') {
      // 033：双方各掷一次 [min, max] × 最大体力（玩家在前，野生在后），至少 1 点
      // TODO(规则待定): 随机伤害取整后至少 1 点，文档只写了「随机造成伤害」。
      for (const target of SIDES) {
        const victim = fighterOn(next, target);
        if (victim.hp <= 0) continue;
        const roll = passive.min + (passive.max - passive.min) * rng.next();
        const dealt = Math.min(victim.hp, Math.max(1, Math.floor(victim.stats.hp * roll)));
        next = withFighter(next, target, { ...victim, hp: victim.hp - dealt });
        const text =
          target === side
            ? `${nameOf(victim)} 自己被波及，受到 ${dealt} 点伤害`
            : `${nameOf(victim)} 被${nameOf(holder)}波及，受到 ${dealt} 点伤害`;
        events.push({ type: 'effect', side: target, text, damage: dealt });
      }
    }
  }
  return next;
}

/**
 * 倒下判断（上场效果之后、回合外统一用）：野生先判，打倒它就是胜利，优先于我方全灭；
 * 再判我方在场的，有后备就等玩家选人，否则全灭。两边都可能倒下。
 */
function settleFaints(state: BattleState, events: BattleEvent[]): BattleState {
  let next = state;
  if (next.wild.hp <= 0) {
    events.push({ type: 'faint', side: 'wild' });
    next = onFaint(next, 'wild');
  }
  if (next.player[next.active].hp <= 0) {
    events.push({ type: 'faint', side: 'player' });
    if (next.result === null) next = onFaint(next, 'player');
  }
  return next;
}

/** 换上第 to 只：switch 事件、上场效果、倒下判断（上场效果可能直接把它打倒）。 */
function switchIn(state: BattleState, to: number, rng: Rng, events: BattleEvent[]): BattleState {
  const entered = enter(state, to, events);
  return settleFaints(fireEnter(entered, 'player', rng, events), events);
}

/** 战斗在这一步结束了，就补上 end 事件（resolveTurn 自己会在回合结尾写）。 */
function endEvent(state: BattleState, events: BattleEvent[]): BattleEvent[] {
  if (state.result !== null) events.push({ type: 'end', result: state.result });
  return events;
}

/** 全队回复：没倒下的各回 最大体力 × ratio，不超过最大体力。事件只带在场那只的回复量（界面只飘它的数字）。 */
function healTeam(
  state: BattleState,
  side: Side,
  holder: string,
  ratio: number,
  events: BattleEvent[],
): BattleState {
  let next = state;
  let healedAny = false;
  let shown = 0;
  const count = teamOf(state, side).length;
  for (let i = 0; i < count; i++) {
    const member = side === 'wild' ? next.wild : next.player[i];
    if (member.hp <= 0) continue;
    const amount = Math.min(member.stats.hp - member.hp, Math.floor(member.stats.hp * ratio));
    if (amount <= 0) continue;
    const healed: Fighter = { ...member, hp: member.hp + amount };
    next =
      side === 'wild'
        ? { ...next, wild: healed }
        : { ...next, player: replaceAt(next.player, i, healed) };
    healedAny = true;
    if (side === 'wild' || i === next.active) shown = amount;
  }
  if (healedAny) {
    const text = `${holder} 让全队回复了体力`;
    events.push(
      shown > 0 ? { type: 'effect', side, text, healed: shown } : { type: 'effect', side, text },
    );
  }
  return next;
}

/**
 * 回合结束（turn-end）：先 028 的全队回复（窗口内，持有者没倒下），再状态倒数。
 * 持有者需要没倒下才生效（同 034 的规则）。
 */
function endOfTurn(
  state: BattleState,
  before: ReadonlySet<Status>,
  events: BattleEvent[],
): BattleState {
  let next = state;
  for (const side of SIDES) {
    for (const holder of teamOf(state, side)) {
      if (holder.hp <= 0) continue;
      for (const passive of passivesAt(holder, 'turn-end')) {
        if (passive.kind === 'time-heal-team' && isWindowActive(passive.window, state.startedAt)) {
          // TODO(规则待定): 文档只写「己方全队」，持有者在替补席时是否生效未定；这里按 034 的写法，只要没倒下就生效。
          next = healTeam(next, side, nameOf(holder), passive.ratio, events);
        }
      }
    }
  }
  return tickStatuses(next, before);
}

/** 回合开始时已经挂着的状态（按对象记）。 */
function statusesOf(state: BattleState): Set<Status> {
  return new Set([...state.player.flatMap((f) => f.statuses), ...state.wild.statuses]);
}

/**
 * 状态倒数：只有在场的精灵才倒数；每回合结束 −1，到 0 移除。
 * 本回合新挂上或刷新的（不在 before 里）这回合不倒数，从下一个回合结束才开始数，
 * 这样「粘住」挂上的 3 回合就是之后的 3 个回合，「卡纸」挂在对方已经出过招的回合里，也能拦住它的下一招。
 * TODO(规则待定): 文档只写了「每回合结束 −1」，没写本回合挂上的算不算这一回合；这里按上面的做法先实现。
 */
function tickStatuses(state: BattleState, before: ReadonlySet<Status>): BattleState {
  const tick = (fighter: Fighter): Fighter => ({
    ...fighter,
    statuses: fighter.statuses.flatMap((s) => {
      if (!before.has(s)) return [s];
      return s.turns > 1 ? [{ kind: s.kind, turns: s.turns - 1 }] : [];
    }),
  });
  return {
    ...state,
    player: state.player.map((f, i) => (i === state.active ? tick(f) : f)),
    wild: tick(state.wild),
  };
}

/**
 * 开战（B6a）：startBattle 之后、第一回合之前调用一次。结算双方在场精灵的上场效果（003 减速、033 随机伤害），
 * 返回事件让界面先播出来。玩家的精灵先结算，野生在后；倒下统一判断。
 */
export function openBattle(
  state: BattleState,
  rng: Rng,
): { state: BattleState; events: BattleEvent[] } {
  if (state.result !== null) return { state, events: [] };
  const events: BattleEvent[] = [];
  // TODO(规则待定): 开战时玩家在场精灵的上场效果先结算、野生在后；文档没写先后。
  let next = fireEnter(state, 'player', rng, events);
  next = fireEnter(next, 'wild', rng, events);
  next = settleFaints(next, events);
  return { state: next, events: endEvent(next, events) };
}

/**
 * 结算一个回合（D2、D3）：
 * 1. 玩家的 switch / capture / flee 先结算：
 *    - switch：换到 to（必须活着且不是当前在场的），标记 participated，然后结算它的上场效果。
 *    - capture：attemptsLeft − 1；hit 为 true → result 'caught'；没中且机会用完 → 'escaped'。
 *    - flee：result 'fled'。
 * 2. 战斗没结束、没有等待选人时，野生精灵出手；如果玩家这回合用的是技能，双方按速度先后出手，速度相同 rng 决定。
 *    先出手的一方把对方打倒后，对方这回合不再出手。
 * 3. 倒下处理：野生倒下 → 'win'；我方在场倒下 → 还有活着的就 needSwitch = true，否则 'lose'。
 * 4. 回合结束（战斗没结束时）：028 的全队回复，状态倒数。
 * 5. turn + 1；turn 到 battleConfig.maxTurns 且还没结束 → 'timeout'。
 * 战斗已结束或 needSwitch 为 true 时调用，抛错。
 */
export function resolveTurn(
  state: BattleState,
  action: PlayerAction,
  rng: Rng,
): { state: BattleState; events: BattleEvent[] } {
  if (state.result !== null) throw new Error('战斗已经结束，不能再出招');
  if (state.needSwitch) throw new Error('需要先用 chooseNext 选择下一只上场');

  const events: BattleEvent[] = [];
  const before = statusesOf(state);
  let next = state;
  let playerSkill: string | null = null;

  switch (action.kind) {
    case 'skill': {
      const me = next.player[next.active];
      if (!me.skills.includes(action.skill)) {
        throw new RangeError(`${me.creatureId} 没有技能 ${action.skill}`);
      }
      playerSkill = action.skill;
      break;
    }
    case 'switch':
      next = switchIn(next, action.to, rng, events);
      break;
    case 'capture': {
      if (next.attemptsLeft <= 0) throw new Error('没有剩余的捕捉机会');
      const attemptsLeft = next.attemptsLeft - 1;
      events.push({ type: 'capture', hit: action.hit, attemptsLeft });
      next = { ...next, attemptsLeft };
      if (action.hit) {
        next = { ...next, result: 'caught' };
      } else if (attemptsLeft === 0) {
        next = { ...next, result: 'escaped' };
      }
      break;
    }
    case 'flee':
      next = { ...next, result: 'fled' };
      break;
  }

  if (next.result === null && !next.needSwitch) {
    if (playerSkill !== null) {
      next = exchangeBlows(next, playerSkill, rng, events);
    } else {
      // 换人或没抓到：只有野生精灵出手，打的是此刻在场的那只
      next = strike(next, 'wild', chooseWildSkill(next.wild, rng), rng, events);
    }
  }

  if (next.result === null) {
    next = endOfTurn(next, before, events);
  }
  next = { ...next, turn: next.turn + 1 };
  if (next.result === null && next.turn >= battleConfig.maxTurns) {
    next = { ...next, result: 'timeout', needSwitch: false };
  }
  if (next.result !== null) events.push({ type: 'end', result: next.result });
  return { state: next, events };
}

/**
 * needSwitch 时选下一只上场：不占回合，野生精灵不出手（D2）。
 * 新上场的精灵会结算它的上场效果（B6a），可能直接把它打倒（于是还要再选）或者打倒野生精灵（于是胜利）。
 */
export function chooseNext(
  state: BattleState,
  to: number,
  rng: Rng,
): { state: BattleState; events: BattleEvent[] } {
  if (state.result !== null) throw new Error('战斗已经结束');
  if (!state.needSwitch) throw new Error('现在不需要选择上场的精灵');
  const events: BattleEvent[] = [];
  const next = switchIn({ ...state, needSwitch: false }, to, rng, events);
  return { state: next, events: endEvent(next, events) };
}

/** 战斗中捕捉的判定区宽度（01 文档 3.2）：base × (2 − 野生剩余体力比例)，最大 1。 */
export function captureZoneWidth(baseWidth: number, state: BattleState): number {
  const remaining = state.wild.hp / state.wild.stats.hp;
  return Math.min(1, baseWidth * (2 - remaining));
}

/**
 * 战斗奖励（D19）：结果为 win 或 caught 时，每只 participated 且没倒下的我方精灵拿 expGain 的全额经验；
 * 其他结果返回空数组。
 */
export function battleRewards(state: BattleState): { uid: string; exp: number }[] {
  if (state.result !== 'win' && state.result !== 'caught') return [];
  const exp = expGain(state.wild.creatureId, state.wild.level);
  const rewards: { uid: string; exp: number }[] = [];
  for (const fighter of state.player) {
    if (fighter.uid !== null && fighter.participated && fighter.hp > 0) {
      rewards.push({ uid: fighter.uid, exp });
    }
  }
  return rewards;
}
