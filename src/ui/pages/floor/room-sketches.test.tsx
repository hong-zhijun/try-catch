import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { areas } from '../../../data/areas';
import type { LocationId } from '../../../data/types';
import { RoomSketch } from './room-sketches';

const BOX = { x: 0, y: 0, width: 370, height: 210 };

/** 20 个新地点（3F 的五个房间用手绘平面图，不在这里）。 */
const NEW_LOCATIONS: LocationId[] = areas
  .filter((area) => area.id !== 'floor-3')
  .flatMap((area) => area.locations);

describe('通用平面图的地点小物件', () => {
  it('新地点一共 20 个，每个都有自己的画法', () => {
    expect(NEW_LOCATIONS).toHaveLength(20);
    const drawings = new Set(
      NEW_LOCATIONS.map((location) =>
        renderToStaticMarkup(<RoomSketch location={location} box={BOX} />),
      ),
    );
    expect(drawings.size).toBe(NEW_LOCATIONS.length);
  });

  it.each(NEW_LOCATIONS)('%s 只用图形（rect、circle、path），不写文字', (location) => {
    const html = renderToStaticMarkup(<RoomSketch location={location} box={BOX} />);
    expect(html.startsWith('<g ')).toBe(true);
    expect(html).not.toContain('<text');
    expect(html).not.toContain('<image');
    expect(html.match(/<(rect|circle|path)\b/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('没有画法的地点（3F）不画', () => {
    expect(renderToStaticMarkup(<RoomSketch location="workspace" box={BOX} />)).toBe('');
  });
});
