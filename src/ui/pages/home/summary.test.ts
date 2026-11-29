import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { createWorld, forceSpawn } from '../../../core/world';
import { encounterCountByArea, totalEncounters } from './summary';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

describe('encounterCountByArea（工作台楼层巡查、电梯红点）', () => {
  it('没有遭遇时每个区域都是 0', () => {
    const counts = encounterCountByArea(createWorld(NOW), 99);
    expect(Object.values(counts).every((count) => count === 0)).toBe(true);
    expect(Object.keys(counts).sort()).toEqual(
      ['floor-3', 'ide', 'browser', 'cloud', 'startup', 'legacy'].sort(),
    );
  });

  it('未开放的区域有遭遇也记 0（IDE 内部要 5 种才开放）', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(encounterCountByArea(world, 0).ide).toBe(0);
  });

  it('已开放的区域数它的遭遇（3F 研发部一直开放）', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(encounterCountByArea(world, 5).ide).toBe(1);
    const onFloor = forceSpawn(createWorld(NOW), 'workspace', '001', NOW, createRng(1)).world;
    expect(encounterCountByArea(onFloor, 0)['floor-3']).toBe(1);
  });

  it('总数是各个开放区域的遭遇数之和', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    const withWorkspace = forceSpawn(world, 'workspace', '001', NOW, createRng(2)).world;
    expect(totalEncounters(encounterCountByArea(withWorkspace, 5))).toBe(2);
    expect(totalEncounters(encounterCountByArea(withWorkspace, 0))).toBe(1);
  });
});
