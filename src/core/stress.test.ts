import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import {
  isStressSpikeWave,
  stressConfig,
  stressPointsFor,
  stressQpsForWave,
  stressWaveLevel,
  stressWaveStage,
} from '../data/stress-config';
import { applyDelivery, type StressDelivery } from './delivery';
import { rollTraits } from './individual';
import { createRng } from './rng';
import { addCaught, newSave, type SaveV10 } from './save';
import { findCreature } from './spawn';
import { skillFieldsOf } from './stats';
import {
  activeStressUidsOf,
  initialStressState,
  previewStressWaveEnemies,
  runStressWave,
  stressMaxHpOf,
  stressReward,
  stressScore,
  stressWaveSeed,
  type StressState,
} from './stress';

/** 北京时间 2026-12-03 15:00。 */
const NOW = Date.UTC(2026, 11, 3, 15 - 8, 0);
const LINEUP = ['stress-1', 'stress-2', 'stress-3'];

function strongSave(): SaveV10 {
  let save = newSave(NOW, createRng(1));
  const ids = creatures
    .filter((c) => c.wild && (c.rarity === 'error' || c.rarity === 'fatal'))
    .slice(0, 3)
    .map((c) => c.id);
  ids.forEach((creatureId, index) => {
    const traits = rollTraits(createRng(100 + index));
    save = addCaught(save, {
      uid: LINEUP[index],
      creatureId,
      level: 60,
      exp: 0,
      stage: 'lts',
      traits,
      shiny: false,
      caughtAt: NOW,
      location: 'workspace',
      reviewed: true,
      ...skillFieldsOf(creatureId, 60, traits),
    });
  });
  return save;
}

function weakSave(): SaveV10 {
  return newSave(NOW, createRng(2));
}

describe('stress-config 波次与梯度曲线', () => {
  it('QPS 随波次严格递增，关键锚点与配置吻合', () => {
    expect(stressQpsForWave(0)).toBe(0);
    expect(stressQpsForWave(1)).toBe(100);
    expect(stressQpsForWave(2)).toBe(250);
    expect(stressQpsForWave(3)).toBe(500);
    expect(stressQpsForWave(5)).toBe(2_000);
    expect(stressQpsForWave(6)).toBe(3_500);
    expect(stressQpsForWave(10)).toBe(25_000);
    expect(stressQpsForWave(15)).toBe(100_000);
    expect(stressQpsForWave(20)).toBe(500_000);
    expect(stressQpsForWave(25)).toBe(1_000_000);
    for (let w = 2; w <= stressConfig.maxWaves; w++) {
      expect(stressQpsForWave(w)).toBeGreaterThan(stressQpsForWave(w - 1));
    }
  });

  it('等级从 Lv.8 平滑升到 Lv.50，阶段随波次从 alpha 到 lts 递进', () => {
    expect(stressWaveLevel(1)).toBe(8);
    expect(stressWaveLevel(stressConfig.maxWaves)).toBe(50);
    for (let w = 2; w <= stressConfig.maxWaves; w++) {
      expect(stressWaveLevel(w)).toBeGreaterThanOrEqual(stressWaveLevel(w - 1));
    }
    expect(stressWaveStage(1)).toBe('alpha');
    expect(stressWaveStage(6)).toBe('beta');
    expect(stressWaveStage(11)).toBe('rc');
    expect(stressWaveStage(16)).toBe('stable');
    expect(stressWaveStage(25)).toBe('lts');
  });

  it('每逢 5 的倍数波次判定为流量尖峰波', () => {
    expect(isStressSpikeWave(1)).toBe(false);
    expect(isStressSpikeWave(4)).toBe(false);
    expect(isStressSpikeWave(5)).toBe(true);
    expect(isStressSpikeWave(10)).toBe(true);
    expect(isStressSpikeWave(15)).toBe(true);
    expect(isStressSpikeWave(20)).toBe(true);
    expect(isStressSpikeWave(25)).toBe(true);
  });
});

describe('previewStressWaveEnemies 敌方阵容生成', () => {
  it('相同 runSeed 与 wave 生成完全一致的 3 只野生精灵，尖峰波仅抽 error/fatal', () => {
    const seed = 42_001;
    const wave1a = previewStressWaveEnemies(seed, 1);
    const wave1b = previewStressWaveEnemies(seed, 1);
    expect(wave1a).toEqual(wave1b);
    expect(wave1a).toHaveLength(3);
    for (const enemy of wave1a) {
      const def = findCreature(enemy.creatureId);
      expect(def.wild).toBe(true);
      expect(['debug', 'info']).toContain(def.rarity);
      expect(enemy.level).toBe(8);
      expect(enemy.stage).toBe('alpha');
    }

    for (const spikeWave of [5, 10, 15, 20, 25]) {
      const spikeEnemies = previewStressWaveEnemies(seed, spikeWave);
      expect(spikeEnemies).toHaveLength(3);
      for (const enemy of spikeEnemies) {
        const def = findCreature(enemy.creatureId);
        expect(def.wild).toBe(true);
        expect(['error', 'fatal']).toContain(def.rarity);
      }
    }
  });
});

