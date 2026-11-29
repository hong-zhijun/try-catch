import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { createWorld, forceSpawn, type WorldState } from '../../../core/world';
import { areas, type AreaDef, type AreaId } from '../../../data/areas';
import { encounterCountByArea } from '../home/summary';
import { ElevatorPanel } from './ElevatorPanel';
import styles from './ElevatorPanel.module.css';
import { elevatorGroups, switchArrow } from './elevator-order';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function areaById(id: AreaId): AreaDef {
  const area = areas.find((item) => item.id === id);
  if (area === undefined) {
    throw new Error(`没有区域 ${id}`);
  }
  return area;
}

function renderPanel(world: WorldState, caughtCount: number, current: AreaId = 'floor-3'): string {
  return renderToStaticMarkup(
    <ElevatorPanel
      current={current}
      caughtCount={caughtCount}
      encounters={encounterCountByArea(world, caughtCount)}
      onChoose={() => {}}
    />,
  );
}

describe('ElevatorPanel 的遭遇红点（原 AreaTabs 的三条测试）', () => {
  it('未开放的区域有遭遇也不显示红点（调试面板能在未开放的地点强刷）', () => {
    // IDE 内部要 5 种才开放，这里只有 0 种，编辑区却强行刷出了一只精灵
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(renderPanel(world, 0)).not.toContain(styles.dot);
  });

  it('已开放的区域有遭遇时显示红点', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(renderPanel(world, 5)).toContain(styles.dot);
  });

  it('3F 研发部已开放，它的遭遇照常显示红点', () => {
    const world = forceSpawn(createWorld(NOW), 'workspace', '001', NOW, createRng(1)).world;
    expect(renderPanel(world, 0)).toContain(styles.dot);
  });
});

describe('ElevatorPanel 的按钮', () => {
  it('当前区域的按钮 aria-pressed="true"，其他的是 false', () => {
    const html = renderPanel(createWorld(NOW), 5, 'ide');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(areas.length - 1);
    // 按钮的无障碍名称写的是 IDE 内部
    expect(html).toContain('aria-label="IDE 内部，这会儿没动静"');
  });

  it('未开放区域的 aria-label 带「未开放」和进度', () => {
    const html = renderPanel(createWorld(NOW), 1);
    expect(html).toContain('aria-label="IDE 内部，未开放，已收集 1 / 5 种"');
    expect(html).toContain('aria-label="云上数据中心，未开放，已收集 1 / 20 种"');
  });

  it('有遭遇的已开放区域，名称里写出处数', () => {
    const world = forceSpawn(createWorld(NOW), 'workspace', '001', NOW, createRng(1)).world;
    expect(renderPanel(world, 0)).toContain('aria-label="3F 研发部，1 处有动静"');
  });

  it('两组：实体楼层、虚拟空间，各自的按钮都在', () => {
    const html = renderPanel(createWorld(NOW), 0);
    expect(html).toContain('aria-label="实体楼层"');
    expect(html).toContain('aria-label="虚拟空间"');
    expect(html.match(/aria-pressed=/g)).toHaveLength(areas.length);
  });
});

describe('电梯排序（纯函数）', () => {
  it('电脑端竖排：每组从高到低（18F、3F、B2；云、WEB、IDE）', () => {
    const [building, virtual] = elevatorGroups(areas, false);
    expect(building.areas.map((area) => area.code)).toEqual(['18F', '3F', 'B2']);
    expect(virtual.areas.map((area) => area.code)).toEqual(['云', 'WEB', 'IDE']);
  });

  it('手机端横排：每组从低到高（B2、3F、18F；IDE、WEB、云）', () => {
    const [building, virtual] = elevatorGroups(areas, true);
    expect(building.areas.map((area) => area.code)).toEqual(['B2', '3F', '18F']);
    expect(virtual.areas.map((area) => area.code)).toEqual(['IDE', 'WEB', '云']);
  });

  it('实体楼层在前，虚拟空间在后，标题照常', () => {
    const groups = elevatorGroups(areas, false);
    expect(groups.map((group) => group.title)).toEqual(['实体楼层', '虚拟空间']);
  });
});

describe('切换箭头（纯函数）', () => {
  const floor3 = areaById('floor-3');
  const startup = areaById('startup');
  const legacy = areaById('legacy');
  const ide = areaById('ide');
  const browser = areaById('browser');
  const cloud = areaById('cloud');

  it('同一组内，目标比原来高 ▲，低 ▼', () => {
    expect(switchArrow(floor3, startup)).toBe('up');
    expect(switchArrow(floor3, legacy)).toBe('down');
    expect(switchArrow(ide, browser)).toBe('up');
    expect(switchArrow(cloud, ide)).toBe('down');
  });

  it('跨组不显示箭头，第一次进页面（没有原来的区域）也不显示', () => {
    expect(switchArrow(floor3, ide)).toBeNull();
    expect(switchArrow(ide, floor3)).toBeNull();
    expect(switchArrow(undefined, floor3)).toBeNull();
  });

  it('切到同一个区域不显示箭头', () => {
    expect(switchArrow(floor3, floor3)).toBeNull();
  });
});
