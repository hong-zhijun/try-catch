/**
 * 战斗数值模拟（B2 第 3 节）：用贪心 AI 跑一批不走捕捉的战斗，输出三张 Markdown 表。
 *
 * 用法：npm run sim（一分钟以内）。随机数用固定种子，结果可复现。
 * 贪心 AI 只在这个脚本里用，不放进 src/core。
 *
 * 引擎的野生方在技能里随机挑，贪心选中的技能没法直接传进去，所以每回合把野生方的
 * skills 临时缩成贪心选中的那一个，引擎就只会用它。
 *
 * 个体差异（B8）：每只参战精灵随机一套（缩进、作息、编辑器），和真实遭遇一样；等级到 20 的编辑器技能也进出战池。
 * 作息只在开战时间落在窗口内时生效，模拟的开战时间是中午，所以作息不影响结果。
 */
import {
  bannedSkill,
  chooseNext,
  effectivenessAgainst,
  openBattle,
  resolveTurn,
  startBattle,
} from '../src/core/battle';
import type { BattleResult, BattleState, Fighter, TeamMember } from '../src/core/battle';
import { rollTraits, type Traits } from '../src/core/individual';
import { createRng } from '../src/core/rng';
import type { Rng } from '../src/core/rng';
import { defaultLoadout, findSkill } from '../src/core/stats';
import { creatures } from '../src/data/creatures';
import { families } from '../src/data/families';
import { rarities } from '../src/data/rarities';
import { spawnConfig } from '../src/data/spawn-config';
import type { CreatureDef, RarityId } from '../src/data/types';

const SEED = 20260101;
/**
 * 开战时的游戏时间：2026-11-25 周三 12:00。时段效果（028 的 15–16 点、029 的 19–06 点、033 的周五）
 * 都不在窗口内，结果反映的是战斗数值本身（B6a）。
 */
const SIM_NOW = new Date(2026, 10, 25, 12, 0).getTime();
/** 第 1、2 张表的等级。 */
const LEVEL = 30;
/** 每对精灵的场数，一半交换先后。 */
const PAIR_GAMES = 200;
/** 第 3 张表每只野生精灵的场数。 */
const WILD_GAMES = 200;
/** 野战的玩家队伍：从候选里随机抽这么多只。 */
const TEAM_SIZE = 3;
const TEAM_RARITIES: RarityId[] = ['debug', 'info'];
/** 贪心 AI：体力低于这个比例就用 heal。 */
const HEAL_THRESHOLD = 0.4;
/** 胜率在这个区间之外的，第 1 张表标 ⚠。 */
const WARN_LOW = 0.3;
const WARN_HIGH = 0.7;
const RARITY_ORDER: RarityId[] = ['debug', 'info', 'warn', 'error', 'fatal'];
/** 第 2 张表指定的 5 对：前者克制后者（B2 第 3 节）。 */
const CONTROL_PAIRS: [string, string][] = [
  ['026', '001'],
  ['001', '011'],
  ['011', '021'],
  ['021', '030'],
  ['030', '026'],
];

/** 一只参战的精灵：编号、等级、个体差异和出战技能（defaultLoadout，D18；编辑器技能按个体差异进池，B8）。 */
interface Entry {
  creatureId: string;
  level: number;
  traits: Traits;
  loadout: string[];
}

function entryOf(def: CreatureDef, level: number, rng: Rng): Entry {
  const traits = rollTraits(rng);
  return { creatureId: def.id, level, traits, loadout: defaultLoadout(def.id, level, traits) };
}

function creatureById(id: string): CreatureDef {
  const def = creatures.find((c) => c.id === id);
  if (!def) throw new Error(`找不到精灵 ${id}`);
  return def;
}

/** 野生等级：稀有度野生等级区间的中值，四舍五入取整。 */
function wildLevelOf(rarity: RarityId): number {
  const [lo, hi] = spawnConfig.wildLevel[rarity];
  return Math.round((lo + hi) / 2);
}

