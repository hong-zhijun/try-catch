import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import type { CreatureDef, LocationId, RarityId, TimeWindow } from '../data/types';
import { createRng, type Rng } from './rng';
import { candidatePool, rollDisguise, rollSpawn } from './spawn';

function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const WED = [11, 25] as const;
const THU = [11, 26] as const;
const FRI = [11, 27] as const;
const SAT = [11, 28] as const;

const ALL_DAY: TimeWindow[] = [{ start: '00:00', end: '24:00' }];

/** 测试用的小数据：所有精灵都是野生的，全天在指定地点出没。 */
function fake(id: string, rarity: RarityId, weight: number, location: LocationId = 'workspace') {
  const c: CreatureDef = {
    id,
    name: `测试${id}`,
    family: 'bug',
    rarity,
    size: 'small',
    description: '',
    habitats: [{ location, windows: ALL_DAY }],
    wild: true,
    weight,
  };
  return c;
}

/** 替换随机数源的部分方法，其余沿用固定种子的随机数。 */
function rngWith(overrides: Partial<Rng>): Rng {
  return { ...createRng(1), ...overrides };
}

function count<T>(items: readonly T[], pick: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const key = pick(item);
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

describe('candidatePool 候选池', () => {
  it('茶水间周三 09:30 只有咖啡因精和浓缩咖啡魔', () => {
    const ids = candidatePool('pantry', at(...WED, 9, 30)).map((c) => c.id);
    expect(ids).toEqual(['026', '027']);
  });

  it('茶水间周三 11:00 没有候选（空池）', () => {
    expect(candidatePool('pantry', at(...WED, 11, 0))).toEqual([]);
  });

  it('只包含野外刷新的精灵：溢出姆、空指针、Hello World 蛋都不进池；死锁双蛇 v0.3 起进机房（S32）', () => {
    const ids = candidatePool('server-room', at(...WED, 12, 0)).map((c) => c.id);
    expect(ids).toContain('006'); // 滴答姆，wild 且 24 小时出没
    expect(ids).toContain('008'); // 死锁双蛇，wild: true，机房全天
    const all = candidatePool('workspace', at(...WED, 12, 0)).map((c) => c.id);
    expect(all).toContain('001');
    expect(all).toContain('009');
    expect(all).not.toContain('010');
  });

  it('天台周五 17:00 有周五上线鬼，周四 17:00 没有；能跑神要到 19:00 才出没', () => {
    const fri = candidatePool('rooftop', at(...FRI, 17, 0)).map((c) => c.id);
    expect(fri).toEqual(['031', '032', '033']);
    const thu = candidatePool('rooftop', at(...THU, 17, 0)).map((c) => c.id);
    expect(thu).toEqual(['031', '032']);
    const sat = candidatePool('rooftop', at(...SAT, 1, 0)).map((c) => c.id);
    expect(sat).toContain('033');
    expect(sat).toContain('034');
  });
});

describe('rollSpawn 刷新', () => {
  it('候选池为空返回 null，而且不消耗随机数（空池时不判空指针）', () => {
    const rng = rngWith({
      chance: () => {
        throw new Error('空池时不应该调用 chance');
      },
    });
    expect(rollSpawn('pantry', at(...WED, 11, 0), rng)).toBeNull();
  });

  it('空指针：注入一个让 chance 返回 true 的随机数，结果是空指针的编号', () => {
    const rng = rngWith({ chance: () => true });
    expect(rollSpawn('workspace', at(...WED, 12, 0), rng)).toBe('010');
  });

  it('空指针概率判定不命中时，只会在候选池里抽', () => {
    const rng = rngWith({ chance: () => false });
    const ids = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const id = rollSpawn('pantry', at(...WED, 9, 30), rng);
      if (id) ids.add(id);
    }
    expect([...ids].sort()).toEqual(['026', '027']);
  });

  it('茶水间周三 09:30 能刷出咖啡因精或浓缩咖啡魔（种子固定，结果稳定）', () => {
    const rng = createRng(20261125);
    const results = Array.from({ length: 400 }, () => rollSpawn('pantry', at(...WED, 9, 30), rng));
    const seen = new Set(results);
    expect(seen.has('026')).toBe(true);
    expect(seen.has('027')).toBe(true);
    for (const r of results) {
      expect(['026', '027', '010']).toContain(r);
    }
  });

  it('稀有度重新分配：池里只有 INFO 和 ERROR 时，比例约为 30:5', () => {
    const catalog = [fake('a1', 'info', 1), fake('a2', 'error', 1)];
    const rng = createRng(7);
    const results = Array.from({ length: 35_000 }, () =>
      rollSpawn('workspace', at(...WED, 12, 0), rng, catalog),
    );
    const counts = count(results, (id) => String(id));
    const ratio = (counts.a1 ?? 0) / (counts.a2 ?? 1);
    expect(ratio).toBeGreaterThan(5.5);
    expect(ratio).toBeLessThan(6.5);
  });

  it('精灵权重：weight 为 2 的被抽中概率约为 weight 为 1 的两倍', () => {
    const catalog = [fake('w2', 'debug', 2), fake('w1', 'debug', 1)];
    const rng = createRng(8);
    const results = Array.from({ length: 30_000 }, () =>
      rollSpawn('workspace', at(...WED, 12, 0), rng, catalog),
    );
    const counts = count(results, (id) => String(id));
    const ratio = (counts.w2 ?? 0) / (counts.w1 ?? 1);
    expect(ratio).toBeGreaterThan(1.85);
    expect(ratio).toBeLessThan(2.15);
  });

  it('真实配置里，成群出现的警告虫（权重 2）比差一虫（权重 1）更常见', () => {
    const rng = createRng(9);
    const results = Array.from({ length: 30_000 }, () =>
      rollSpawn('workspace', at(...WED, 12, 0), rng),
    );
    const counts = count(results, (id) => String(id));
    expect(counts['001']).toBeGreaterThan(counts['009'] ?? 0);
  });

  it('只有一个稀有度时，总是抽到它', () => {
    const catalog = [fake('only', 'warn', 1)];
    const rng = createRng(10);
    for (let i = 0; i < 50; i++) {
      expect(rollSpawn('workspace', at(...WED, 12, 0), rng, catalog)).toBe('only');
    }
  });

  it('没有空指针的数据里不会刷出空指针', () => {
    const catalog = [fake('x', 'info', 1)];
    const rng = createRng(11);
    for (let i = 0; i < 2000; i++) {
      expect(rollSpawn('workspace', at(...WED, 12, 0), rng, catalog)).toBe('x');
    }
    // 真实配置里确实有空指针
    expect(creatures.some((c) => c.special === 'null-pointer')).toBe(true);
  });
});

