import { describe, expect, it } from 'vitest';
import { findGym, type GymTier } from '../data/gyms';
import { createRng } from './rng';
import { newSave, type SaveV10 } from './save';
import {
  canChallenge,
  challengeLogText,
  gameWeek,
  gymOpponents,
  gymUsage,
  resultLogText,
  settleGym,
  startGymChallenge,
  tierState,
  type GymReport,
} from './gym';
import { gameDay } from './supply';

/** 2026 年的本地时间（月从 1 开始）。2026-11-23、11-30、12-07 都是周一。 */
function on(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}
const NOW = on(11, 30, 9);

function fresh(): SaveV10 {
  return newSave(NOW, createRng(7));
}

/** 手动设置道馆的通过记录，其他不动。 */
function withCleared(save: SaveV10, cleared: Partial<SaveV10['gym']['cleared']>): SaveV10 {
  return { ...save, gym: { ...save.gym, cleared: { ...save.gym.cleared, ...cleared } } };
}

/** 依次在给定的时间各挑战一次（每次都假设能挑战）。 */
function challengeAt(save: SaveV10, times: number[], gymId = 'qa' as const, tier: GymTier = 1) {
  return times.reduce((current, time) => startGymChallenge(current, gymId, tier, time), save);
}

describe('gameWeek（G7）', () => {
  it('周一 6:00 才算新的一周：周一 5:59 还是上一周（和 gameDay 同一套取法）', () => {
    expect(gameWeek(on(11, 30, 5, 59))).toBe(gameWeek(on(11, 29, 23, 59)));
    expect(gameWeek(on(11, 30, 6))).toBe(gameWeek(on(11, 29, 23, 59)) + 1);
  });

  it('周日深夜和下一个周一 6:00 之前是同一周；相邻两周差 1', () => {
    expect(gameWeek(on(11, 29, 23, 59))).toBe(gameWeek(on(11, 23, 6)));
    expect(gameWeek(on(11, 23, 5, 59))).toBe(gameWeek(on(11, 22, 23)));
    expect(gameWeek(on(11, 23, 6))).toBe(gameWeek(on(11, 22, 23)) + 1);
    expect(gameWeek(on(12, 7, 6)) - gameWeek(on(11, 30, 6))).toBe(1);
  });

  it('跨月、跨年也是连续的', () => {
    expect(gameWeek(on(12, 28, 12))).toBe(gameWeek(on(12, 21, 12)) + 1);
    expect(gameWeek(new Date(2027, 0, 4, 6).getTime())).toBe(gameWeek(on(12, 28, 6)) + 1);
  });
});

describe('gymUsage：次数（G6、G8）', () => {
  it('没挑战过：今天 3 次、本周 10 次', () => {
    expect(gymUsage(fresh(), NOW)).toEqual({ dayLeft: 3, weekLeft: 10 });
  });

  it('跨天计数归零：今天用的不算明天的，本周的继续算', () => {
    const save = challengeAt(fresh(), [NOW]);
    expect(gymUsage(save, NOW)).toEqual({ dayLeft: 2, weekLeft: 9 });
    expect(gymUsage(save, on(12, 1, 9))).toEqual({ dayLeft: 3, weekLeft: 9 });
  });

  it('跨周计数归零：下周一 6:00 起，每周的 10 次重新算', () => {
    const save = challengeAt(fresh(), [on(11, 30, 9)]);
    // 周日深夜还是同一周（周一挑战的那一周），今天已经是另一天了
    expect(gymUsage(save, on(12, 6, 23))).toEqual({ dayLeft: 3, weekLeft: 9 });
    expect(gymUsage(save, on(12, 7, 5, 59))).toEqual({ dayLeft: 3, weekLeft: 9 });
    expect(gymUsage(save, on(12, 7, 6))).toEqual({ dayLeft: 3, weekLeft: 10 });
  });

  it('往回拨时钟不能刷次数：记录的日子比现在晚，按已经用满', () => {
    const save = challengeAt(fresh(), [on(11, 30, 9)]);
    expect(gymUsage(save, on(11, 29, 12))).toEqual({ dayLeft: 0, weekLeft: 0 });
  });
});

