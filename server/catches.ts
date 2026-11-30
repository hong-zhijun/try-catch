/**
 * 抓到记录（C5，S28、S30）：每次收下存档时，把存档事件流水里新出现的「抓到」事件记进 catches 表。
 * 每人一个水位（users.catch_watermark），只收比水位更新的；水位更新成这次收到的最大时间。
 * 服务器不改任何存档（S16）：这里只读存档、只写服务器自己的表。
 */
import type Database from 'better-sqlite3';
import type { SaveV10 } from '../src/core/save';
import { creatures } from '../src/data/creatures';
import { serverConfig } from './config';

/**
 * S28：从刚收下的存档里取 type === 'caught' 且 at > 这个人的 catch_watermark 的事件，写进 catches，
 * 再把水位更新成这些事件里最大的 at。没有新事件时什么也不做。
 * broadcast = 精灵稀有度在 broadcastRarities 里 且 at >= now - broadcastMaxAgeMs（S30）。
 * 编号不在 creatures 里的事件跳过（水位照样推过去，免得每次都看到它）。
 * 在 PUT /api/save 写入成功后、同一个事务里调用。
 */
export function ingestCatches(
  db: Database.Database,
  userId: number,
  save: SaveV10,
  now: number,
): void {
  const watermark = readWatermark(db, userId);
  const fresh = save.events.filter((event) => event.type === 'caught' && event.at > watermark);
  if (fresh.length === 0) {
    return;
  }

  const { broadcastRarities, broadcastMaxAgeMs } = serverConfig.social;
  const rarities: readonly string[] = broadcastRarities;
  const insert = db.prepare(
    `INSERT INTO catches (user_id, creature_id, shiny, location, at, received_at, broadcast)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  let latest = watermark;
  for (const event of fresh) {
    latest = Math.max(latest, event.at);
    const creature = creatures.find((item) => item.id === event.creatureId);
    if (creature === undefined) {
      continue;
    }
    const broadcast = rarities.includes(creature.rarity) && event.at >= now - broadcastMaxAgeMs;
    insert.run(
      userId,
      creature.id,
      event.shiny === true ? 1 : 0,
      event.location,
      event.at,
      now,
      broadcast ? 1 : 0,
    );
  }
  db.prepare('UPDATE users SET catch_watermark = ? WHERE id = ?').run(latest, userId);
}

/** 现在最新一条广播的编号（GET /api/sync 的 latestBroadcast）；没有广播为 0。 */
export function latestBroadcastId(db: Database.Database): number {
  const row = db
    .prepare<[], { id: number }>(
      'SELECT COALESCE(MAX(id), 0) AS id FROM catches WHERE broadcast = 1',
    )
    .get();
  return row?.id ?? 0;
}

function readWatermark(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { watermark: number }>(
      'SELECT catch_watermark AS watermark FROM users WHERE id = ?',
    )
    .get(userId);
  return row?.watermark ?? 0;
}
