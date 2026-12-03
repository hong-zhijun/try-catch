/**
 * 压测演练场（v0.6）的纯逻辑：波次敌方生成、连接池回血、状态流转、计分与里程碑结算。
 * 战斗复用异步 PvP 引擎（双方 AI 代打）；随机数只从 rng 取，时间只用传入的 now。
 */
import { creatures } from '../data/creatures';
import {
  isStressSpikeWave,
  stressConfig,
  stressPointsFor,
  stressQpsForWave,
  stressWaveLevel,
  stressWaveStage,
  type StressEnemySpec,
} from '../data/stress-config';
import type { BlockBundle } from '../data/supply-config';
import type { CreatureDef, RarityId } from '../data/types';
import type { Traits } from './individual';
import { runPvp, type PvpEntrant, type PvpRecord } from './pvp';
import { createRng, type Rng } from './rng';
import type { SaveV10 } from './save';
import { calcStats, defaultLoadout } from './stats';
import { membersOf } from './team';

/** 一局压测的状态：open 进行中，wiped 502 熔断，left 主动熔断收工，completed 打通封顶波次。 */
export type StressStatus = 'open' | 'wiped' | 'left' | 'completed';

/** 一局压测的存档无关状态（服务器落库，客户端只读）。 */
export interface StressState {
  waves: number;
  qps: number;
  hp: Record<string, number>;
  fallen: string[];
  rounds: number;
  status: StressStatus;
}

/** 第 wave 波（1 起）的确定性随机种子。 */
export function stressWaveSeed(runSeed: number, wave: number): number {
  return (runSeed + wave * 7919) >>> 0;
}

/** 个体的体力上限（计入等级、阶段与个体差异）。 */
export function stressMaxHpOf(save: SaveV10, uid: string): number | null {
  const item = save.collection.find((ind) => ind.uid === uid);
  return item === undefined ? null : calcStats(item.creatureId, item.level, item.stage, item.traits).hp;
}

/** 开局：编队里每只记满体力，从 0 波 0 QPS 起步。 */
export function initialStressState(save: SaveV10, lineup: readonly string[]): StressState {
  const hp: Record<string, number> = {};
  for (const uid of lineup) {
    const max = stressMaxHpOf(save, uid);
    if (max === null) {
      throw new Error(`压测编队里的个体不存在：${uid}`);
    }
    hp[uid] = max;
  }
  return {
    waves: 0,
    qps: 0,
    hp,
    fallen: [],
    rounds: 0,
    status: 'open',
  };
}

/** 当前还能上场的个体：按编队顺序跳过倒下的，最多 battleTeam 只。 */
export function activeStressUidsOf(state: StressState, lineup: readonly string[]): string[] {
  return lineup
    .filter((uid) => !state.fallen.includes(uid) && (state.hp[uid] ?? 0) > 0)
    .slice(0, stressConfig.battleTeam);
}

/** 某一波（1 起）候选池允许的稀有度集合。 */
function allowedRaritiesOf(wave: number): readonly RarityId[] {
  if (isStressSpikeWave(wave)) {
    return stressConfig.spikeRarities;
  }
  for (const band of stressConfig.rarityBands) {
    if (wave <= band.upToWave) {
      return band.rarities;
    }
  }
  return stressConfig.spikeRarities;
}

/** 按权重从非空候选池抽取一只精灵。 */
function pickByWeight(pool: readonly CreatureDef[], rng: Rng): CreatureDef {
  const total = pool.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
  let roll = rng.next() * total;
  for (const item of pool) {
    roll -= Math.max(1, item.weight);
    if (roll < 0) {
      return item;
    }
  }
  return pool[pool.length - 1];
}

/**
 * 用给定随机数源抽取第 wave 波（1 起）的 3 只敌方精灵。
 * 尖峰波从 error/fatal 野生池抽取，其余波次按波次稀有度梯度从 wild 精灵池抽取。
 */
export function rollStressWaveEnemies(
  rng: Rng,
  wave: number,
  catalog: readonly CreatureDef[] = creatures,
): StressEnemySpec[] {
  const wildPool = catalog.filter((c) => c.wild);
  const basePool = wildPool.length > 0 ? wildPool : catalog;
  if (basePool.length === 0) {
    throw new Error('精灵配置池为空，无法生成压测波次');
  }
  const rarities = allowedRaritiesOf(wave);
  const filtered = basePool.filter((c) => rarities.includes(c.rarity));
  const pool = filtered.length > 0 ? filtered : basePool;

  const level = stressWaveLevel(wave);
  const stage = stressWaveStage(wave);
  const enemies: StressEnemySpec[] = [];
  for (let i = 0; i < stressConfig.enemyCount; i++) {
    const picked = pickByWeight(pool, rng);
    enemies.push({ creatureId: picked.id, level, stage });
  }
  return enemies;
}

/** 预览某局（runSeed）第 wave 波（1 起）的敌方阵容，与实际开打完全一致。 */
export function previewStressWaveEnemies(
  runSeed: number,
  wave: number,
  catalog: readonly CreatureDef[] = creatures,
): StressEnemySpec[] {
  return rollStressWaveEnemies(createRng(stressWaveSeed(runSeed, wave)), wave, catalog);
}