/**
 * 贪心 AI：体力低于阈值且有 heal 技能时用 heal；
 * 否则选「威力 × 命中 / 100 × 克制倍率」最大的技能（同分取靠前的）。
 * banned 是借用检查禁止的技能（B6b，014 在场时），不选它；出战技能至少有 2 个，所以总有可选的。
 * 只看威力的贪心不会选分身、拖会这类威力为 0 的技能（它们的分数是 0）。
 */
function greedySkill(entry: Entry, self: Fighter, foe: Fighter, banned: string | null): string {
  const legal = entry.loadout.filter((id) => id !== banned);
  if (self.hp < self.stats.hp * HEAL_THRESHOLD) {
    const heal = legal.find((id) => (findSkill(id).effects ?? []).some((e) => e.kind === 'heal'));
    if (heal !== undefined) return heal;
  }
  let best = legal[0];
  let bestScore = -1;
  for (const id of legal) {
    const skill = findSkill(id);
    const score = ((skill.power * skill.accuracy) / 100) * effectivenessAgainst(id, foe.family);
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

/** 跑一场不走捕捉的战斗，只打到一方倒下或超时。team 按队伍顺序。 */
function simulate(
  team: Entry[],
  wildEntry: Entry,
  rng: Rng,
): { result: BattleResult; turns: number } {
  const members: TeamMember[] = team.map((e, i) => ({
    uid: `m${i}`,
    creatureId: e.creatureId,
    level: e.level,
    stage: 'alpha',
    traits: e.traits,
    skills: e.loadout,
  }));
  let state: BattleState = startBattle(
    members,
    [{ creatureId: wildEntry.creatureId, level: wildEntry.level, traits: wildEntry.traits }],
    0,
    SIM_NOW,
    rng,
  );
  // 上场效果（B6a）：开战时结算一次，和界面一样
  state = openBattle(state, rng).state;
  while (state.result === null) {
    if (state.needSwitch) {
      const to = state.player.findIndex((f) => f.hp > 0);
      state = chooseNext(state, to, rng).state;
      continue;
    }
    const me = state.player[state.active];
    const mine = greedySkill(team[state.active], me, state.wild, bannedSkill(state, 'player'));
    const theirs = greedySkill(wildEntry, state.wild, me, bannedSkill(state, 'wild'));
    state = { ...state, wild: { ...state.wild, skills: [theirs] } };
    state = resolveTurn(state, { kind: 'skill', skill: mine }, rng).state;
  }
  const result = state.result;
  if (result === null) throw new Error('战斗没有结束');
  return { result, turns: state.turn };
}

/** 两只精灵（都是 LEVEL 级）各打 games 场，一半交换先后。超时不算任何一方的胜场，单独记作平局。 */
function duel(
  a: CreatureDef,
  b: CreatureDef,
  games: number,
  rng: Rng,
): { aWins: number; bWins: number; draws: number } {
  let aWins = 0;
  let bWins = 0;
  let draws = 0;
  for (let g = 0; g < games; g++) {
    const aIsPlayer = g < games / 2;
    const [me, foe] = aIsPlayer ? [a, b] : [b, a];
    const { result } = simulate([entryOf(me, LEVEL, rng)], entryOf(foe, LEVEL, rng), rng);
    if (result === 'timeout') {
      draws += 1;
    } else if ((result === 'win') === aIsPlayer) {
      aWins += 1;
    } else {
      bWins += 1;
    }
  }
  return { aWins, bWins, draws };
}

/** 从候选里不重复地随机抽 TEAM_SIZE 只。 */
function pickTeam(pool: CreatureDef[], rng: Rng): CreatureDef[] {
  const rest = [...pool];
  const team: CreatureDef[] = [];
  for (let i = 0; i < TEAM_SIZE; i++) {
    team.push(rest.splice(rng.int(0, rest.length - 1), 1)[0]);
  }
  return team;
}

interface Table {
  header: string[];
  rows: string[][];
}

/** 第 1 张表：同稀有度内所有精灵两两对打，列出每只的总胜率（另列平局率，超时的场次）。 */
function table1(): Table {
  const rng = createRng(SEED + 1);
  const rows: string[][] = [];
  for (const rarity of RARITY_ORDER) {
    const group = creatures.filter((c) => c.rarity === rarity);
    const wins: Record<string, number> = {};
    const draws: Record<string, number> = {};
    const games: Record<string, number> = {};
    for (const c of group) {
      wins[c.id] = 0;
      draws[c.id] = 0;
      games[c.id] = 0;
    }
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        const pair = duel(a, b, PAIR_GAMES, rng);
        wins[a.id] += pair.aWins;
        wins[b.id] += pair.bWins;
        draws[a.id] += pair.draws;
        draws[b.id] += pair.draws;
        games[a.id] += PAIR_GAMES;
        games[b.id] += PAIR_GAMES;
      }
    }
    for (const c of group) {
      const rate = wins[c.id] / games[c.id];
      const flag = rate < WARN_LOW || rate > WARN_HIGH ? '⚠' : '';
      rows.push([
        rarities[rarity].label,
        c.id,
        c.name,
        families[c.family].name,
        pct(rate),
        pct(draws[c.id] / games[c.id]),
        flag,
      ]);
    }
  }
  return {
    header: ['稀有度', '编号', '名称', '族群', '总胜率', '平局率', '标记'],
    rows,
  };
}

