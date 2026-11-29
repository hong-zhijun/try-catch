import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { createWorld, forceSpawn } from '../../../core/world';
import { areas, type AreaDef } from '../../../data/areas';
import { locations } from '../../../data/locations';
import { buildRoomStatuses } from '../room-status';
import { AreaPlan } from './AreaPlan';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function areaById(id: AreaDef['id']): AreaDef {
  const area = areas.find((item) => item.id === id);
  if (area === undefined) {
    throw new Error(`没有区域 ${id}`);
  }
  return area;
}

describe('AreaPlan（通用平面图）', () => {
  it('每个房间一个可点的热区，无障碍名称带上状态；有遭遇的房间有红笔圈文字', () => {
    const ide = areaById('ide');
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    const rooms = buildRoomStatuses(world, NOW, ide.locations);
    const html = renderToStaticMarkup(
      <AreaPlan
        area={ide}
        rooms={rooms}
        date="2026-11-26"
        slot="上午搬砖时段"
        onRoomClick={() => {}}
      />,
    );

    expect(html).toContain('aria-label="IDE 内部平面图"');
    expect(html.match(/role="button"/g)).toHaveLength(ide.locations.length);
    expect(html).toContain('aria-label="编辑区：有动静，还剩 60 分钟"');
    for (const location of ide.locations) {
      expect(html).toContain(`${locations[location].name}：`);
    }
  });

  it('区域便签写着区域名、一句简介和野生等级加成', () => {
    const ide = areaById('ide');
    const rooms = buildRoomStatuses(createWorld(NOW), NOW, ide.locations);
    const html = renderToStaticMarkup(
      <AreaPlan area={ide} rooms={rooms} date="2026-11-26" slot="上午" onRoomClick={() => {}} />,
    );
    expect(html).toContain(ide.blurb);
    expect(html).toContain(`+${ide.levelBonus}`);
    expect(html).toContain('野生等级');
  });

  it('没有框的地点（3F 之外的区域都有框）不画', () => {
    const ide = areaById('ide');
    const rooms = buildRoomStatuses(createWorld(NOW), NOW, ide.locations);
    const bare: AreaDef = { ...ide, locations: [...ide.locations, 'workspace'] };
    const html = renderToStaticMarkup(
      <AreaPlan area={bare} rooms={rooms} date="2026-11-26" slot="上午" onRoomClick={() => {}} />,
    );
    expect(html.match(/role="button"/g)).toHaveLength(ide.locations.length);
  });
});