function entrantsOfEnemies(wave: number, specs: readonly StressEnemySpec[]): PvpEntrant[] {
  const traits = stressConfig.traits as Traits;
  return specs.map((spec, index) => ({
    member: {
      uid: `stress-w${wave}-${index}`,
      creatureId: spec.creatureId,
      level: spec.level,
      stage: spec.stage,
      traits,
      skills: defaultLoadout(spec.creatureId, spec.level, traits),
    },
    shiny: false,
  }));
}

export interface StressFight {
  record: PvpRecord;
  state: StressState;
  won: boolean;
  /** 本场冲击的波次（1 起）。 */
  wave: number;
  /** 本场冲击的目标 QPS。 */
  qps: number;
  /** 连接池回收为全体存活队员回复的总体力。 */
  healed: number;
  enemies: StressEnemySpec[];
}

/**
 * 冲击下一波 QPS：先从 rng 抽出本波 3 只敌方（与 previewStressWaveEnemies 同源），再模拟对战。
 * - 获胜且未达 maxWaves：waves + 1、qps 更新，存活队员自动回复 25% 最大体力（记总回复量 healed），状态保持 open。
 * - 获胜且到达 maxWaves：waves = maxWaves、状态变为 completed，不需再回血（healed = 0）。
 * - 战败或超时平局：状态变为 wiped，保留此前已扛过的 waves 与 qps。
 */
export function runStressWave(
  save: SaveV10,
  lineup: readonly string[],
  state: StressState,
  now: number,
  rng: Rng,
  catalog: readonly CreatureDef[] = creatures,
): StressFight {
  if (state.status !== 'open' || state.waves >= stressConfig.maxWaves) {
    throw new Error('当前压测已结束，不能继续冲击下一波');
  }
  const active = activeStressUidsOf(state, lineup);
  if (active.length === 0) {
    throw new Error('没有能上场的精灵');
  }

  const wave = state.waves + 1;
  const targetQps = stressQpsForWave(wave);
  const enemies = rollStressWaveEnemies(rng, wave, catalog);
  const team: PvpEntrant[] = membersOf(save, active).map((member) => ({ member, shiny: false }));
  const defenders = entrantsOfEnemies(wave, enemies);

  const { record, final } = runPvp(team, defenders, now, rng, (battle) => ({
    ...battle,
    player: battle.player.map((fighter) => {
      const uid = fighter.uid ?? '';
      const hp = Math.max(1, Math.min(state.hp[uid] ?? fighter.stats.hp, fighter.stats.hp));
      return { ...fighter, hp };
    }),
  }));

  const hp = { ...state.hp };
  for (const fighter of final.player) {
    if (fighter.uid !== null) {
      hp[fighter.uid] = Math.max(0, Math.floor(fighter.hp));
    }
  }
  const fainted = final.player
    .filter((fighter) => fighter.hp <= 0 && fighter.uid !== null)
    .map((fighter) => fighter.uid as string);
  const fallen = [...state.fallen, ...fainted.filter((uid) => !state.fallen.includes(uid))];
  const rounds = state.rounds + record.turns;

  const won = record.result === 'attacker';
  if (!won) {
    return {
      record,
      state: { ...state, hp, fallen, rounds, status: 'wiped' },
      won: false,
      wave,
      qps: targetQps,
      healed: 0,
      enemies,
    };
  }

  const done = wave >= stressConfig.maxWaves;
  let healed = 0;
  if (!done) {
    for (const uid of lineup) {
      if (fallen.includes(uid)) continue;
      const before = hp[uid] ?? 0;
      if (before <= 0) continue;
      const max = stressMaxHpOf(save, uid);
      if (max === null) continue;
      const after = Math.min(max, before + Math.floor(max * stressConfig.healRatio));
      hp[uid] = after;
      healed += after - before;
    }
  }

  return {
    record,
    state: {
      waves: wave,
      qps: targetQps,
      hp,
      fallen,
      rounds,
      status: done ? 'completed' : 'open',
    },
    won: true,
    wave,
    qps: targetQps,
    healed,
    enemies,
  };
}

/** 计分：已过波数、峰值 QPS、编队剩余体力百分比、累计回合数。 */
export function stressScore(
  save: SaveV10,
  lineup: readonly string[],
  state: StressState,
): { waves: number; qps: number; hpPercent: number; rounds: number } {
  let totalMax = 0;
  let totalHp = 0;
  for (const uid of lineup) {
    const max = stressMaxHpOf(save, uid);
    if (max === null) continue;
    totalMax += max;
    totalHp += Math.max(0, Math.min(max, state.hp[uid] ?? 0));
  }
  return {
    waves: state.waves,
    qps: state.qps,
    hpPercent: totalMax === 0 ? 0 : Math.floor((totalHp / totalMax) * 100),
    rounds: state.rounds,
  };
}

/** 结算奖励：按已扛波数给复用点，并叠加上本次新达成的首通里程碑捕获块。 */
export function stressReward(
  waves: number,
  newlyClaimedWaves: readonly number[],
): { blocks: BlockBundle; points: number } {
  const blocks: BlockBundle = {};
  for (const wave of newlyClaimedWaves) {
    const milestone = stressConfig.milestones.find((item) => item.wave === wave);
    if (milestone === undefined) continue;
    for (const [id, amount] of Object.entries(milestone.blocks) as [keyof BlockBundle, number][]) {
      blocks[id] = (blocks[id] ?? 0) + amount;
    }
  }
  return {
    blocks,
    points: stressPointsFor(waves),
  };
}