describe('initialStressState 与 activeStressUidsOf', () => {
  it('开局满体力、0 波 0 QPS，跳过已倒下的队员', () => {
    const save = strongSave();
    const state = initialStressState(save, LINEUP);
    expect(state).toMatchObject({
      waves: 0,
      qps: 0,
      fallen: [],
      rounds: 0,
      status: 'open',
    });
    for (const uid of LINEUP) {
      expect(state.hp[uid]).toBe(stressMaxHpOf(save, uid));
    }
    expect(activeStressUidsOf({ ...state, fallen: [LINEUP[1]] }, LINEUP)).toEqual([
      LINEUP[0],
      LINEUP[2],
    ]);
  });
});

describe('runStressWave 对战与连接池回收', () => {
  it('打赢后波数 +1、QPS 更新，存活伤员回复 25% 最大体力，已倒下的不复活', () => {
    const save = strongSave();
    const base = initialStressState(save, LINEUP);
    const max2 = stressMaxHpOf(save, LINEUP[1]) ?? 100;
    const max3 = stressMaxHpOf(save, LINEUP[2]) ?? 100;
    const state: StressState = {
      ...base,
      hp: {
        [LINEUP[0]]: 0,
        [LINEUP[1]]: Math.max(1, Math.floor(max2 * 0.4)),
        [LINEUP[2]]: max3,
      },
      fallen: [LINEUP[0]],
    };
    const seed = 777;
    const expectedEnemies = previewStressWaveEnemies(seed, 1);
    const fight = runStressWave(save, LINEUP, state, NOW, createRng(stressWaveSeed(seed, 1)));

    expect(fight.won).toBe(true);
    expect(fight.enemies).toEqual(expectedEnemies);
    expect(fight.wave).toBe(1);
    expect(fight.qps).toBe(100);
    expect(fight.state.waves).toBe(1);
    expect(fight.state.qps).toBe(100);
    expect(fight.state.status).toBe('open');
    expect(fight.state.fallen).toContain(LINEUP[0]);
    expect(fight.state.hp[LINEUP[0]]).toBe(0);
    expect(fight.healed).toBeGreaterThan(0);
    expect(fight.state.hp[LINEUP[1]]).toBeLessThanOrEqual(max2);
  });

  it('打通第 25 波最高封顶波次后自动变成 completed，healed 为 0', () => {
    const save = strongSave();
    const base = initialStressState(save, LINEUP);
    const state: StressState = {
      ...base,
      waves: stressConfig.maxWaves - 1,
      qps: stressQpsForWave(stressConfig.maxWaves - 1),
    };
    const fight = runStressWave(
      save,
      LINEUP,
      state,
      NOW,
      createRng(stressWaveSeed(123, stressConfig.maxWaves)),
    );
    expect(fight.won).toBe(true);
    expect(fight.state.waves).toBe(stressConfig.maxWaves);
    expect(fight.state.qps).toBe(1_000_000);
    expect(fight.state.status).toBe('completed');
    expect(fight.healed).toBe(0);
  });

  it('低练度在高压波次 502 熔断时保留此前已扛过的波数和峰值 QPS', () => {
    const save = weakSave();
    const starter = save.collection[0];
    const lineup = [starter.uid];
    const state: StressState = {
      ...initialStressState(save, lineup),
      waves: 4,
      qps: stressQpsForWave(4),
    };
    const fight = runStressWave(save, lineup, state, NOW, createRng(stressWaveSeed(99, 25)));
    // 修正：state.waves 为 4 时本场是第 5 波（Lv.15 尖峰波），1 级初始精灵必败
    expect(fight.won).toBe(false);
    expect(fight.wave).toBe(5);
    expect(fight.qps).toBe(stressQpsForWave(5));
    expect(fight.state.status).toBe('wiped');
    expect(fight.state.waves).toBe(4);
    expect(fight.state.qps).toBe(stressQpsForWave(4));
    expect(fight.healed).toBe(0);
  });
});

describe('stressScore、stressReward 与交付单应用', () => {
  it('计分按编队总剩余体力算百分比，奖励叠加新达成的首通里程碑', () => {
    const save = strongSave();
    const state = { ...initialStressState(save, LINEUP), waves: 10, qps: 25_000, rounds: 18 };
    expect(stressScore(save, LINEUP, state)).toEqual({
      waves: 10,
      qps: 25_000,
      hpPercent: 100,
      rounds: 18,
    });

    expect(stressReward(3, [3])).toEqual({
      blocks: { runtime: 2 },
      points: stressPointsFor(3),
    });
    expect(stressReward(15, [3, 6, 10, 15])).toEqual({
      blocks: { runtime: 2, exception: 2, throwable: 2, 'catch-all': 1 },
      points: stressPointsFor(15),
    });
  });

  it('应用 StressDelivery 增加捕获块与复用点，重复应用幂等', () => {
    const save = strongSave();
    const delivery: StressDelivery = {
      id: 'stress-9',
      kind: 'stress',
      at: NOW,
      runId: 9,
      waves: 10,
      qps: 25_000,
      milestones: [3, 6, 10],
      blocks: { runtime: 2, exception: 2, throwable: 2 },
      points: stressPointsFor(10),
    };
    const first = applyDelivery(save, delivery, NOW, createRng(1));
    expect(first.applied).toBe(true);
    expect(first.save.supplies.points).toBe(save.supplies.points + stressPointsFor(10));
    expect(first.save.supplies.blocks.throwable).toBe(save.supplies.blocks.throwable + 2);

    const second = applyDelivery(first.save, delivery, NOW, createRng(1));
    expect(second.applied).toBe(false);
    expect(second.save).toBe(first.save);
  });
});
