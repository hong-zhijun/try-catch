import { describe, expect, it } from 'vitest';
import { areas } from './areas';

describe('电梯编号（U1 4.1）', () => {
  it('每个区域的 code 不重复，group 只有 building 和 virtual', () => {
    expect(new Set(areas.map((area) => area.code)).size).toBe(areas.length);
    for (const area of areas) {
      expect(['building', 'virtual']).toContain(area.group);
    }
  });

  it('同一组里 rank 不重复（否则电梯排序没有确定的顺序）', () => {
    for (const group of ['building', 'virtual'] as const) {
      const ranks = areas.filter((area) => area.group === group).map((area) => area.rank);
      expect(new Set(ranks).size, group).toBe(ranks.length);
    }
  });

  it('文档 4.1 的编号和分组（3F、18F、B2 是实体楼层；IDE、WEB、云是虚拟空间）', () => {
    const byId = Object.fromEntries(areas.map((area) => [area.id, area]));
    expect(byId['floor-3']).toMatchObject({ code: '3F', group: 'building', rank: 3 });
    expect(byId.startup).toMatchObject({ code: '18F', group: 'building', rank: 18 });
    expect(byId.legacy).toMatchObject({ code: 'B2', group: 'building', rank: -2 });
    expect(byId.ide).toMatchObject({ code: 'IDE', group: 'virtual', rank: 1 });
    expect(byId.browser).toMatchObject({ code: 'WEB', group: 'virtual', rank: 2 });
    expect(byId.cloud).toMatchObject({ code: '云', group: 'virtual', rank: 3 });
  });
});
