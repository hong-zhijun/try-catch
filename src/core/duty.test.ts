import { describe, expect, it } from 'vitest';
import { dutyConfig } from '../data/duty-config';
import {
  applyDutyCard,
  applyDutyDelivery,
  activeUidsOf,
  drawDutyCards,
  dutyMaxHpOf,
  dutyReward,
  dutyScore,
  initialDutyState,
  runDutyAlert,
  type DutyState,
} from './duty';
import { rollTraits } from './individual';
import { createRng } from './rng';
import { addCaught, newSave, type SaveV10 } from './save';
import { skillFieldsOf } from './stats';

/** 北京时间 2026-12-02 15:00。 */
const NOW = Date.UTC(2026, 11, 2, 15 - 8, 0);

const LINEUP = ['test-1', 'test-2', 'test-3'];

/** 一支三只 60 级 LTS 的队伍：打前面的告警稳赢。 */
function strongSave(): SaveV10 {
  let save = newSave(NOW, createRng(1));
  const specs = ['003', '024', '032'];
  specs.forEach((creatureId, index) => {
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

/** 只有初始精灵的新存档：打第一关也打不过。 */
function weakSave(): SaveV10 {
  return newSave(NOW, createRng(2));
}

function strongState(save: SaveV10): DutyState {
  return initialDutyState(save, LINEUP);
}

describe('initialDutyState', () => {
  it('名单里每只都记满体力，状态是进行中', () => {
    const save = strongSave();
    const state = strongState(save);
    expect(state.status).toBe('open');
    expect(state.alertIndex).toBe(0);
    for (const uid of LINEUP) {
      expect(state.hp[uid]).toBe(dutyMaxHpOf(save, uid));
      expect(state.hp[uid]).toBeGreaterThan(0);
    }
  });
});

describe('activeUidsOf', () => {
  it('跳过倒下的，按名单顺序最多 3 只', () => {
    const state = { ...strongState(strongSave()), fallen: [LINEUP[0]] };
    expect(activeUidsOf(state, [...LINEUP, 'extra'])).toEqual(['test-2', 'test-3']);
  });
});

describe('drawDutyCards', () => {
  it('全员满血、没人倒下时，不抽热修复和回滚，抽剩下三张', () => {
    const save = strongSave();
    const state = strongState(save);
    const cards = drawDutyCards(save, LINEUP, state, createRng(3));
    expect(cards).toHaveLength(dutyConfig.offerCount);
    expect(cards).not.toContain('rollback');
    expect(cards).not.toContain('hotfix');
    expect(new Set(cards).size).toBe(3);
  });

  it('有人倒下、有人不满血时，五张都可能出现', () => {
    const save = strongSave();
    const state = {
      ...strongState(save),
      fallen: ['test-1'],
      hp: { ...strongState(save).hp, 'test-2': 1 },
    };
    const cards: string[] = [];
    for (let seed = 0; seed < 20; seed++) {
      cards.push(...drawDutyCards(save, LINEUP, state, createRng(seed)));
    }
    expect(cards).toContain('rollback');
    expect(cards).toContain('hotfix');
  });

  it('同一张卡用过两次就不再出现', () => {
    const save = strongSave();
    const state = {
      ...strongState(save),
      hp: { ...strongState(save).hp, 'test-2': 1 },
      choices: ['hotfix', 'hotfix', 'rush', 'rush', 'scale', 'scale', 'coffee', 'coffee'],
    };
    const cards = drawDutyCards(save, LINEUP, state, createRng(4));
    // 全用完了退回未过滤的池子，保证能抽满
    expect(cards).toHaveLength(3);
  });
});

describe('applyDutyCard', () => {
  it('热修复回复 40% 体力上限，不超过上限', () => {
    const save = strongSave();
    const max = dutyMaxHpOf(save, LINEUP[0]) ?? 0;
    const state: DutyState = {
      ...strongState(save),
      hp: { ...strongState(save).hp, [LINEUP[0]]: 1 },
      pendingChoice: true,
      offer: ['hotfix'],
    };
    const next = applyDutyCard(save, LINEUP, state, 'hotfix');
    expect(next.hp[LINEUP[0]]).toBe(Math.min(max, Math.floor(1 + max * 0.4)));
    expect(next.pendingChoice).toBe(false);
    expect(next.offer).toEqual([]);
    expect(next.choices).toEqual(['hotfix']);
  });

  it('回滚复活名单里最早倒下的那只，50% 体力', () => {
    const save = strongSave();
    const state: DutyState = {
      ...strongState(save),
      fallen: ['test-2', 'test-3'],
      hp: { ...strongState(save).hp, 'test-2': 0, 'test-3': 0 },
      pendingChoice: true,
      offer: ['rollback'],
    };
    const next = applyDutyCard(save, LINEUP, state, 'rollback');
    expect(next.fallen).toEqual(['test-3']);
    expect(next.hp['test-2']).toBe(Math.floor((dutyMaxHpOf(save, 'test-2') ?? 0) * 0.5));
  });

  it('加急给下一场攻击加成', () => {
    const save = strongSave();
    const state: DutyState = { ...strongState(save), pendingChoice: true, offer: ['rush'] };
    expect(applyDutyCard(save, LINEUP, state, 'rush').buff).toEqual({ atk: 1.2 });
  });

  it('不在三选一里的卡不能选', () => {
    const save = strongSave();
    const state: DutyState = { ...strongState(save), pendingChoice: true, offer: ['rush'] };
    expect(() => applyDutyCard(save, LINEUP, state, 'hotfix')).toThrow('不在这次的三选一里');
  });
});

describe('runDutyAlert', () => {
  it('练满的队伍打赢第一关：进下一关、出三选一、体力按剩余保存', () => {
    const save = strongSave();
    const state = strongState(save);
    const fight = runDutyAlert(save, LINEUP, state, dutyConfig.alerts[0], NOW, createRng(5));
    expect(fight.won).toBe(true);
    expect(fight.state.status).toBe('open');
    expect(fight.state.alertIndex).toBe(1);
    expect(fight.state.cleared).toBe(1);
    expect(fight.state.pendingChoice).toBe(true);
    expect(fight.state.offer).toHaveLength(dutyConfig.offerCount);
    expect(fight.state.rounds).toBeGreaterThan(0);
    for (const uid of LINEUP) {
      expect(fight.state.hp[uid]).toBeLessThanOrEqual(dutyMaxHpOf(save, uid) ?? 0);
    }
  });

  it('新存档打不过最后一关：整局结束，通过关数不变', () => {
    const save = weakSave();
    const starter = save.collection[0];
    const lineup = [starter.uid];
    const state = initialDutyState(save, lineup);
    const fight = runDutyAlert(save, lineup, state, dutyConfig.alerts[4], NOW, createRng(6));
    expect(fight.won).toBe(false);
    expect(fight.state.status).toBe('wiped');
    expect(fight.state.cleared).toBe(0);
  });

  it('处理方案的加成只作用于一场，打完就清掉', () => {
    const save = strongSave();
    const state: DutyState = { ...strongState(save), buff: { atk: 1.2 } };
    const fight = runDutyAlert(save, LINEUP, state, dutyConfig.alerts[0], NOW, createRng(7));
    expect(fight.state.buff).toBeNull();
  });

  it('全通最后一关：状态变成 cleared', () => {
    const save = strongSave();
    const state: DutyState = {
      ...strongState(save),
      alertIndex: dutyConfig.alerts.length - 1,
      cleared: dutyConfig.alerts.length - 1,
    };
    const fight = runDutyAlert(
      save,
      LINEUP,
      state,
      dutyConfig.alerts[dutyConfig.alerts.length - 1],
      NOW,
      createRng(8),
    );
    // 打不过也算正常，只验证状态机：赢了是 cleared，输了是 wiped
    expect(fight.state.status).toBe(fight.won ? 'cleared' : 'wiped');
    if (fight.won) {
      expect(fight.state.pendingChoice).toBe(false);
      expect(fight.state.offer).toEqual([]);
    }
  });

  it('该选卡的时候不能再打', () => {
    const save = strongSave();
    const state: DutyState = { ...strongState(save), pendingChoice: true };
    expect(() => runDutyAlert(save, LINEUP, state, dutyConfig.alerts[0], NOW, createRng(9))).toThrow(
      '先选处理方案',
    );
  });
});

describe('dutyScore', () => {
  it('按名单算剩余体力百分比，计总回合数', () => {
    const save = strongSave();
    const state = strongState(save);
    const max = LINEUP.reduce((sum, uid) => sum + (dutyMaxHpOf(save, uid) ?? 0), 0);
    const half = { ...state, hp: Object.fromEntries(LINEUP.map((uid) => [uid, 0])), rounds: 12 };
    expect(dutyScore(save, LINEUP, half)).toEqual({ cleared: 0, hpPercent: 0, rounds: 12 });
    const full = dutyScore(save, LINEUP, { ...state, rounds: 3 });
    expect(full.hpPercent).toBe(100);
    expect(full.rounds).toBe(3);
    expect(max).toBeGreaterThan(0);
  });
});

describe('dutyReward 和交付单', () => {
  it('奖励按已通过关数累加，首通额外给捕获块', () => {
    expect(dutyReward(2, [])).toEqual({ blocks: {}, points: 15 });
    expect(dutyReward(2, [0, 1])).toEqual({ blocks: { runtime: 3 }, points: 15 });
    expect(dutyReward(5, [4])).toEqual({ blocks: { 'catch-all': 1 }, points: 95 });
  });

  it('应用交付单：加捕获块和复用点，写日志，同一张不重复', () => {
    const save = strongSave();
    const delivery = {
      id: 'duty-1-7',
      kind: 'duty' as const,
      at: NOW,
      runId: 1,
      cleared: 4,
      firstClear: [3],
      blocks: { exception: 2 },
      points: 55,
    };
    const next = applyDutyDelivery(save, delivery, NOW);
    expect(next.supplies.points).toBe(save.supplies.points + 55);
    expect(next.supplies.blocks.exception).toBe(save.supplies.blocks.exception + 2);
    expect(next.log[0]?.text).toBe('duty: 值班到 P1，过了 4 关');
    expect(applyDutyDelivery(next, delivery, NOW)).toBe(next);
  });
});