describe('rollDisguise 脏读狐的伪装（11 文档 2.2）', () => {
  /** 一只脏读狐（特殊精灵）和几只候选：工位区两只普通、机房一只普通、一只特殊、一只非野生。 */
  const dirty = { ...fake('dirty', 'info', 1, 'workspace'), special: 'dirty-read' as const };
  const catalog: CreatureDef[] = [
    dirty,
    fake('p1', 'debug', 1, 'workspace'),
    fake('p2', 'warn', 1, 'workspace'),
    fake('p3', 'error', 1, 'server-room'),
    { ...fake('sp', 'debug', 1, 'workspace'), special: 'lost-sheep' as const },
    { ...fake('nw', 'debug', 1, 'workspace'), wild: false },
  ];

  it('同地点有普通精灵就从里面选：不选自己、特殊精灵、非野生精灵，也不选别的地点的', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const picked = rollDisguise(dirty, 'workspace', createRng(seed), catalog);
      seen.add(picked?.id ?? 'none');
    }
    expect([...seen].sort()).toEqual(['p1', 'p2']);
  });

  it('同地点没有普通精灵时，从所有普通精灵里选（不看地点）', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      seen.add(rollDisguise(dirty, 'pantry', createRng(seed), catalog)?.id ?? 'none');
    }
    expect([...seen].sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('没有任何可选的普通精灵时返回 undefined；同一个种子结果稳定', () => {
    expect(rollDisguise(dirty, 'workspace', createRng(1), [dirty])).toBeUndefined();
    expect(rollDisguise(dirty, 'workspace', createRng(5), catalog)?.id).toBe(
      rollDisguise(dirty, 'workspace', createRng(5), catalog)?.id,
    );
  });
});

describe('闹钟鸡的出没窗口（11 文档 2.2）：每个整点前后 5 分钟', () => {
  const alarm = creatures.find((c) => c.id === '103');
  const ids = (ms: number) => candidatePool('nap-pod', ms).map((c) => c.id);

  it('一共 24 个窗口，0 点的那个跨午夜写成 23:55–00:05，13:00 的是 12:55–13:05', () => {
    expect(alarm?.habitats).toHaveLength(1);
    const windows = alarm?.habitats[0].windows ?? [];
    expect(windows).toHaveLength(24);
    expect(windows).toContainEqual({ start: '23:55', end: '00:05' });
    expect(windows).toContainEqual({ start: '12:55', end: '13:05' });
  });

  it('12:54 不在候选池、12:55 和 13:04 在、13:05 不在；23:58 在；00:02 在、00:05 不在', () => {
    expect(ids(at(11, 25, 12, 54))).not.toContain('103');
    expect(ids(at(11, 25, 12, 55))).toContain('103');
    expect(ids(at(11, 25, 13, 4))).toContain('103');
    expect(ids(at(11, 25, 13, 5))).not.toContain('103');
    expect(ids(at(11, 25, 23, 58))).toContain('103');
    expect(ids(at(11, 26, 0, 2))).toContain('103');
    expect(ids(at(11, 26, 0, 5))).not.toContain('103');
  });
});
