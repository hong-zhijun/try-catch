/**
 * 异步 PvP 的对战模拟（C3，规则见 docs/06-v0.3-decisions.md 的 S18、S19）。纯逻辑：
 * 双方都由 AI 代打，用野生方的出招逻辑（chooseWildSkill）。挑战方放在引擎的 player 一方，防守方放在 wild 一方。
 * 随机数只通过 rng 取得，时间只用传入的 now。不改任何人的存档（S16）。
 */
import type { StageId } from '../data/types';
import {
  bannedSkill,
  chooseNext,
  chooseWildSkill,
  openBattle,
  resolveTurn,
  startBattle,
  type BattleEvent,
  type BattleResult,
  type BattleState,
  type TeamMember,
  type WildSpec,
} from './battle';
import type { Rng } from './rng';

/** 一场的结果，从挑战方看：attacker 挑战方赢，defender 防守方赢，draw 平局（30 回合打不完）。 */
export type PvpResult = 'attacker' | 'defender' | 'draw';

/** 回放的一步：开战（openBattle 的事件）、一个回合（resolveTurn）、倒下后选下一只（chooseNext）。 */
export interface PvpStep {
  kind: 'open' | 'turn' | 'next';
  events: BattleEvent[];
}

/** 回放画面需要的一只精灵的样子（maxHp 是开战时的最大体力，回放里没有 BattleState，体力条按它和事件累加）。 */
export interface PvpFighterView {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  shiny: boolean;
  maxHp: number;
}

export interface PvpRecord {
  startedAt: number;
  attacker: PvpFighterView[]; // 按上场顺序（队伍顺序）
  defender: PvpFighterView[]; // 按替补顺序：第一只先上场，倒下后依次顶上
  steps: PvpStep[];
  result: PvpResult;
  turns: number;
}

/** 一方的一只：队员数据（技能、阶段、个体差异）和闪光（只用于画面）。 */
export interface PvpEntrant {
  member: TeamMember;
  shiny: boolean;
}

/** 一方的人数限制：1 到 3 只（队伍和防守队都是这个上限，TEAM_SIZE）。 */
const MIN_SIDE = 1;
const MAX_SIDE = 3;

/**
 * S18：双方都由 AI 代打。挑战方放在引擎的 player 一方，防守方放在 wild 一方（替补席最多 2 只）。
 * startBattle（捕捉机会 0）→ openBattle → 循环：needSwitch 时 chooseNext 选第一只活着的；否则 player 一方用
 * chooseWildSkill(在场的那只, rng, bannedSkill(state, 'player')) 选技能 resolveTurn。
 * 结果映射：win → attacker，lose → defender，timeout → draw。其他结果不可能出现，出现时抛错。
 * 每一步的事件按顺序记进 steps，第一步是 open。两边都 1–3 只，否则抛 RangeError。
 */
export function simulatePvp(
  attacker: PvpEntrant[],
  defender: PvpEntrant[],
  now: number,
  rng: Rng,
): PvpRecord {
  return runPvp(attacker, defender, now, rng).record;
}

/**
 * 和 simulatePvp 一样打完一场，另外返回引擎的最终状态（线上事故要按它算打掉了 Boss 多少体力）。
 * 随机数的取用顺序和 simulatePvp 完全一样。
 * prepare（可选）在开战之后、上场效果之前调整双方的状态：值班室用它把上一关剩下的体力和处理方案带进这一场。
 */
export function runPvp(
  attacker: PvpEntrant[],
  defender: PvpEntrant[],
  now: number,
  rng: Rng,
  prepare?: (state: BattleState) => BattleState,
): { record: PvpRecord; final: BattleState } {
  checkSide(attacker, '挑战方');
  checkSide(defender, '防守方');

  const wild: WildSpec[] = defender.map((entrant) => ({
    creatureId: entrant.member.creatureId,
    level: entrant.member.level,
    traits: entrant.member.traits,
    stage: entrant.member.stage,
    skills: entrant.member.skills,
    uid: entrant.member.uid,
  }));
  const started = startBattle(
    attacker.map((entrant) => entrant.member),
    wild,
    0,
    now,
    rng,
  );
  const prepared = prepare === undefined ? started : prepare(started);

  const opened = openBattle(prepared, rng);
  const steps: PvpStep[] = [{ kind: 'open', events: opened.events }];
  let state = opened.state;
  while (state.result === null) {
    if (state.needSwitch) {
      const index = state.player.findIndex((fighter) => fighter.hp > 0);
      if (index < 0) throw new Error('PvP：需要换人，但没有活着的精灵');
      const next = chooseNext(state, index, rng);
      steps.push({ kind: 'next', events: next.events });
      state = next.state;
      continue;
    }
    const me = state.player[state.active];
    const banned = bannedSkill(state, 'player');
    const skill = chooseWildSkill(me, rng, banned);
    // 借用检查：只剩禁用的那一招时照常用（和野生方一样，见 chooseWildSkill）。resolveTurn 会拒绝禁用的招式，
    // 所以这时先把「上一招」清掉再出招（借用检查只看它）。
    // TODO(规则待定): 文档没写挑战方只剩禁用招式时怎么办，这里按野生方的做法：照常用。
    const playable = skill === banned ? withoutLastSkill(state) : state;
    const turn = resolveTurn(playable, { kind: 'skill', skill }, rng);
    steps.push({ kind: 'turn', events: turn.events });
    state = turn.state;
  }

  const record: PvpRecord = {
    startedAt: now,
    attacker: attacker.map((entrant, index) => viewOf(entrant, started.player[index].stats.hp)),
    defender: defender.map((entrant, index) =>
      viewOf(entrant, index === 0 ? started.wild.stats.hp : started.wildBench[index - 1].stats.hp),
    ),
    steps,
    result: resultOf(state.result),
    turns: state.turn,
  };
  return { record, final: state };
}

/** 当前在场的我方精灵的「上一招」清掉（只影响借用检查），其他不动。 */
function withoutLastSkill(state: BattleState): BattleState {
  return {
    ...state,
    player: state.player.map((fighter, index) =>
      index === state.active ? { ...fighter, lastSkill: null } : fighter,
    ),
  };
}

function checkSide(entrants: readonly PvpEntrant[], label: string): void {
  if (entrants.length < MIN_SIDE || entrants.length > MAX_SIDE) {
    throw new RangeError(`${label}需要 ${MIN_SIDE}–${MAX_SIDE} 只，收到 ${entrants.length} 只`);
  }
}

function viewOf(entrant: PvpEntrant, maxHp: number): PvpFighterView {
  return {
    uid: entrant.member.uid,
    creatureId: entrant.member.creatureId,
    level: entrant.member.level,
    stage: entrant.member.stage,
    shiny: entrant.shiny,
    maxHp,
  };
}

/** 引擎的结局映射到挑战方视角的结果。PvP 里不会出现捕捉、逃跑（没有这些行动），出现就是程序错误。 */
function resultOf(result: BattleResult | null): PvpResult {
  switch (result) {
    case 'win':
      return 'attacker'; // 防守方（野生一侧）全部倒下
    case 'lose':
      return 'defender'; // 挑战方全部倒下
    case 'timeout':
      return 'draw';
    default:
      throw new Error(`PvP 不可能出现的结局：${String(result)}`);
  }
}
