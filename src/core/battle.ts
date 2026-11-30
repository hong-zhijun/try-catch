/**
 * 回合制战斗引擎（B2 规则见 docs/05-v0.2-decisions.md 第 1–3 节；B6a、B6b 的状态与被动见 docs/tasks/B6.md；
 * B8 的个体差异、竞态双子见 docs/05-v0.2-decisions.md 第 8 节和 docs/tasks/B8.md）。
 * 纯逻辑：所有函数都不修改入参，随机数只通过传入的 rng 取得，时间只用 startBattle 传入的 now（游戏时钟）。
 */
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import { families } from '../data/families';
import { spawnConfig } from '../data/spawn-config';
import type { Schedule } from '../data/traits';
import { scheduleLabels, traitConfig } from '../data/traits';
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
import { captureZoneFactor } from './catch-block';
import type { Traits } from './individual';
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
  /** 个体差异（B8）：缩进和作息影响属性，编辑器影响出战技能；抓到野生精灵时要用它建个体。 */
  traits: Traits;
  stats: BaseStats; // calcStats 的结果，stats.hp 是最大体力（007 会让它变大）
  hp: number; // 当前体力，0 表示倒下
  skills: string[]; // 出战技能 id，1–4 个
  participated: boolean; // 是否上过场（算经验用）
  statuses: Status[]; // 挂着的状态（B6a）；换下场后保留，不在场时不倒数
  /** 这一场的族群（B6b）：一般是精灵配置的族群；有 random-family 的在 startBattle 里随机。别人打它时的克制按它算。 */
  family: FamilyId;
  /** 分身「小豆子」的体力（B6b），0 表示没有。有分身时对本体的伤害先扣它，扣光为止。 */
  decoyHp: number;
  /** 上一回合用的技能（B6b，借用检查用）。这回合没出招则为 null；换下场清空。 */
  lastSkill: string | null;
  /** 连续出招的回合数（B6b，027 用）。这回合没出招则清零；换下场清空。 */
  actedStreak: number;
  /** 记下了还没结算的技能（B6b，031 用），按记下的先后排列。 */
  delayed: DelayedSkill[];
}

/**
 * 野生方的一只（B8）：开战参数。startBattle 的野生参数是 1–3 只，第一只先上场。
 * C3（PvP）：stage 缺省 alpha；skills 缺省 defaultLoadout；uid 缺省 null（野生）。PvP 的防守方带 uid，
 * 它的出招仍按野生方一侧结算（事件的 side 由 attack 按出招的一方决定，不看 uid）。
 */
export interface WildSpec {
  creatureId: string;
  level: number;
  traits: Traits;
  name?: string;
  stage?: StageId;
  skills?: string[];
  uid?: string;
}

/**
 * 野生方一只精灵的结局（B8）：打倒（captured 为 false）或抓到（true）。
 * 战斗结束时按它们累计经验（battleRewards）；抓到的那只的 traits 用来建个体。
 */
export interface WildRecord {
  creatureId: string;
  level: number;
  traits: Traits;
  captured: boolean;
}

/** 记下、等下一回合结束时再结算的技能（031）。turn 是记下它时的回合序号（BattleState.turn）。 */
export interface DelayedSkill {
  skill: string;
  turn: number;
}

/** 拖会（B6b，D39）：每回合结束时双方在场精灵各掉 最大体力 × ratio；turnsLeft 减到 0 时结束。 */
export interface FieldDrain {
  kind: 'drain';
  turnsLeft: number;
  ratio: number;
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
  wild: Fighter; // 野生方在场的那只
  /** 野生方的替补（B8，竞态双子的第二只）：还没上场的，在场的倒下或被抓到时，第一只活着的替补上场。 */
  wildBench: Fighter[];
  /** 野生方已经结束的（打倒或抓到的），按结束的先后排列；战斗结束时按它们累计经验（B8）。 */
  wildDone: WildRecord[];
  attemptsLeft: number; // 剩余捕捉机会
  needSwitch: boolean; // 我方在场的倒下了、还有能上场的，等玩家选下一只
  result: BattleResult | null; // 不为 null 表示战斗结束
  /** 开战时的游戏时间（毫秒）。按时段触发的效果都按它判断，一场战斗内不变（B6a）。 */
  startedAt: number;
  /** 场上的拖会（B6b），没有则为 null。 */
  field: FieldDrain | null;
}

export type PlayerAction =
  | { kind: 'skill'; skill: string }
  | { kind: 'switch'; to: number }
  // 时机条的判定由界面做，这里只收结果。brokeFree：接住了但没按住（E23），只用于战斗日志的「挣脱了」。
  // free：这次没中也不扣机会（回滚鼹鼠、Vim 隐士；界面用 core/specials 的 missCost 算好传进来，battle 不认识 special）。
  | { kind: 'capture'; hit: boolean; brokeFree?: boolean; free?: boolean }
  | { kind: 'flee' };

/**
 * 效果结算的时机（B6 总体设计）。被动按 triggerOf 归到其中一个时机上结算。
 * battle-start 是开战（openBattle 里播报随机族群）；enter 是上场时；before-move 是出招前（动不了、技能失效、强制休息、020 的自伤掷骰、031 的记下）；
 * after-hit 是命中之后；faint 是倒下时（B6b 的复活）；turn-end 是回合结束时。
 */
export type Trigger = 'battle-start' | 'enter' | 'before-move' | 'after-hit' | 'faint' | 'turn-end';

/** 给界面播动画和写日志用的事件，按发生顺序排列。 */
export type BattleEvent =
  | { type: 'switch'; side: 'player'; to: number }
  | { type: 'capture'; hit: boolean; attemptsLeft: number; brokeFree?: boolean }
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
  /** 野生方换上替补（B8，竞态双子）：在场的倒下或被抓到后，替补站到野生的位置。界面据此换立绘、写日志。 */
  | { type: 'wild-switch' }
  | { type: 'end'; result: BattleResult };

