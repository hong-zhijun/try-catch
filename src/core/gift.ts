/**
 * 礼包（src/data/gift-config.ts）：每份存档每个礼包只发一次，收过的编号记在存档的 gifts 里。
 * 纯函数：时间由参数传入；礼包列表默认用配置，测试里可以换。
 */
import { catchBlocks } from '../data/catch-blocks';
import { gifts as giftConfig, type GiftDef } from '../data/gift-config';
import { LOG_LIMIT, addBundle, type SaveV10 } from './save';

/**
 * 礼包里有什么，例如「运行时捕获块 ×10、万能捕获块 ×1、复用点 +120」（日志和提示共用）。
 * 用中文名：万能捕获块的短名是「...」，写在提示里看不懂。拼写块不限量，不写。
 */
export function giftText(gift: GiftDef): string {
  const parts = catchBlocks
    .filter((block) => !block.unlimited && (gift.blocks[block.id] ?? 0) > 0)
    .map((block) => `${block.name} ×${gift.blocks[block.id] ?? 0}`);
  if ((gift.points ?? 0) > 0) {
    parts.push(`复用点 +${gift.points}`);
  }
  return parts.join('、');
}

/** 这份存档还没收的礼包，按配置里的顺序。 */
export function pendingGifts(save: SaveV10, list: readonly GiftDef[] = giftConfig): GiftDef[] {
  const got = new Set(save.gifts);
  return list.filter((gift) => !got.has(gift.id));
}

/**
 * 把没收的礼包全部发了：捕获块加进库存、复用点加上，编号记进 gifts，每个礼包写一条日志「庆祝开服：运行时捕获块 ×10、……」。
 * 没有要发的时原样返回（同一个对象），received 为空。
 */
export function receiveGifts(
  save: SaveV10,
  now: number,
  list: readonly GiftDef[] = giftConfig,
): { save: SaveV10; received: GiftDef[] } {
  const received = pendingGifts(save, list);
  if (received.length === 0) {
    return { save, received };
  }
  let blocks = save.supplies.blocks;
  let points = save.supplies.points;
  for (const gift of received) {
    blocks = addBundle(blocks, gift.blocks);
    points += Math.max(0, gift.points ?? 0);
  }
  // 日志新的在前：后发的礼包排在前面
  const entries = received.map((gift) => ({
    at: now,
    text: `${gift.title}：${giftText(gift)}`,
    tone: 'ok' as const,
  }));
  return {
    save: {
      ...save,
      supplies: { ...save.supplies, blocks, points },
      gifts: [...save.gifts, ...received.map((gift) => gift.id)],
      log: [...entries.reverse(), ...save.log].slice(0, LOG_LIMIT),
    },
    received,
  };
}
