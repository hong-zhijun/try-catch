import { describe, expect, it } from 'vitest';
import { gifts } from '../data/gift-config';
import type { GiftDef } from '../data/gift-config';
import { pendingGifts, receiveGifts } from './gift';
import { createRng } from './rng';
import { newSave } from './save';

const NOW = Date.UTC(2026, 10, 30, 8);
const fresh = () => newSave(NOW, createRng(1));

const list: GiftDef[] = [
  { id: 'a', title: '礼包甲', blocks: { runtime: 2, typo: 5 } },
  { id: 'b', title: '礼包乙', blocks: { 'catch-all': 1 } },
];

describe('pendingGifts', () => {
  it('新存档：配置里的都没收', () => {
    expect(pendingGifts(fresh(), list).map((g) => g.id)).toEqual(['a', 'b']);
  });

  it('收过的不算', () => {
    expect(pendingGifts({ ...fresh(), gifts: ['a'] }, list).map((g) => g.id)).toEqual(['b']);
  });
});

describe('receiveGifts', () => {
  it('捕获块加进库存（拼写块不记），编号记下，每个礼包一条日志', () => {
    const save = fresh();
    const { save: next, received } = receiveGifts(save, NOW, list);
    expect(received.map((g) => g.id)).toEqual(['a', 'b']);
    expect(next.supplies.blocks.runtime).toBe(save.supplies.blocks.runtime + 2);
    expect(next.supplies.blocks['catch-all']).toBe(save.supplies.blocks['catch-all'] + 1);
    expect(next.supplies.blocks.typo).toBe(save.supplies.blocks.typo);
    expect(next.gifts).toEqual(['a', 'b']);
    // 日志新的在前
    expect(next.log.slice(0, 2).map((e) => e.text)).toEqual([
      '礼包乙：万能捕获块 ×1',
      '礼包甲：运行时捕获块 ×2',
    ]);
  });

  it('复用点也能发：加到 supplies.points，日志写「复用点 +N」', () => {
    const save = fresh();
    const pointsGift: GiftDef[] = [{ id: 'p', title: '补偿', blocks: {}, points: 120 }];
    const { save: next } = receiveGifts(save, NOW, pointsGift);
    expect(next.supplies.points).toBe(save.supplies.points + 120);
    expect(next.supplies.blocks).toEqual(save.supplies.blocks);
    expect(next.log[0].text).toBe('补偿：复用点 +120');
  });

  it('只发一次：再调一次原样返回', () => {
    const once = receiveGifts(fresh(), NOW, list).save;
    const twice = receiveGifts(once, NOW, list);
    expect(twice.received).toEqual([]);
    expect(twice.save).toBe(once);
  });

  it('开服礼包每级都有，越高级越少', () => {
    const launch = gifts.find((g) => g.id === 'launch-2026-11');
    expect(launch).toBeDefined();
    const b = launch?.blocks ?? {};
    const order = [b.runtime ?? 0, b.exception ?? 0, b.throwable ?? 0, b['catch-all'] ?? 0];
    expect(order.every((n) => n > 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => y - x));
  });

  it('配置里的礼包编号不重复', () => {
    const ids = gifts.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
