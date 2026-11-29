import { describe, expect, it } from 'vitest';
import { bundleText } from '../core/supply';
import { findGym, type GymTierDef } from '../data/gyms';
import {
  earnedBadges,
  firstClearText,
  leaderInitial,
  levelRangeText,
  lockReasonText,
  medalTitle,
  opponentCaption,
  resetText,
  usageText,
} from './gym-view';

/** 本地时间的毫秒数（游戏时钟的口径：按玩家本地时区拆）。2026-11-30 是周一，2026-12-02 是周三，2026-12-06 是周日。 */
function at(year: number, month: number, day: number, hour: number, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute).getTime();
}

describe('usageText（G17）', () => {
  it('今天 N / 3 次 · 本周 M / 10 次', () => {
    expect(usageText({ dayLeft: 2, weekLeft: 7 })).toBe(
      '今天还能挑战 2 / 3 次 · 本周 7 / 10 次',
    );
  });
});

describe('resetText：次数用完时的恢复时间（G17）', () => {
  it('没用完为 null', () => {
    expect(resetText({ dayLeft: 2, weekLeft: 4 }, at(2026, 12, 2, 12))).toBeNull();
  });

  it('只是今天用完：晚上写明天 6:00', () => {
    expect(resetText({ dayLeft: 0, weekLeft: 5 }, at(2026, 12, 2, 22))).toBe('明天 6:00 恢复');
  });

  it('只是今天用完，凌晨 6:00 之前：算前一天，写今天 6:00', () => {
    expect(resetText({ dayLeft: 0, weekLeft: 5 }, at(2026, 12, 2, 3))).toBe('今天 6:00 恢复');
  });

  it('周次用完写下周一，不管今天还有没有', () => {
    expect(resetText({ dayLeft: 3, weekLeft: 0 }, at(2026, 12, 2, 12))).toBe(
      '下周一 6:00 恢复',
    );
  });

  it('今天和本周都用完写下周一', () => {
    expect(resetText({ dayLeft: 0, weekLeft: 0 }, at(2026, 12, 6, 23))).toBe('下周一 6:00 恢复');
  });

  it('周一 6:00 之前周次用完：本周还没过完上一周，写今天 6:00', () => {
    expect(resetText({ dayLeft: 0, weekLeft: 0 }, at(2026, 11, 30, 3))).toBe('今天 6:00 恢复');
  });
});

describe('lockReasonText：锁住的原因（G17）', () => {
  it('上一轮没通过：先通过上一轮', () => {
    expect(lockReasonText('locked-tier', findGym('qa'), 2)).toBe('先通过一面');
    expect(lockReasonText('locked-tier', findGym('ops'), 3)).toBe('先通过二面');
  });

  it('CTO 没开：名单从 requires 生成', () => {
    expect(lockReasonText('locked-gym', findGym('cto'), 1)).toBe(
      '先拿到测试、运维、产品经理、架构师的一面徽章',
    );
  });

  it('没锁住为 null', () => {
    expect(lockReasonText('open', findGym('qa'), 1)).toBeNull();
    expect(lockReasonText('cleared', findGym('qa'), 1)).toBeNull();
  });
});

describe('levelRangeText：等级范围（G17）', () => {
  it('三只里最低到最高', () => {
    expect(levelRangeText(findGym('qa').tiers[1])).toBe('Lv.15–18');
    expect(levelRangeText(findGym('qa').tiers[2])).toBe('Lv.28–31');
  });

  it('三只一样高只写一个', () => {
    const def: GymTierDef = {
      members: [
        { creatureId: '001', level: 20 },
        { creatureId: '002', level: 20 },
        { creatureId: '003', level: 20 },
      ],
      stage: 'alpha',
      reward: 5,
      firstClear: {},
    };
    expect(levelRangeText(def)).toBe('Lv.20');
  });
});

describe('firstClearText：首通奖励那一行（G18）', () => {
  const qa = findGym('qa');

  it('这一轮还没通过过：写奖励和徽章', () => {
    expect(firstClearText(qa, 1, 0)).toBe('首通：Exception ×3 · 铜徽章');
  });

  it('通过过（或更高）：写已领', () => {
    expect(firstClearText(qa, 1, 1)).toBe('首通奖励已领');
    expect(firstClearText(qa, 1, 3)).toBe('首通奖励已领');
  });

  it('二面的徽章是银', () => {
    expect(firstClearText(qa, 2, 1)).toBe(`首通：${bundleText(qa.tiers[2].firstClear)} · 银徽章`);
  });
});

describe('medalTitle：徽章的 title（G2）', () => {
  it('没有得到写未得到', () => {
    expect(medalTitle(findGym('qa'), 0)).toBe('测试 · 未得到');
  });

  it('测试 · 银（二面）', () => {
    expect(medalTitle(findGym('qa'), 2)).toBe('测试 · 银（二面）');
  });

  it('铜对应一面，金对应终面', () => {
    expect(medalTitle(findGym('architect'), 1)).toBe('架构师 · 铜（一面）');
    expect(medalTitle(findGym('cto'), 3)).toBe('CTO · 金（终面）');
  });
});

describe('opponentCaption：对方工牌上方的一行（G19）', () => {
  const qa = findGym('qa');

  it('第 index + 1 只 / 3 只', () => {
    expect(opponentCaption(qa, 1, 0)).toBe('测试 · 一面 · 第 1 / 3 只');
    expect(opponentCaption(qa, 1, 1)).toBe('测试 · 一面 · 第 2 / 3 只');
  });

  it('打完最后一只时不写成第 4 只', () => {
    expect(opponentCaption(qa, 1, 3)).toBe('测试 · 一面 · 第 3 / 3 只');
  });
});

describe('leaderInitial：馆主立绘缺图时的字（G2）', () => {
  it('职位的第一个字，CTO 是 C', () => {
    expect(leaderInitial('测试')).toBe('测');
    expect(leaderInitial('产品经理')).toBe('产');
    expect(leaderInitial('CTO')).toBe('C');
    expect(leaderInitial('')).toBe('');
  });
});

describe('earnedBadges：同事页的徽章（G21）', () => {
  it('只留得到的（1 以上），按道馆的配置顺序', () => {
    expect(
      earnedBadges({ qa: 0, ops: 1, pm: 0, architect: 3, cto: 0 }),
    ).toEqual([
      { gymId: 'ops', level: 1 },
      { gymId: 'architect', level: 3 },
    ]);
  });

  it('一个都没有时是空数组', () => {
    expect(earnedBadges({ qa: 0, ops: 0, pm: 0, architect: 0, cto: 0 })).toEqual([]);
  });
});
