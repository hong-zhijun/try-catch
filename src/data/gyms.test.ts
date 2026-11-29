import { describe, expect, it } from 'vitest';
import { creatures } from './creatures';
import {
  badgeName,
  findGym,
  GYM_IDS,
  gymBackground,
  gymConfig,
  gyms,
  tierName,
  type GymTier,
} from './gyms';
import { learnsetOf } from './learnsets';
import { editors } from './traits';

const TIERS: GymTier[] = [1, 2, 3];
/** 不用来做道馆馆主的特殊机制（G2）。按 special 字段判断，不看编号。差一虫只影响捕捉，可以用。 */
const BANNED_SPECIALS = ['race-twins', 'deadlock', 'null-pointer', 'tick-slime', 'starter'];

function creatureOf(id: string) {
  const creature = creatures.find((c) => c.id === id);
  if (creature === undefined) {
    throw new Error(`找不到精灵 ${id}`);
  }
  return creature;
}

describe('道馆配置（10 文档第 5 节）', () => {
  it('5 座道馆，编号和 GYM_IDS 一致，每座 3 轮，每轮 3 只', () => {
    expect(gyms.map((gym) => gym.id)).toEqual(['qa', 'ops', 'pm', 'architect', 'cto']);
    expect(GYM_IDS).toEqual(['qa', 'ops', 'pm', 'architect', 'cto']);
    for (const gym of gyms) {
      for (const tier of TIERS) {
        expect(gym.tiers[tier].members).toHaveLength(3);
      }
    }
  });

  it('每只馆主精灵的编号都存在，并且 special 字段不是不能用的机制', () => {
    for (const gym of gyms) {
      for (const tier of TIERS) {
        for (const member of gym.tiers[tier].members) {
          const creature = creatureOf(member.creatureId);
          expect(BANNED_SPECIALS).not.toContain(creature.special);
        }
      }
    }
  });

  it('同一座道馆，每轮的最低等级都比上一轮的最高等级高', () => {
    for (const gym of gyms) {
      for (const tier of [1, 2] as const) {
        const prevMax = Math.max(...gym.tiers[tier].members.map((m) => m.level));
        const nextMin = Math.min(...gym.tiers[(tier + 1) as GymTier].members.map((m) => m.level));
        expect(nextMin).toBeGreaterThan(prevMax);
      }
    }
  });

  it('主打族群在每轮的成员里占多数（至少 2 只）', () => {
    for (const gym of gyms) {
      for (const tier of TIERS) {
        const same = gym.tiers[tier].members.filter(
          (m) => creatureOf(m.creatureId).family === gym.family,
        );
        expect(same.length, `${gym.leader} ${tierName(tier)}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('写了 skills 的，每个技能都是这只精灵在某个编辑器下能学的', () => {
    for (const gym of gyms) {
      for (const tier of TIERS) {
        for (const member of gym.tiers[tier].members) {
          for (const skill of member.skills ?? []) {
            const learnable = editors.some((editor) =>
              learnsetOf(member.creatureId, editor).some((entry) => entry.skill === skill),
            );
            expect(learnable, `${member.creatureId} 学不会 ${skill}`).toBe(true);
          }
        }
      }
    }
  });

  it('发布阶段：按对战模拟逐轮调过（10 文档 G13），同一座道馆后一轮不低于前一轮', () => {
    const order = ['alpha', 'beta', 'rc', 'stable', 'lts'];
    for (const gym of gyms) {
      const ranks = TIERS.map((tier) => order.indexOf(gym.tiers[tier].stage));
      expect(ranks.every((rank) => rank >= 0)).toBe(true);
      expect(ranks[1]).toBeGreaterThanOrEqual(ranks[0]);
      expect(ranks[2]).toBeGreaterThanOrEqual(ranks[1]);
    }
  });

  it('每次赢的复用点：一面 5、二面 12、终面 25；CTO ×1.5 向下取整是 7、18、37', () => {
    for (const gym of gyms) {
      const rewards = TIERS.map((tier) => gym.tiers[tier].reward);
      expect(rewards).toEqual(gym.id === 'cto' ? [7, 18, 37] : [5, 12, 25]);
    }
  });

  it('首通奖励：一面 异常 ×3、二面 全量 ×2、终面 万能 ×1，每座道馆一样', () => {
    for (const gym of gyms) {
      expect(gym.tiers[1].firstClear).toEqual({ exception: 3 });
      expect(gym.tiers[2].firstClear).toEqual({ throwable: 2 });
      expect(gym.tiers[3].firstClear).toEqual({ 'catch-all': 1 });
    }
  });

  it('CTO 要先拿到另外四座的一面徽章才开放；其他道馆没有开放条件', () => {
    expect(findGym('cto').requires).toEqual({
      gyms: ['qa', 'ops', 'pm', 'architect'],
      tier: 1,
    });
    for (const id of ['qa', 'ops', 'pm', 'architect'] as const) {
      expect(findGym(id).requires).toBeUndefined();
    }
  });

  it('每座道馆有馆主名、风格说明和三句台词（G15）', () => {
    for (const gym of gyms) {
      expect(gym.leader.length).toBeGreaterThan(0);
      expect(gym.style.length).toBeGreaterThan(0);
      expect(gym.lines.intro.length).toBeGreaterThan(0);
      expect(gym.lines.win.length).toBeGreaterThan(0);
      expect(gym.lines.lose.length).toBeGreaterThan(0);
    }
    expect(findGym('qa').lines.intro).toBe('这个需求我先提 30 个 Bug。');
    expect(findGym('cto').leader).toBe('CTO');
  });
});

describe('次数、轮次和名称的配置（G6–G8、G11）', () => {
  it('每天 3 次、每周 10 次，周一起算，轮次叫一面、二面、终面', () => {
    expect(gymConfig.dailyLimit).toBe(3);
    expect(gymConfig.weeklyLimit).toBe(10);
    expect(gymConfig.weekStartDay).toBe(1);
    expect([1, 2, 3].map((tier) => tierName(tier as GymTier))).toEqual(['一面', '二面', '终面']);
  });

  it('徽章名：没有、铜、银、金', () => {
    expect([0, 1, 2, 3].map((level) => badgeName(level as 0 | 1 | 2 | 3))).toEqual([
      '无',
      '铜',
      '银',
      '金',
    ]);
  });

  it('场景背景文件名是 gym-{道馆 id}', () => {
    expect(gymBackground('architect')).toBe('gym-architect');
  });

  it('找不到的道馆编号抛错', () => {
    expect(() => findGym('nope' as 'qa')).toThrow(RangeError);
  });
});