/** 队伍里的一只我方精灵。stage 决定属性倍率（B5，D34）；traits 是个体差异（B8）。 */
export interface TeamMember {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  traits: Traits;
  skills: string[];
}

export type Side = 'player' | 'wild';
type MoveEvent = Extract<BattleEvent, { type: 'move' }>;

const SIDES: readonly Side[] = ['player', 'wild'];

/** 随机族群可以抽到的五个族群（B6b）。 */
const FAMILY_IDS = Object.keys(families) as FamilyId[];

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
 * 挂状态时的免疫和反弹在 applyStatus 里查，借用检查在选技能时查（bannedSkill）。
 * random-family 在 startBattle 里抽族群，battle-start 时播报。Record 要求写全，加了被动这里会提示。
 */
const triggerOf: Record<Passive['kind'], Trigger | null> = {
  'nullify-on-hit': 'after-hit',
  'enter-slow-all': 'enter',
  'enter-chaos': 'enter',
  'time-heal-team': 'turn-end',
  'time-atk': null,
  'reflect-status': null,
  'team-immune': null,
  revive: 'faint',
  'self-hit': 'before-move',
  'delayed-moves': 'before-move',
  'grow-each-turn': 'turn-end',
  'ban-repeat': null,
  'rest-after': 'before-move',
  'random-family': 'battle-start',
  'indent-exp': null,
};

/** 状态在日志里的说法（「便利贴雀 被粘住了，速度下降」）。 */
const STATUS_PHRASE: Record<StatusKind, string> = {
  slow: '速度下降',
  stun: '动不了',
  nullify: '技能失效',
};

/** 作息生效时开战的那一句（B8，D44）：「{名} 是早起型，精神抖擞」「{名} 是夜猫型，越夜越强」。 */
const SCHEDULE_PHRASE: Record<Schedule, string> = {
  early: '精神抖擞',
  night: '越夜越强',
};

/**
 * 族群克制倍率：攻击技能族群 → 防守方族群。通用技能（family 为 null）恒为 1。
 * strongAgainst[攻击族群] 是防守族群 → 克制（strong）；反过来 → 被克制（weak）；其余（含同族群）为 1。
 */
export function effectivenessAgainst(skillId: string, defenderFamily: FamilyId): number {
  const { family } = findSkill(skillId);
  if (family === null) return 1;
  const { strongAgainst, effectiveness } = battleConfig;
  if (strongAgainst[family] === defenderFamily) return effectiveness.strong;
  if (strongAgainst[defenderFamily] === family) return effectiveness.weak;
  return 1;
}