describe('canChallenge：每天 3 次、每周 10 次（G6）', () => {
  it('每天 3 次的上限生效：第 4 次不能开打', () => {
    const save = challengeAt(fresh(), [on(11, 30, 9), on(11, 30, 10), on(11, 30, 11)]);
    expect(canChallenge(save, 'qa', 1, on(11, 30, 12))).toBe('今天的挑战次数用完了');
    expect(canChallenge(save, 'qa', 1, on(12, 1, 9))).toBeNull();
  });

  it('每周 10 次的上限生效：周一到周四用满 10 次后，周五不能开打，下周一恢复', () => {
    const times = [
      on(11, 30, 9),
      on(11, 30, 10),
      on(11, 30, 11),
      on(12, 1, 9),
      on(12, 1, 10),
      on(12, 1, 11),
      on(12, 2, 9),
      on(12, 2, 10),
      on(12, 2, 11),
      on(12, 3, 9),
    ];
    const save = challengeAt(fresh(), times);
    expect(gymUsage(save, on(12, 3, 12))).toEqual({ dayLeft: 2, weekLeft: 0 });
    expect(canChallenge(save, 'qa', 1, on(12, 3, 12))).toBe('本周的挑战次数用完了');
    expect(canChallenge(save, 'qa', 1, on(12, 4, 9))).toBe('本周的挑战次数用完了');
    expect(canChallenge(save, 'qa', 1, on(12, 7, 6))).toBeNull();
  });

  it('往回拨时钟后不能开打', () => {
    const save = challengeAt(fresh(), [on(11, 30, 9)]);
    expect(canChallenge(save, 'qa', 1, on(11, 29, 12))).toBe('今天的挑战次数用完了');
  });

  it('出战队伍为空时不能开打', () => {
    const save = { ...fresh(), team: [] };
    expect(canChallenge(save, 'qa', 1, NOW)).toBe('出战队伍是空的');
  });

  it('全部满足时返回 null', () => {
    expect(canChallenge(fresh(), 'qa', 1, NOW)).toBeNull();
  });
});

describe('轮次的顺序解锁（G2）', () => {
  it('一面随时可以挑战；二面要先通过一面，终面要先通过二面', () => {
    const save = fresh();
    expect(tierState(save, 'qa', 1)).toBe('open');
    expect(tierState(save, 'qa', 2)).toBe('locked-tier');
    expect(canChallenge(save, 'qa', 2, NOW)).toBe('先通过一面');
    expect(canChallenge(withCleared(save, { qa: 1 }), 'qa', 3, NOW)).toBe('先通过二面');
  });

  it('通过一面后，一面变成「已通过」（仍然可以再打），二面开放', () => {
    const save = withCleared(fresh(), { qa: 1 });
    expect(tierState(save, 'qa', 1)).toBe('cleared');
    expect(tierState(save, 'qa', 2)).toBe('open');
    expect(tierState(save, 'qa', 3)).toBe('locked-tier');
    expect(canChallenge(save, 'qa', 1, NOW)).toBeNull();
  });

  it('全部通过后三轮都是「已通过」；别的道馆不受影响', () => {
    const save = withCleared(fresh(), { qa: 3 });
    expect([1, 2, 3].map((tier) => tierState(save, 'qa', tier as GymTier))).toEqual([
      'cleared',
      'cleared',
      'cleared',
    ]);
    expect(tierState(save, 'ops', 2)).toBe('locked-tier');
  });
});

describe('CTO 的开放条件（G2）', () => {
  const others = { qa: 1, ops: 1, pm: 1, architect: 1 } as const;

  it('没有拿到另外四座的一面徽章时，CTO 三轮都锁着（先拿到其他道馆的徽章）', () => {
    const save = fresh();
    for (const tier of [1, 2, 3] as const) {
      expect(tierState(save, 'cto', tier)).toBe('locked-gym');
    }
    expect(canChallenge(save, 'cto', 1, NOW)).toBe('先拿到四座一面徽章');
  });

  it('差一座也不行', () => {
    const save = withCleared(fresh(), { qa: 1, ops: 1, pm: 1 });
    expect(tierState(save, 'cto', 1)).toBe('locked-gym');
  });

  it('四座都拿到一面徽章后，CTO 一面开放（二面还要先通过一面）', () => {
    const save = withCleared(fresh(), others);
    expect(tierState(save, 'cto', 1)).toBe('open');
    expect(tierState(save, 'cto', 2)).toBe('locked-tier');
    expect(canChallenge(save, 'cto', 1, NOW)).toBeNull();
  });

  it('别的道馆通过到二面或终面，也算拿到了一面（轮次是顺序解锁的）；只要有一座没通过就还锁着', () => {
    const higher = withCleared(fresh(), { qa: 2, ops: 1, pm: 3, architect: 1 });
    expect(tierState(higher, 'cto', 1)).toBe('open');
    const missing = withCleared(fresh(), { qa: 0, ops: 2, pm: 2, architect: 2 });
    expect(tierState(missing, 'cto', 1)).toBe('locked-gym');
  });
});

describe('startGymChallenge：开打时扣一次（G6）', () => {
  it('今天和本周各加一次，其他不动', () => {
    const save = fresh();
    const next = startGymChallenge(save, 'qa', 1, NOW);
    expect(next.gym).toEqual({
      cleared: save.gym.cleared,
      dayKey: gameDay(NOW),
      dayCount: 1,
      weekKey: gameWeek(NOW),
      weekCount: 1,
    });
    expect(next.collection).toBe(save.collection);
    expect(next.supplies).toBe(save.supplies);
  });

  it('不能开打时抛错，存档不变', () => {
    const save = fresh();
    expect(() => startGymChallenge(save, 'qa', 2, NOW)).toThrow('先通过一面');
  });
});