/** 第 2 张表：族群克制的 5 对，列出克制方胜率。 */
function table2(): Table {
  const rng = createRng(SEED + 2);
  const rows: string[][] = [];
  for (const [strongId, weakId] of CONTROL_PAIRS) {
    const strong = creatureById(strongId);
    const weak = creatureById(weakId);
    const { aWins, draws } = duel(strong, weak, PAIR_GAMES, rng);
    rows.push([
      `${strong.id} ${strong.name}（${families[strong.family].name}）`,
      `${weak.id} ${weak.name}（${families[weak.family].name}）`,
      pct(aWins / PAIR_GAMES),
      pct(draws / PAIR_GAMES),
    ]);
  }
  return { header: ['克制方', '被克制方', '克制方胜率', '平局率'], rows };
}

/** 第 3 张表：随机 DEBUG/INFO 队伍（等级 = 野生等级）对每只可野生的精灵，统计回合数和胜率。 */
function table3(): Table {
  const rng = createRng(SEED + 3);
  const pool = creatures.filter((c) => TEAM_RARITIES.includes(c.rarity));
  const rows: string[][] = [];
  for (const wildDef of creatures.filter((c) => c.wild)) {
    const level = wildLevelOf(wildDef.rarity);
    const wildEntry = entryOf(wildDef, level, rng);
    let wins = 0;
    let timeouts = 0;
    let turnSum = 0;
    for (let g = 0; g < WILD_GAMES; g++) {
      const team = pickTeam(pool, rng).map((c) => entryOf(c, level, rng));
      const { result, turns } = simulate(team, wildEntry, rng);
      turnSum += turns;
      if (result === 'win') wins += 1;
      if (result === 'timeout') timeouts += 1;
    }
    rows.push([
      `${wildDef.id} ${wildDef.name}`,
      rarities[wildDef.rarity].label,
      String(level),
      (turnSum / WILD_GAMES).toFixed(1),
      pct(wins / WILD_GAMES),
      pct(timeouts / WILD_GAMES),
    ]);
  }
  return {
    header: ['野生精灵', '稀有度', '野生等级', '平均回合数', '我方胜率', '平局率'],
    rows,
  };
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function printTable(title: string, table: Table): void {
  console.log(`### ${title}`);
  console.log('');
  console.log(`| ${table.header.join(' | ')} |`);
  console.log(`| ${table.header.map(() => '---').join(' | ')} |`);
  for (const row of table.rows) console.log(`| ${row.join(' | ')} |`);
  console.log('');
}

function main(): void {
  printTable(
    `1. 同稀有度同等级胜率（Lv.${LEVEL}，每对 ${PAIR_GAMES} 场，交换先后各一半；⚠ = 胜率不在 30%–70% 之间）`,
    table1(),
  );
  printTable(`2. 族群克制（Lv.${LEVEL}，每组 ${PAIR_GAMES} 场）`, table2());
  printTable(
    `3. 野战回合数（${TEAM_SIZE} 只随机 DEBUG/INFO 队伍，等级 = 野生等级，每只野生 ${WILD_GAMES} 场）`,
    table3(),
  );
}

main();