/** 按精灵编号取它配置里的族群（不看随机族群）。 */
export function effectivenessOf(skillId: string, defenderCreatureId: string): number {
  return effectivenessAgainst(skillId, familyOf(defenderCreatureId));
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

/** 乘倍率后向下取整；加一个极小的数，免得 0.05 × 40 这类浮点误差把整数压到下面去。 */
function scale(value: number, rate: number): number {
  return Math.floor(value * rate + 1e-9);
}

/**
 * 一次出招的结果。
 * - 先按 accuracy 判定命中（rng.chance(accuracy / 100)），没中则 damage 0，效果也不生效（D47，这回合白打）。
 * - power 为 0 的技能不造成伤害，只结算效果。
 * - 伤害 = floor( (floor(floor(2 × L / 5 + 2) × power × 攻击 / 防御) / 50 + 2) × 克制 × 随机 × 暴击 )，至少 1。
 *   随机取 battleConfig.damageRandom 区间内均匀分布；暴击概率 critChance，倍率 critMultiplier。
 * - spare：伤害最多到让对方剩 1 点体力（对方只剩 1 点时伤害为 0）。
 * - drain：回复 floor(伤害 × ratio)，伤害 > 0 时至少回复 1。伤害包括被分身挡下的部分（B6b，按实际打到的算）。
 * - heal：回复 floor(最大体力 × ratio)。
 * - decoy（B6b）：命中后生成分身，体力 = 自己最大体力 × ratio。
 * - 回复不超过最大体力，healed 记实际回复量。
 * - 分身（B6b）：对方有分身时，伤害先扣分身，扣光为止，多出来的不打到本体（本体的 hp 不变，event.damage 为 0）。
 *
 * event.damage 是对方本体实际少掉的体力（不超过它剩下的体力）。
 * event.side 由攻击方的 uid 决定：uid 为 null 即野生精灵。
 * options.noEffects：不触发技能的附加效果（020 打到自己时），只算伤害。
 * 随机数的取用顺序：命中 → 浮动 → 暴击。状态效果的掷骰在 strike 里，排在这之后。
 */
export function useSkill(
  attacker: Fighter,
  defender: Fighter,
  skillId: string,
  rng: Rng,
  options: { noEffects?: boolean } = {},
): { attacker: Fighter; defender: Fighter; event: MoveEvent } {
  const skill = findSkill(skillId);
  const effects = options.noEffects ? [] : (skill.effects ?? []);
  const effectiveness = effectivenessAgainst(skillId, defender.family);
  const hit = rng.chance(skill.accuracy / 100);

  let damage = 0;
  let crit = false;
  let healed = 0;
  let dealtTotal = 0; // 打到对方身上的总量（含被分身挡下的），吸血用
  let attackerHp = attacker.hp;
  let attackerDecoy = attacker.decoyHp;
  let defenderHp = defender.hp;
  let defenderDecoy = defender.decoyHp;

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
      if (defender.decoyHp > 0) {
        // 分身挡伤害（B6b）：先扣分身，扣光为止，多出来的不打到本体
        const absorbed = Math.min(dealt, defender.decoyHp);
        defenderDecoy = defender.decoyHp - absorbed;
        dealtTotal = absorbed;
      } else {
        if (effects.some((e) => e.kind === 'spare')) {
          dealt = Math.min(dealt, Math.max(0, defender.hp - 1));
        }
        // TODO(规则待定): 伤害不超过对方剩下的体力，打倒时超出的部分不算（event.damage 和吸血都按这个算）；文档只写了公式
        dealt = Math.min(dealt, defender.hp);
        damage = dealt;
        dealtTotal = dealt;
        defenderHp = defender.hp - dealt;
      }
      crit = critRoll && damage > 0;
    }

    const maxHp = attacker.stats.hp;
    const recover = (amount: number): void => {
      const after = Math.min(maxHp, attackerHp + amount);
      healed += after - attackerHp;
      attackerHp = after;
    };
    for (const effect of effects) {
      // TODO(规则待定): 吸血按打到对方身上的总量算（包括被分身挡下的），文档没写。
      if (effect.kind === 'drain' && dealtTotal > 0) {
        recover(Math.max(1, Math.floor(dealtTotal * effect.ratio)));
      } else if (effect.kind === 'heal') {
        recover(Math.floor(maxHp * effect.ratio));
      } else if (effect.kind === 'decoy') {
        // TODO(规则待定): 已经有分身时再召唤，文档没写；这里直接换成新的分身，不叠加。
        attackerDecoy = Math.floor(maxHp * effect.ratio);
      }
    }
  }

  return {
    attacker: { ...attacker, hp: attackerHp, decoyHp: attackerDecoy },
    defender: { ...defender, hp: defenderHp, decoyHp: defenderDecoy },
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
 * banned 是借用检查禁止的技能（B6b，014 在场时）：排除它；只剩它一个时照常用。
 */
export function chooseWildSkill(wild: Fighter, rng: Rng, banned: string | null = null): string {
  if (wild.skills.length === 0) throw new Error(`野生精灵 ${wild.creatureId} 没有可用的技能`);
  const allowed = wild.skills.filter((id) => id !== banned);
  const pool = allowed.length > 0 ? allowed : wild.skills;
  // D51：体力还在一半以上就不回血，免得野生精灵一受伤就摸鱼、把战斗拖长
  const healthy = wild.hp >= wild.stats.hp * battleConfig.wildHealBelow;
  const usable = healthy ? pool.filter((id) => !isHealOnly(findSkill(id))) : pool;
  return rng.pick(usable.length > 0 ? usable : pool);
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

function otherOf(side: Side): Side {
  return side === 'wild' ? 'player' : 'wild';
}

/** 把一只精灵的新状态写回战斗状态（在场的那只，或野生），不修改原状态。 */
function withFighter(state: BattleState, side: Side, fighter: Fighter): BattleState {
  if (side === 'wild') return { ...state, wild: fighter };
  return { ...state, player: replaceAt(state.player, state.active, fighter) };
}

/** 把我方队伍里第 index 只换成新状态（不一定在场），不修改原状态。 */
function withMember(state: BattleState, index: number, fighter: Fighter): BattleState {
  return { ...state, player: replaceAt(state.player, index, fighter) };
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

/** 取某种被动（没有则 undefined）。返回值的类型收窄到该种被动，字段直接可用。 */
function passiveOf<K extends Passive['kind']>(
  fighter: Fighter,
  kind: K,
): Extract<Passive, { kind: K }> | undefined {
  return passivesOf(fighter).find((p): p is Extract<Passive, { kind: K }> => p.kind === kind);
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
 * 作息生效时开战的一句（B8，D44）。窗口按开战时间判断，不在窗口内不写。
 * 「{名} 是早起型，精神抖擞」「{名} 是夜猫型，越夜越强」。
 */
function scheduleLine(events: BattleEvent[], side: Side, fighter: Fighter, startedAt: number): void {
  const { schedule } = fighter.traits;
  if (!isWindowActive(traitConfig.schedule[schedule].window, startedAt)) return;
  say(events, side, `${nameOf(fighter)} 是${scheduleLabels[schedule]}，${SCHEDULE_PHRASE[schedule]}`);
}

/** 出招了：记下用的技能，连续出招的回合数加一（B6b）。 */
// TODO(规则待定): 借用检查的「用过」怎么算：这里把失效、记进 TODO 也算用过；动不了、强制休息、捕捉的回合断开。
function acted(fighter: Fighter, skillId: string): Fighter {
  return { ...fighter, lastSkill: skillId, actedStreak: fighter.actedStreak + 1 };
}

/** 这回合没出招（动不了、强制休息、捕捉）：借用检查和连续出招都断开（B6b）。 */
function idle(fighter: Fighter): Fighter {
  return { ...fighter, lastSkill: null, actedStreak: 0 };
}

/**
 * 这场战斗里这只精灵的族群（B6b）：有 random-family 的从五个族群里用 rng 随机，其余取配置。
 * 在 startBattle 里抽，界面一开始拿到的 state 就是定下来的族群。
 */
function familyForBattle(def: CreatureDef, rng: Rng): FamilyId {
  return (def.passives ?? []).some((p) => p.kind === 'random-family')
    ? rng.pick(FAMILY_IDS)
    : def.family;
}

/**
 * 作息（B8，D44）：战斗开始时间在窗口内，四项属性 × multiplier，向下取整。不在窗口内原样返回。
 * 在 calcStats（阶段、缩进）之后算，我方和野生都一样。
 */
function applySchedule(stats: BaseStats, traits: Traits, now: number): BaseStats {
  const { window, multiplier } = traitConfig.schedule[traits.schedule];
  if (!isWindowActive(window, now)) return stats;
  return {
    hp: scale(stats.hp, multiplier),
    atk: scale(stats.atk, multiplier),
    def: scale(stats.def, multiplier),
    spd: scale(stats.spd, multiplier),
  };
}

/** 野生方的一只开战状态：属性按个体差异算，技能是默认出战技能（含编辑器技能，D18、D45），族群按配置或随机（B6b）。 */
function wildFighter(spec: WildSpec, now: number, rng: Rng): Fighter {
  const stats = applySchedule(
    calcStats(spec.creatureId, spec.level, spec.stage ?? 'alpha', spec.traits),
    spec.traits,
    now,
  );
  return {
    uid: spec.uid ?? null,
    creatureId: spec.creatureId,
    name: spec.name,
    level: spec.level,
    traits: spec.traits,
    stats,
    hp: stats.hp,
    skills: spec.skills !== undefined ? [...spec.skills] : defaultLoadout(spec.creatureId, spec.level, spec.traits),
    participated: false,
    statuses: [],
    family: familyForBattle(creatureDefOf(spec.creatureId), rng),
    decoyHp: 0,
    lastSkill: null,
    actedStreak: 0,
    delayed: [],
  };
}

/**
 * 开始战斗：我方体力全满（D7），第一只在场并标记 participated；野生精灵带 defaultLoadout（D18）。
 * wild 是野生方 1–3 只（B8 竞态双子是 1–2 只，C3 PvP 的防守队最多 3 只），第一只先上场，其余进替补席（wildBench）。
 * attemptsLeft 是整场战斗共享的捕捉机会（D4）。now 是开战时的游戏时间（B6a），按时段触发的效果都用它判断，
 * 作息（B8）也按它算四项属性。
 * rng 用来给 random-family 的精灵抽这一场的族群（B6b），抽的顺序是我方队伍按顺序，然后是野生（按列表顺序）。
 * 这里不结算上场效果（需要随机数）：界面在它之后调用 openBattle。
 */
export function startBattle(
  team: TeamMember[],
  wild: readonly WildSpec[],
  attemptsLeft: number,
  now: number,
  rng: Rng,
): BattleState {
  if (team.length === 0) throw new RangeError('队伍为空，不能开始战斗');
  if (wild.length < 1 || wild.length > 3) {
    throw new RangeError(`野生方需要 1–3 只，收到 ${wild.length} 只`);
  }
  const player = team.map((member, index): Fighter => {
    checkSkills(member.creatureId, member.skills);
    const stats = applySchedule(
      calcStats(member.creatureId, member.level, member.stage, member.traits),
      member.traits,
      now,
    );
    return {
      uid: member.uid,
      creatureId: member.creatureId,
      level: member.level,
      traits: member.traits,
      stats,
      hp: stats.hp,
      skills: [...member.skills],
      participated: index === 0,
      statuses: [],
      family: familyForBattle(creatureDefOf(member.creatureId), rng),
      decoyHp: 0,
      lastSkill: null,
      actedStreak: 0,
      delayed: [],
    };
  });
  const [first, ...bench] = wild.map((spec) => wildFighter(spec, now, rng));
  return {
    turn: 0,
    player,
    active: 0,
    wild: first,
    wildBench: bench,
    wildDone: [],
    attemptsLeft,
    needSwitch: false,
    result: null,
    startedAt: now,
    field: null,
  };
}

/** 让我方的第 to 只上场：必须存在、活着、且不是当前在场的。换下场的清空借用检查和连续出招（B6b）。 */
function enter(state: BattleState, to: number, events: BattleEvent[]): BattleState {
  const target: Fighter | undefined = state.player[to];
  if (target === undefined) throw new RangeError(`队伍里没有第 ${to} 只精灵`);
  if (target.hp <= 0) throw new RangeError(`第 ${to} 只精灵已经倒下，不能上场`);
  if (to === state.active) throw new RangeError(`第 ${to} 只精灵已经在场上`);
  events.push({ type: 'switch', side: 'player', to });
  const retired = idle(state.player[state.active]);
  return {
    ...state,
    active: to,
    player: replaceAt(replaceAt(state.player, state.active, retired), to, {
      ...target,
      participated: true,
    }),
  };
}

/** 我方在场的倒下（D6）：有后备就等玩家选人，否则全灭。野生方的倒下见 wildFallen。 */
function onFaint(state: BattleState): BattleState {
  const hasBackup = state.player.some((f, i) => i !== state.active && f.hp > 0);
  return hasBackup
    ? { ...state, needSwitch: true }
    : { ...state, result: 'lose', needSwitch: false };
}

/**
 * 某一方在场的精灵体力归零之后的处理（B6b 加了复活）：
 * 1. 先按 faint 时机掷 revive（019）：成功则体力设为 1，事件「{名} 从崩溃中重启了」，不算倒下；
 * 2. 否则写 faint 事件，再按 onFaint 处理。战斗已经结束（result 不为 null）时只写事件，不再改结果
 *    （野生先判，打倒它后我方的倒下照样写出来，但胜利不变）。
 */
function faintOn(state: BattleState, side: Side, rng: Rng, events: BattleEvent[]): BattleState {
  const fighter = fighterOn(state, side);
  for (const passive of passivesAt(fighter, 'faint')) {
    if (passive.kind === 'revive' && rng.chance(passive.chance)) {
      events.push({ type: 'effect', side, text: `${nameOf(fighter)} 从崩溃中重启了`, healed: 1 });
      return withFighter(state, side, { ...fighter, hp: 1 });
    }
  }
  events.push({ type: 'faint', side });
  if (state.result !== null) return state;
  if (side === 'wild') return wildFallen(state, rng, events);
  return onFaint(state);
}

/**
 * 野生在场的精灵倒下（B8，竞态双子）：记入 wildDone。替补里有活着的，它上场（bringWildIn），战斗继续；
 * 没有了 → win（D5）。
 */
function wildFallen(state: BattleState, rng: Rng, events: BattleEvent[]): BattleState {
  const done: BattleState = { ...state, wildDone: [...state.wildDone, recordOf(state.wild, false)] };
  if (!done.wildBench.some((f) => f.hp > 0)) {
    return { ...done, result: 'win', needSwitch: false };
  }
  return bringWildIn(done, rng, events);
}

/** 一只野生精灵的结局记录（B8）。 */
function recordOf(fighter: Fighter, captured: boolean): WildRecord {
  return { creatureId: fighter.creatureId, level: fighter.level, traits: fighter.traits, captured };
}

/**
 * 替补上场（B8）：替补里第一只活着的站到野生的位置，写 wild-switch，结算它的上场效果（enter，和我方换人一样）。
 * 上场效果可能直接把它打倒（于是再走一次倒下处理）。调用方保证替补里有活着的。
 */
function bringWildIn(state: BattleState, rng: Rng, events: BattleEvent[]): BattleState {
  const index = state.wildBench.findIndex((f) => f.hp > 0);
  const entered: BattleState = {
    ...state,
    wild: state.wildBench[index],
    wildBench: state.wildBench.filter((_, i) => i !== index),
  };
  events.push({ type: 'wild-switch' });
  const before = downSnapshot(entered);
  return settleFaints(fireEnter(entered, 'wild', rng, events), before, rng, events);
}

/**
 * 战斗中抓到野生在场的那只（B8，竞态双子）：记入 wildDone。有活着的替补就替补上场、捕捉机会重置为
 * spawnConfig.attempts，战斗继续；没有替补 → caught，战斗结束（D4 的抓到）。
 * 调用方已经把这一次的机会扣过了；重置在这里做。
 */
function captureWild(state: BattleState, rng: Rng, events: BattleEvent[]): BattleState {
  const done: BattleState = { ...state, wildDone: [...state.wildDone, recordOf(state.wild, true)] };
  if (!done.wildBench.some((f) => f.hp > 0)) {
    return { ...done, result: 'caught' };
  }
  return bringWildIn({ ...done, attemptsLeft: spawnConfig.attempts }, rng, events);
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
 * - 技能的拖会效果（B6b，「再对齐一下」）：场上的拖会重置为 turns 回合，不叠加；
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
  const to = otherOf(from);
  const skill = findSkill(skillId);
  let next = state;
  for (const effect of skill.effects ?? []) {
    if (effect.kind === 'status') {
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
    } else if (effect.kind === 'field-drain') {
      // TODO(规则待定): 「接下来 3 回合」按这样理解：使用的那一回合不掉血，之后连续 3 个回合结束时各掉一次。
      next = { ...next, field: { kind: 'drain', turnsLeft: effect.turns, ratio: effect.ratio } };
      say(events, from, `${nameOf(fighterOn(next, from))} 拖起了会，会议还剩 ${effect.turns} 回合`);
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

/** 一次出招的伤害结算结果（不判倒下、不结算命中之后的效果，由调用方决定时机）。 */
interface AttackResult {
  state: BattleState;
  hit: boolean;
  damage: number; // 挨打的本体实际少掉的体力
  target: Side; // 挨打的一方（020 打到自己时是出招的一方）
  selfHit: boolean;
}

/**
 * 出招的伤害（不改状态记录，不判倒下，不结算命中之后的效果）。
 * 020 的自伤在出招前掷骰：命中则目标换成自己，伤害照算，不触发效果，事件写成一句「正则写错了，打到了自己」的 effect（有伤害时带 damage）。
 * 不写 move 事件，因为 move 的伤害是写给对方的。
 * 随机数顺序：自伤（只有 020）→ useSkill（命中 → 浮动 → 暴击）。
 */
function attack(
  state: BattleState,
  from: Side,
  skillId: string,
  rng: Rng,
  events: BattleEvent[],
): AttackResult {
  const attacker = fighterOn(state, from);
  const selfHitPassive = passiveOf(attacker, 'self-hit');
  const selfHit = selfHitPassive !== undefined && rng.chance(selfHitPassive.chance);
  const target: Side = selfHit ? from : otherOf(from);
  const defender = fighterOn(state, target);
  const boosted: Fighter = {
    ...attacker,
    stats: { ...attacker.stats, atk: attackOf(attacker, state.startedAt) },
  };
  const outcome = useSkill(boosted, defender, skillId, rng, { noEffects: selfHit });

  let next = state;
  // 事件的 side 按出招的一方（from）写。野生方的精灵可能带 uid（PvP 防守方），不能只看 uid
  if (selfHit) {
    next = withFighter(next, from, {
      ...attacker,
      hp: outcome.defender.hp,
      decoyHp: outcome.defender.decoyHp,
    });
    const text = `${nameOf(attacker)} 的正则写错了，打到了自己`;
    const { damage } = outcome.event;
    events.push(
      damage > 0
        ? { type: 'effect', side: from, text, damage }
        : { type: 'effect', side: from, text },
    );
  } else {
    next = withFighter(next, from, {
      ...attacker,
      hp: outcome.attacker.hp,
      decoyHp: outcome.attacker.decoyHp,
    });
    next = withFighter(next, target, outcome.defender);
    events.push({ ...outcome.event, side: from });
  }
  if (outcome.defender.decoyHp !== defender.decoyHp) {
    say(
      events,
      target,
      outcome.defender.decoyHp === 0 ? '小豆子被打散了' : `小豆子替 ${nameOf(defender)} 挡下了攻击`,
    );
  }
  return {
    state: next,
    hit: outcome.event.hit,
    damage: outcome.event.damage,
    target,
    selfHit,
  };
}

/**
 * 出手（一只精灵在它的回合里做一件事）：
 * 1. 挂着 rest-after（027）且连续出招满了：这回合强制休息，清零，事件「{名} 喝完了，得歇一回合」；
 * 2. 挂着 stun：这次动不了，stun 用掉即移除，不做别的；
 * 3. 挂着 nullify：这次技能失效，不判定命中、不造成伤害，nullify 用掉即移除；
 * 4. 有 delayed-moves（031）：只记下这个技能，事件「{名} 把「{技能}」记进了 TODO」，下一回合结束时才结算；
 * 5. 否则 attack：倒下则 faintOn（复活在这里掷），没倒下、命中、不是自伤时结算命中之后的效果。
 * 出招的回合记 lastSkill 和连续出招数，没出招的回合两者清空（B6b）。
 *
 * 随机数顺序：attack（自伤 → 命中 → 浮动 → 暴击）→ faintOn（复活）→ afterHit（状态概率、002 的概率）。
 */
function strike(
  state: BattleState,
  from: Side,
  skillId: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const attacker = fighterOn(state, from);
  // TODO(规则待定): 连续出招的计数：这里把捕捉、被换下、动不了、强制休息的回合都算断开，文档没写。
  const rest = passiveOf(attacker, 'rest-after');
  if (rest !== undefined && attacker.actedStreak >= rest.turns) {
    say(events, from, `${nameOf(attacker)} 喝完了，得歇一回合`);
    return withFighter(state, from, idle(attacker));
  }
  // TODO(规则待定): 动不了（stun）和技能失效（nullify）都是用掉即移除、不看 turns；两个都挂着时先判动不了。
  if (hasStatus(attacker, 'stun')) {
    say(events, from, `${nameOf(attacker)} 动不了`);
    return withFighter(state, from, {
      ...idle(attacker),
      statuses: withoutStatus(attacker.statuses, 'stun'),
    });
  }
  if (hasStatus(attacker, 'nullify')) {
    say(events, from, `${nameOf(attacker)} 的技能失效了`);
    return withFighter(state, from, {
      ...acted(attacker, skillId),
      statuses: withoutStatus(attacker.statuses, 'nullify'),
    });
  }
  if (hasPassive(attacker, 'delayed-moves')) {
    say(events, from, `${nameOf(attacker)} 把「${findSkill(skillId).name}」记进了 TODO`);
    return withFighter(state, from, {
      ...acted(attacker, skillId),
      delayed: [...attacker.delayed, { skill: skillId, turn: state.turn }],
    });
  }

  const result = attack(
    withFighter(state, from, acted(attacker, skillId)),
    from,
    skillId,
    rng,
    events,
  );
  let next = result.state;
  const eventsBefore = events.length;
  if (fighterOn(next, result.target).hp <= 0) {
    next = faintOn(next, result.target, rng, events);
  }
  // 挨打的那只这一下倒下了（不是复活）：野生方的话它已经换下场了，换上来的替补不挨这一招（B8）
  const fainted = events
    .slice(eventsBefore)
    .some((e) => e.type === 'faint' && e.side === result.target);
  // 没倒下（含复活）、命中、不是自伤，才结算命中之后的效果
  if (result.hit && !result.selfHit && !fainted && fighterOn(next, result.target).hp > 0) {
    next = afterHit(next, from, skillId, result.damage, rng, events);
  }
  return next;
}

/**
 * 双方都出技能：速度高的先出手，速度相同由 rng 决定（D3）。
 * 先手把对方打倒后，对方这回合不再出手。
 * 野生精灵的技能在回合开始时选定（避开借用检查），再决定先后。速度按减速（slow）后的值比较。
 */
function exchangeBlows(
  state: BattleState,
  playerSkill: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const wildSkill = chooseWildSkill(state.wild, rng, bannedSkill(state, 'wild'));
  const mySpd = effectiveSpeed(state.player[state.active]);
  const foeSpd = effectiveSpeed(state.wild);
  const playerFirst = mySpd === foeSpd ? rng.chance(0.5) : mySpd > foeSpd;
  const order: Side[] = playerFirst ? ['player', 'wild'] : ['wild', 'player'];
  const skillOf = (side: Side): string => (side === 'player' ? playerSkill : wildSkill);

  let next = strike(state, order[0], skillOf(order[0]), rng, events);
  // 替补刚上场（B8）的这回合不出手：它不是挨招的那只，原来选的招不适用
  // TODO(规则待定): 替补上场的这回合不出手、待生效的技能落在上场的替补身上，文档没写。
  const switched = events.some((e) => e.type === 'wild-switch');
  if (next.wild.hp > 0 && next.player[next.active].hp > 0 && !switched) {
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

/** 倒下判断用的快照：记下一批伤害开始前，哪一方在场的精灵已经倒下（它们的倒下已经处理过了）。 */
interface DownSnapshot {
  wild: boolean;
  player: boolean;
}

function downSnapshot(state: BattleState): DownSnapshot {
  return { wild: state.wild.hp <= 0, player: state.player[state.active].hp <= 0 };
}

/**
 * 一批伤害（上场效果、回合结束）之后统一判倒下：野生先判（打倒它就是胜利，优先于我方全灭），再判我方在场的。
 * before 里标记的是这批伤害开始前已经倒下、已经处理过的，不再重复。两边都可能倒下。
 */
function settleFaints(
  state: BattleState,
  before: DownSnapshot,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  let next = state;
  if (!before.wild && next.wild.hp <= 0) next = faintOn(next, 'wild', rng, events);
  if (!before.player && next.player[next.active].hp <= 0) {
    next = faintOn(next, 'player', rng, events);
  }
  return next;
}

/** 换上第 to 只：switch 事件、上场效果、倒下判断（上场效果可能直接把它打倒）。 */
function switchIn(state: BattleState, to: number, rng: Rng, events: BattleEvent[]): BattleState {
  const entered = enter(state, to, events);
  const before = downSnapshot(entered);
  return settleFaints(fireEnter(entered, 'player', rng, events), before, rng, events);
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

/** 028 的时段全队回复（B6a）：战斗时间在窗口内，持有者没倒下就生效（D59）。 */
function timeHeal(state: BattleState, events: BattleEvent[]): BattleState {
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
  return next;
}

/** 007 溢出姆（B6b）：每回合结束，在场且没倒下的，攻击 ×atk，最大体力和当前体力各 +最大体力 × hp，速度 ×spd。不写事件。 */
function growEachTurn(state: BattleState): BattleState {
  let next = state;
  for (const side of SIDES) {
    const fighter = fighterOn(next, side);
    const passive = passiveOf(fighter, 'grow-each-turn');
    // D60：按全场回合数算，前 maxStacks 个回合结束时才长，之后不再长
    if (passive === undefined || fighter.hp <= 0 || state.turn >= passive.maxStacks) continue;
    // TODO(规则待定): 成长取整向下；最大体力的增量按成长前的最大体力算，文档没写。
    const gain = scale(fighter.stats.hp, passive.hp);
    const stats: BaseStats = {
      hp: fighter.stats.hp + gain,
      atk: scale(fighter.stats.atk, passive.atk),
      def: fighter.stats.def,
      spd: scale(fighter.stats.spd, passive.spd),
    };
    next = withFighter(next, side, { ...fighter, stats, hp: fighter.hp + gain });
  }
  return next;
}

/**
 * 拖会（B6b，D39）：每回合结束，双方在场且没倒下的各掉 最大体力 × ratio；turnsLeft 减 1，到 0 时结束。
 * 只在拖会在回合开始前就已经存在时才调用（新用的那回合不掉血，下一回合开始）。
 * TODO(规则待定): 分身只挡招式的伤害；拖会的掉血和 033 的上场伤害不经过分身，文档没写。
 */
function drainField(state: BattleState, field: FieldDrain, events: BattleEvent[]): BattleState {
  let next = state;
  for (const side of SIDES) {
    const fighter = fighterOn(next, side);
    if (fighter.hp <= 0) continue;
    const lost = Math.min(fighter.hp, scale(fighter.stats.hp, field.ratio));
    next = withFighter(next, side, { ...fighter, hp: fighter.hp - lost });
    events.push({
      type: 'effect',
      side,
      text: `${nameOf(fighter)} 在会议里掉了 ${lost} 点体力`,
      damage: lost,
    });
  }
  const turnsLeft = field.turnsLeft - 1;
  if (turnsLeft > 0) return { ...next, field: { ...field, turnsLeft } };
  events.push({ type: 'effect', side: 'player', text: '会议结束了' });
  return { ...next, field: null };
}

/**
 * 待生效的技能（031，B6b）：记下它的回合早于这回合的，这回合结束时结算。
 * 结算时它还要在场、没倒下，对方也还活着，否则作废（事件「{名} 的「{技能}」作废了」）。
 * 结算走 attack；倒下判定由 settleFaints 统一做，命中之后的效果走 afterHit。
 * 这里的出招不改借用检查和连续出招（它们在记下时已经记过）。
 */
function resolveDelayed(state: BattleState, rng: Rng, events: BattleEvent[]): BattleState {
  let next = state;
  for (const side of SIDES) {
    const count = side === 'wild' ? 1 : next.player.length;
    for (let index = 0; index < count; index++) {
      const holder = side === 'wild' ? next.wild : next.player[index];
      const due = holder.delayed.filter((d) => d.turn < next.turn);
      if (due.length === 0) continue;
      const later = holder.delayed.filter((d) => d.turn >= next.turn);
      next =
        side === 'wild'
          ? { ...next, wild: { ...holder, delayed: later } }
          : withMember(next, index, { ...holder, delayed: later });
      const onField = side === 'wild' || index === next.active;
      // TODO(规则待定): 待生效的技能结算时不再掷动不了和技能失效；对方已经倒下也作废（文档只写了自己不在场或倒下）。
      for (const entry of due) {
        const name = findSkill(entry.skill).name;
        if (!onField || holder.hp <= 0 || fighterOn(next, otherOf(side)).hp <= 0) {
          say(events, side, `${nameOf(holder)} 的「${name}」作废了`);
          continue;
        }
        const result = attack(next, side, entry.skill, rng, events);
        next = result.state;
        if (result.hit && !result.selfHit && fighterOn(next, result.target).hp > 0) {
          next = afterHit(next, side, entry.skill, result.damage, rng, events);
        }
      }
    }
  }
  return next;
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
 * 回合结束（turn-end）的顺序：
 * 1. 028 全队回复（B6a）；
 * 2. 007 每回合成长（B6b）；
 * 3. 拖会的每回合掉血（B6b，只对开始前就已经存在的拖会）；
 * 4. 待生效的技能结算（031）；
 * 5. 倒下判定（野生先判）；
 * 6. 状态倒数。
 * 即使我方在场的已经倒下、在等选人，回合结束也照常结算（和 B6a 一样）。
 */
function endOfTurn(
  state: BattleState,
  before: ReadonlySet<Status>,
  fieldBefore: FieldDrain | null,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const downBefore = downSnapshot(state);
  let next = timeHeal(state, events);
  next = growEachTurn(next);
  if (fieldBefore !== null && next.field === fieldBefore) {
    next = drainField(next, fieldBefore, events);
  }
  next = resolveDelayed(next, rng, events);
  next = settleFaints(next, downBefore, rng, events);
  return tickStatuses(next, before);
}

/**
 * 开战（B6a、B6b）：startBattle 之后、第一回合之前调用一次。
 * 先播报随机族群（B6b，「{名} 这场是 {族群}」，我方队伍按顺序、最后是野生），再结算双方在场精灵的上场效果
 * （003 减速、033 随机伤害），返回事件让界面先播出来。玩家的精灵先结算，野生在后；倒下统一判断。
 */
export function openBattle(
  state: BattleState,
  rng: Rng,
): { state: BattleState; events: BattleEvent[] } {
  if (state.result !== null) return { state, events: [] };
  const events: BattleEvent[] = [];
  // TODO(规则待定): 随机族群对替补席上的精灵也在开战时抽、开战时播报，文档只写了「每场战斗开始时」。
  for (const member of state.player) {
    if (member.hp > 0 && passiveOf(member, 'random-family') !== undefined) {
      say(events, 'player', `${nameOf(member)} 这场是 ${families[member.family].name}`);
    }
  }
  if (passiveOf(state.wild, 'random-family') !== undefined) {
    say(events, 'wild', `${nameOf(state.wild)} 这场是 ${families[state.wild.family].name}`);
  }
  // 作息（B8，D44）：开战时在窗口内的，报一句。我方全部活着的队员（替补也是，它们的属性一样生效）和野生在场的那只。
  // TODO(规则待定): 替补野生上场时不再报作息（它的属性开战时已经算进去了）；文档只写了「开战」时报。
  for (const member of state.player) {
    if (member.hp > 0) scheduleLine(events, 'player', member, state.startedAt);
  }
  if (state.wild.hp > 0) scheduleLine(events, 'wild', state.wild, state.startedAt);
  // TODO(规则待定): 开战时玩家在场精灵的上场效果先结算、野生在后；文档没写先后。
  const before = downSnapshot(state);
  let next = fireEnter(state, 'player', rng, events);
  next = fireEnter(next, 'wild', rng, events);
  next = settleFaints(next, before, rng, events);
  return { state: next, events: endEvent(next, events) };
}

/**
 * 借用检查（B6b，014 借用检查蟹）：side 这一方在场的精灵这回合不能用的技能，没有则为 null。
 * 对方在场（且没倒下）的精灵有 ban-repeat 时，它上一回合用的那个技能不能再用。界面用它把按钮置灰。
 */
export function bannedSkill(state: BattleState, side: Side): string | null {
  const holder = fighterOn(state, side);
  const foe = fighterOn(state, otherOf(side));
  if (foe.hp <= 0 || !hasPassive(foe, 'ban-repeat')) return null;
  return holder.lastSkill;
}

/**
 * 结算一个回合（D2、D3）：
 * 1. 玩家的 switch / capture / flee 先结算：
 *    - skill：不能是借用检查禁止的（bannedSkill，B6b），否则抛错。
 *    - switch：换到 to（必须活着且不是当前在场的），标记 participated，然后结算它的上场效果。
 *    - capture：attemptsLeft − 1（free 且没中时不减）；hit 为 true → result 'caught'；没中且机会用完 → 'escaped'。这回合我方没出招。
 *    - flee：result 'fled'。
 * 2. 战斗没结束、没有等待选人时，野生精灵出手；如果玩家这回合用的是技能，双方按速度先后出手，速度相同 rng 决定。
 *    先出手的一方把对方打倒后，对方这回合不再出手。
 * 3. 倒下处理：野生倒下 → 'win'；我方在场倒下 → 还有活着的就 needSwitch = true，否则 'lose'。
 * 4. 回合结束（战斗没结束时）：028 的全队回复、007 成长、拖会掉血、待生效的技能、倒下判定，状态倒数。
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
  const fieldBefore = state.field;
  let next = state;
  let playerSkill: string | null = null;

  switch (action.kind) {
    case 'skill': {
      const me = next.player[next.active];
      if (!me.skills.includes(action.skill)) {
        throw new RangeError(`${me.creatureId} 没有技能 ${action.skill}`);
      }
      if (bannedSkill(next, 'player') === action.skill) {
        throw new RangeError(`借用检查：不能连续两回合使用「${findSkill(action.skill).name}」`);
      }
      playerSkill = action.skill;
      break;
    }
    case 'switch':
      next = switchIn(next, action.to, rng, events);
      break;
    case 'capture': {
      if (next.attemptsLeft <= 0) throw new Error('没有剩余的捕捉机会');
      // 免费的没中（free）：机会不减，所以也不会因此逃跑（见 PlayerAction）
      const free = action.free === true && !action.hit;
      const attemptsLeft = free ? next.attemptsLeft : next.attemptsLeft - 1;
      events.push(
        action.brokeFree === true
          ? { type: 'capture', hit: action.hit, attemptsLeft, brokeFree: true }
          : { type: 'capture', hit: action.hit, attemptsLeft },
      );
      // 捕捉的这回合我方精灵没出招，借用检查和连续出招断开（B6b）
      next = withFighter(next, 'player', idle(next.player[next.active]));
      next = { ...next, attemptsLeft };
      if (action.hit) {
        next = captureWild(next, rng, events);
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
    } else if (!events.some((e) => e.type === 'wild-switch')) {
      // 换人或没抓到：只有野生精灵出手，打的是此刻在场的那只。抓到后替补刚上场（B8）的这回合它不出手
      next = strike(
        next,
        'wild',
        chooseWildSkill(next.wild, rng, bannedSkill(next, 'wild')),
        rng,
        events,
      );
    }
  }

  if (next.result === null) {
    next = endOfTurn(next, before, fieldBefore, rng, events);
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

/**
 * 战斗中捕捉的判定区宽度（E24）：基础宽度 × 体力系数（野生方越残血越宽，见 captureZoneFactor），最大 1。
 * 直接捕捉（不进战斗）不走这里，按满血算。
 */
export function captureZoneWidth(baseWidth: number, state: BattleState): number {
  const remaining = state.wild.hp / state.wild.stats.hp;
  return Math.min(1, baseWidth * captureZoneFactor(remaining));
}

/**
 * 战斗奖励（D19）：每打倒或抓到一只野生精灵（wildDone），按它的 expGain 算一份经验，加起来，
 * 给每只 participated 且没倒下的我方精灵全额（B8：竞态双子两只都算，战斗结束时一次结算）。
 * 一只都没结束（wildDone 为空）时返回空数组。
 * TODO(规则待定): 打倒了一只之后，战斗以别的结果结束（我方全灭、超时、逃跑、捕捉机会用完），打倒的那只的经验照算；文档只写了「打倒」「抓到」。
 */
export function battleRewards(state: BattleState): { uid: string; exp: number }[] {
  if (state.wildDone.length === 0) return [];
  const exp = state.wildDone.reduce((sum, r) => sum + expGain(r.creatureId, r.level), 0);
  const rewards: { uid: string; exp: number }[] = [];
  for (const fighter of state.player) {
    if (fighter.uid !== null && fighter.participated && fighter.hp > 0) {
      rewards.push({ uid: fighter.uid, exp });
    }
  }
  return rewards;
}
