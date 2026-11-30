import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createRng } from '../src/core/rng';
import { newSave, type SaveEvent, type SaveV10 } from '../src/core/save';
import { ingestCatches, latestBroadcastId } from './catches';
import { migrateDb, openDb, schemaMigrations } from './db';

const NOW = 1_764_300_000_000;
const HOUR = 60 * 60 * 1000;

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup(): Database.Database {
  const db = openDb(':memory:');
  opened.push(db);
  migrateDb(db, schemaMigrations, NOW);
  return db;
}

/** 直接插一个用户，返回编号（这里只关心 id，别的字段随便填）。 */
function addUser(db: Database.Database, name: string): number {
  const result = db
    .prepare(
      'INSERT INTO users (name, name_key, pass_hash, pass_salt, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(name, name, 'hash', 'salt', NOW, NOW);
  return Number(result.lastInsertRowid);
}

/** 一份存档，只把事件流水换成给定的。 */
function saveWith(events: SaveEvent[]): SaveV10 {
  return { ...newSave(NOW, createRng(1)), events };
}

function caught(creatureId: string, at: number, extra: Partial<SaveEvent> = {}): SaveEvent {
  return { at, type: 'caught', creatureId, location: 'server-room', uid: `u${at}`, ...extra };
}

interface CatchRow {
  creature_id: string;
  shiny: number;
  location: string;
  at: number;
  received_at: number;
  broadcast: number;
}

function rowsOf(db: Database.Database): CatchRow[] {
  return db
    .prepare<[], CatchRow>(
      'SELECT creature_id, shiny, location, at, received_at, broadcast FROM catches ORDER BY id',
    )
    .all();
}

function watermarkOf(db: Database.Database, userId: number): number {
  const row = db
    .prepare<[number], { watermark: number }>(
      'SELECT catch_watermark AS watermark FROM users WHERE id = ?',
    )
    .get(userId);
  return row?.watermark ?? -1;
}

describe('ingestCatches（C5，S28）', () => {
  it('只收 type 为 caught 的事件，逃跑、放走、进化都不收', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(
      db,
      me,
      saveWith([
        caught('001', NOW),
        { at: NOW + 1, type: 'escaped', creatureId: '001', location: 'workspace' },
        { at: NOW + 2, type: 'released', creatureId: '001', location: 'workspace' },
        { at: NOW + 3, type: 'evolved', creatureId: '002', location: 'starter' },
      ]),
      NOW,
    );
    expect(rowsOf(db).map((row) => row.creature_id)).toEqual(['001']);
  });

  it('只收水位之后的事件，水位更新成这次收到的最大时间', () => {
    const db = setup();
    const me = addUser(db, '甲');
    const t1 = NOW - 300;
    const t2 = NOW - 200;
    const t3 = NOW - 100;

    ingestCatches(db, me, saveWith([caught('019', t1), caught('019', t2)]), NOW);
    expect(rowsOf(db)).toHaveLength(2);
    expect(watermarkOf(db, me)).toBe(t2);

    ingestCatches(db, me, saveWith([caught('019', t1), caught('019', t2), caught('019', t3)]), NOW);
    expect(rowsOf(db).map((row) => row.at)).toEqual([t1, t2, t3]);
    expect(watermarkOf(db, me)).toBe(t3);
  });

  it('重复上传同一份存档不会重复记', () => {
    const db = setup();
    const me = addUser(db, '甲');
    const save = saveWith([caught('019', NOW - 10), caught('001', NOW - 5)]);
    ingestCatches(db, me, save, NOW);
    ingestCatches(db, me, save, NOW + 1000);
    ingestCatches(db, me, save, NOW + 2000);
    expect(rowsOf(db)).toHaveLength(2);
  });

  it('没有新事件时什么也不做：水位不变，不写表', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(db, me, saveWith([]), NOW);
    expect(rowsOf(db)).toHaveLength(0);
    expect(watermarkOf(db, me)).toBe(0);

    ingestCatches(db, me, saveWith([caught('019', NOW - 10)]), NOW);
    const before = watermarkOf(db, me);
    // 事件都在水位之前（老的）：不收、水位不动
    ingestCatches(db, me, saveWith([caught('001', NOW - 20)]), NOW);
    expect(rowsOf(db)).toHaveLength(1);
    expect(watermarkOf(db, me)).toBe(before);
  });

  it('broadcast 按稀有度判断：ERROR、FATAL 要广播，DEBUG、INFO 不要', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(
      db,
      me,
      saveWith([
        caught('001', NOW), // DEBUG 警告虫
        caught('002', NOW), // INFO 缺陷甲
        caught('003', NOW), // ERROR 事故龙
        caught('010', NOW), // FATAL 空指针
      ]),
      NOW,
    );
    expect(rowsOf(db).map((row) => [row.creature_id, row.broadcast])).toEqual([
      ['001', 0],
      ['002', 0],
      ['003', 1],
      ['010', 1],
    ]);
  });

  it('老事件不广播：捕捉时间在收到前 1 小时以内才广播（正好 1 小时算在内）', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(
      db,
      me,
      saveWith([caught('019', NOW - HOUR - 1), caught('019', NOW - HOUR)]),
      NOW,
    );
    expect(rowsOf(db).map((row) => row.broadcast)).toEqual([0, 1]);
    // received_at 记的是服务器收到的时间，不是事件时间
    expect(rowsOf(db).map((row) => row.received_at)).toEqual([NOW, NOW]);
  });

  it('闪光和地点照存档记下来', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(
      db,
      me,
      saveWith([caught('019', NOW, { shiny: true, location: 'pantry' }), caught('019', NOW + 1)]),
      NOW,
    );
    expect(rowsOf(db).map((row) => [row.shiny, row.location])).toEqual([
      [1, 'pantry'],
      [0, 'server-room'],
    ]);
  });

  it('编号不在 creatures 里的事件跳过，水位照样推过去', () => {
    const db = setup();
    const me = addUser(db, '甲');
    ingestCatches(db, me, saveWith([caught('999', NOW - 5), caught('019', NOW - 1)]), NOW);
    expect(rowsOf(db).map((row) => row.creature_id)).toEqual(['019']);
    expect(watermarkOf(db, me)).toBe(NOW - 1);

    ingestCatches(db, me, saveWith([caught('999', NOW - 5)]), NOW);
    expect(rowsOf(db)).toHaveLength(1);
  });

  it('每个用户的水位和记录互相独立', () => {
    const db = setup();
    const a = addUser(db, '甲');
    const b = addUser(db, '乙');
    ingestCatches(db, a, saveWith([caught('019', NOW - 10)]), NOW);
    ingestCatches(db, b, saveWith([caught('019', NOW - 20)]), NOW);
    expect(watermarkOf(db, a)).toBe(NOW - 10);
    expect(watermarkOf(db, b)).toBe(NOW - 20);
    expect(rowsOf(db)).toHaveLength(2);
  });
});

describe('latestBroadcastId', () => {
  it('没有广播为 0；有广播时是最新一条广播的编号（DEBUG 不算）', () => {
    const db = setup();
    const me = addUser(db, '甲');
    expect(latestBroadcastId(db)).toBe(0);

    ingestCatches(db, me, saveWith([caught('019', NOW - 2), caught('001', NOW - 1)]), NOW);
    expect(latestBroadcastId(db)).toBe(1);

    // 第二次收进来的是 001（DEBUG，id 3）和 010（FATAL，id 4），最新的广播是 4
    ingestCatches(db, me, saveWith([caught('001', NOW), caught('010', NOW + 1)]), NOW);
    expect(latestBroadcastId(db)).toBe(4);
  });
});
