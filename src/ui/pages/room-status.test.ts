import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import { createWorld, forceSpawn } from '../../core/world';
import { buildRoomStatuses, roomSummary } from './room-status';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

describe('buildRoomStatuses', () => {
  it('只算传入的地点，记录里只有这些键', () => {
    const rooms = buildRoomStatuses(createWorld(NOW), NOW, ['editor', 'cache']);
    expect(Object.keys(rooms).sort()).toEqual(['cache', 'editor']);
    expect(rooms.editor.kind).toBe('waiting');
  });

  it('有遭遇的地点显示还剩几分钟', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    const rooms = buildRoomStatuses(world, NOW, ['editor']);
    expect(rooms.editor).toMatchObject({ kind: 'encounter', minutesLeft: 60 });
  });
});

describe('roomSummary', () => {
  it('三种状态的无障碍文字', () => {
    expect(roomSummary({ kind: 'encounter', key: 'k', minutesLeft: 12 })).toBe(
      '有动静，还剩 12 分钟',
    );
    expect(roomSummary({ kind: 'waiting', refreshInMs: 0 })).toMatch(/^下次刷新 /);
    expect(roomSummary({ kind: 'empty', refreshInMs: 0 })).toMatch(/^这会儿没人 · /);
  });
});
