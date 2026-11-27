/**
 * 回合制战斗引擎（B2，规则见 docs/05-v0.2-decisions.md 第 1–3 节）。
 * 纯逻辑：所有函数都不修改入参，随机数只通过传入的 rng 取得。
 */
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import type { BaseStats, FamilyId, SkillDef, StageId } from '../data/types';
import type { Rng } from './rng';
import { calcStats, defaultLoadout, expGain, findSkill } from './stats';

/** 战斗里的一只精灵。 */
export interface Fighter {
  uid: string | null; // 我方个体的 uid；野生精灵为 null
  creatureId: string;
  level: number;
  stats: BaseStats; // calcStats 的结果，stats.hp 是最大体力
  hp: number; // 当前体力，0 表示倒下
  skills: string[]; // 出战技能 id，1–4 个
  participated: boolean; // 是否上过场（算经验用）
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
}

export type PlayerAction =
  | { kind: 'skill'; skill: string }
  | { kind: 'switch'; to: number }
  | { kind: 'capture'; hit: boolean } // 时机条的判定由界面做，这里只收结果
  | { kind: 'flee' };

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

const familyById = new Map<string, FamilyId>(
  creatures.map((c): [string, FamilyId] => [c.id, c.family]),
);

function familyOf(creatureId: string): FamilyId {
  const family = familyById.get(creatureId);
  if (!family) throw new Error(`找不到精灵 ${creatureId}`);
  return family;
}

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
 * 随机数的取用顺序：命中 → 浮动 → 暴击。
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

/**
 * 开始战斗：我方体力全满（D7），第一只在场并标记 participated；野生精灵带 defaultLoadout（D18）。
 * attemptsLeft 是整场战斗共享的捕捉机会（D4）。
 */
export function startBattle(
  team: TeamMember[],
  wild: { creatureId: string; level: number },
  attemptsLeft: number,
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
      level: wild.level,
      stats: wildStats,
      hp: wildStats.hp,
      skills: defaultLoadout(wild.creatureId, wild.level),
      participated: false,
    },
    attemptsLeft,
    needSwitch: false,
    result: null,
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

/** 一方用技能攻击对方；对方倒下时记 faint 并做倒下处理。 */
function strike(
  state: BattleState,
  from: Side,
  skillId: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const attacker = from === 'wild' ? state.wild : state.player[state.active];
  const defenderSide: Side = from === 'wild' ? 'player' : 'wild';
  const defender = defenderSide === 'wild' ? state.wild : state.player[state.active];
  const outcome = useSkill(attacker, defender, skillId, rng);
  events.push(outcome.event);
  const next = withFighter(
    withFighter(state, from, outcome.attacker),
    defenderSide,
    outcome.defender,
  );
  if (outcome.defender.hp > 0) return next;
  events.push({ type: 'faint', side: defenderSide });
  return onFaint(next, defenderSide);
}

/**
 * 双方都出技能：速度高的先出手，速度相同由 rng 决定（D3）。
 * 先手把对方打倒后，对方这回合不再出手。
 * 野生精灵的技能在回合开始时选定，再决定先后。
 */
function exchangeBlows(
  state: BattleState,
  playerSkill: string,
  rng: Rng,
  events: BattleEvent[],
): BattleState {
  const wildSkill = chooseWildSkill(state.wild, rng);
  const mySpd = state.player[state.active].stats.spd;
  const foeSpd = state.wild.stats.spd;
  const playerFirst = mySpd === foeSpd ? rng.chance(0.5) : mySpd > foeSpd;
  const order: Side[] = playerFirst ? ['player', 'wild'] : ['wild', 'player'];
  const skillOf = (side: Side): string => (side === 'player' ? playerSkill : wildSkill);

  let next = strike(state, order[0], skillOf(order[0]), rng, events);
  if (next.wild.hp > 0 && next.player[next.active].hp > 0) {
    next = strike(next, order[1], skillOf(order[1]), rng, events);
  }
  return next;
}

/**
 * 结算一个回合（D2、D3）：
 * 1. 玩家的 switch / capture / flee 先结算：
 *    - switch：换到 to（必须活着且不是当前在场的），标记 participated。
 *    - capture：attemptsLeft − 1；hit 为 true → result 'caught'；没中且机会用完 → 'escaped'。
 *    - flee：result 'fled'。
 * 2. 战斗没结束时，野生精灵出手；如果玩家这回合用的是技能，双方按速度先后出手，速度相同 rng 决定。
 *    先出手的一方把对方打倒后，对方这回合不再出手。
 * 3. 倒下处理：野生倒下 → 'win'；我方在场倒下 → 还有活着的就 needSwitch = true，否则 'lose'。
 * 4. turn + 1；turn 到 battleConfig.maxTurns 且还没结束 → 'timeout'。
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
      next = enter(next, action.to, events);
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

  if (next.result === null) {
    if (playerSkill !== null) {
      next = exchangeBlows(next, playerSkill, rng, events);
    } else {
      // 换人或没抓到：只有野生精灵出手，打的是此刻在场的那只
      next = strike(next, 'wild', chooseWildSkill(next.wild, rng), rng, events);
    }
  }

  next = { ...next, turn: next.turn + 1 };
  if (next.result === null && next.turn >= battleConfig.maxTurns) {
    next = { ...next, result: 'timeout', needSwitch: false };
  }
  if (next.result !== null) events.push({ type: 'end', result: next.result });
  return { state: next, events };
}

/** needSwitch 时选下一只上场：不占回合，野生精灵不出手（D2）。 */
export function chooseNext(
  state: BattleState,
  to: number,
): { state: BattleState; events: BattleEvent[] } {
  if (state.result !== null) throw new Error('战斗已经结束');
  if (!state.needSwitch) throw new Error('现在不需要选择上场的精灵');
  const events: BattleEvent[] = [];
  return { state: enter({ ...state, needSwitch: false }, to, events), events };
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