describe('gymOpponents：馆主的 3 只（G13、G14）', () => {
  it('按配置的编号、等级和阶段；没写技能的不填，由 startBattle 补默认技能', () => {
    const team = gymOpponents('qa', 1, createRng(3));
    expect(team.map((spec) => spec.creatureId)).toEqual(['001', '009', '002']);
    expect(team.map((spec) => spec.level)).toEqual([15, 16, 18]);
    expect(team.every((spec) => spec.stage === 'alpha')).toBe(true);
    expect(team.every((spec) => !('skills' in spec))).toBe(true);
    expect(team.every((spec) => spec.name === undefined && spec.uid === undefined)).toBe(true);
  });

  it('阶段取这一轮的配置', () => {
    const team = gymOpponents('cto', 3, createRng(3));
    expect(team.every((spec) => spec.stage === findGym('cto').tiers[3].stage)).toBe(true);
  });

  it('同一个种子结果一样', () => {
    expect(gymOpponents('ops', 2, createRng(9))).toEqual(gymOpponents('ops', 2, createRng(9)));
  });

  it('个体差异每场随机：多换几个种子，缩进、作息、编辑器不会总是一样', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      for (const spec of gymOpponents('pm', 1, createRng(seed))) {
        seen.add(JSON.stringify(spec.traits));
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('settleGym：结算（G9、G10、G11）', () => {
  it('第一次赢一面：加 5 复用点，首通给异常捕获块 ×3，徽章升到铜', () => {
    const save = fresh();
    const { save: next, report } = settleGym(save, 'qa', 1, true);
    expect(next.supplies.points).toBe(save.supplies.points + 5);
    expect(next.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 3);
    expect(next.gym.cleared.qa).toBe(1);
    expect(report).toEqual({
      won: true,
      points: 5,
      firstClear: { exception: 3 },
      badge: 1,
      badgeUpgraded: true,
    });
  });

  it('同一轮再赢：只给复用点，首通和徽章都不变', () => {
    const once = settleGym(fresh(), 'qa', 1, true).save;
    const { save: next, report } = settleGym(once, 'qa', 1, true);
    expect(next.supplies.points).toBe(once.supplies.points + 5);
    expect(next.supplies.blocks).toEqual(once.supplies.blocks);
    expect(next.gym.cleared).toEqual(once.gym.cleared);
    expect(report).toEqual({
      won: true,
      points: 5,
      firstClear: null,
      badge: 1,
      badgeUpgraded: false,
    });
  });

  it('第一次通过二面：徽章升到银，首通给全量捕获块 ×2', () => {
    const save = withCleared(fresh(), { qa: 1 });
    const { save: next, report } = settleGym(save, 'qa', 2, true);
    expect(next.supplies.points).toBe(save.supplies.points + 12);
    expect(next.supplies.blocks.throwable).toBe(save.supplies.blocks.throwable + 2);
    expect(next.gym.cleared.qa).toBe(2);
    expect(report).toMatchObject({
      points: 12,
      firstClear: { throwable: 2 },
      badge: 2,
      badgeUpgraded: true,
    });
  });

  it('再赢以前的一轮：徽章不降，不发首通', () => {
    const save = withCleared(fresh(), { qa: 2 });
    const { save: next, report } = settleGym(save, 'qa', 1, true);
    expect(next.gym.cleared.qa).toBe(2);
    expect(report).toMatchObject({ badge: 2, badgeUpgraded: false, firstClear: null, points: 5 });
  });

  it('没赢：存档原样返回，只写 report（没过）', () => {
    const save = fresh();
    const { save: next, report } = settleGym(save, 'qa', 1, false);
    expect(next).toBe(save);
    expect(report).toEqual({
      won: false,
      points: 0,
      firstClear: null,
      badge: 0,
      badgeUpgraded: false,
    });
  });

  it('CTO 一面赢得 7 复用点', () => {
    const save = fresh();
    expect(settleGym(save, 'cto', 1, true).report.points).toBe(7);
  });
});

describe('日志文案（G12）', () => {
  const won: GymReport = {
    won: true,
    points: 5,
    firstClear: { exception: 3 },
    badge: 1,
    badgeUpgraded: true,
  };

  it('开打：gym: 挑战 {馆主} {轮次}', () => {
    expect(challengeLogText('qa', 1)).toBe('gym: 挑战 测试 一面');
    expect(challengeLogText('cto', 3)).toBe('gym: 挑战 CTO 终面');
  });

  it('第一次通过：通过 + 复用点 + 首通和徽章', () => {
    expect(resultLogText('qa', 1, won)).toBe(
      'gym: 通过 测试 一面 +5 复用点 · 首通：Exception ×3 · 徽章 铜',
    );
  });

  it('再赢：只写通过和复用点', () => {
    expect(resultLogText('qa', 1, { ...won, firstClear: null, badgeUpgraded: false })).toBe(
      'gym: 通过 测试 一面 +5 复用点',
    );
  });

  it('没过：gym: 没过 {馆主} {轮次}', () => {
    const lost: GymReport = {
      won: false,
      points: 0,
      firstClear: null,
      badge: 0,
      badgeUpgraded: false,
    };
    expect(resultLogText('pm', 2, lost)).toBe('gym: 没过 产品经理 二面');
  });

  it('道馆编号写错时直接抛错', () => {
    expect(() => challengeLogText('nope' as 'qa', 1)).toThrow(RangeError);
  });
});
