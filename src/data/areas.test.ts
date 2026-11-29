import { describe, expect, it } from 'vitest';
import { areas, type AreaId } from './areas';
import { locations } from './locations';
import type { LocationId } from './types';

const PLAN_WIDTH = 1040;
const PLAN_HEIGHT = 470;

describe('区域配置（areas.ts 与 locations.ts 一致）', () => {
  it('每个地点恰好属于一个区域，并且和 locations[x].area 一致', () => {
    const owner = new Map<LocationId, AreaId>();
    for (const area of areas) {
      for (const location of area.locations) {
        expect(owner.has(location), `${location} 出现在两个区域里`).toBe(false);
        owner.set(location, area.id);
      }
    }
    expect([...owner.keys()].sort()).toEqual((Object.keys(locations) as LocationId[]).sort());
    for (const location of Object.keys(locations) as LocationId[]) {
      expect(locations[location].area).toBe(owner.get(location));
    }
  });

  it('区域编号唯一，解锁门槛第一个是 0，之后严格递增', () => {
    expect(new Set(areas.map((area) => area.id)).size).toBe(areas.length);
    expect(areas[0].unlockAt).toBe(0);
    for (let i = 1; i < areas.length; i++) {
      expect(areas[i].unlockAt).toBeGreaterThan(areas[i - 1].unlockAt);
    }
  });

  it('每个区域有一句简介，不超过 24 个字', () => {
    for (const area of areas) {
      expect(area.blurb.length, `${area.id} 的简介`).toBeGreaterThan(0);
      expect(area.blurb.length, `${area.id} 的简介`).toBeLessThanOrEqual(24);
    }
  });

  it('有 layout 的区域，每个地点都有框，且框在 1040 × 470 里', () => {
    for (const area of areas) {
      if (area.layout === undefined) {
        continue;
      }
      for (const location of area.locations) {
        const box = area.layout[location];
        expect(box, `${area.id} 的 ${location} 没有框`).toBeDefined();
        if (box === undefined) {
          continue;
        }
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(PLAN_WIDTH);
        expect(box.y + box.height).toBeLessThanOrEqual(PLAN_HEIGHT);
      }
    }
  });
});
