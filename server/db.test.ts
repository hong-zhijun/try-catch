import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { migrateDb, openDb, schemaMigrations, type Migration } from './db';

const opened: Database.Database[] = [];
const tempDirs: string[] = [];

function memoryDb(): Database.Database {
  const db = openDb(':memory:');
  opened.push(db);
  return db;
}

function userVersion(db: Database.Database): number {
  return Number(db.pragma('user_version', { simple: true }));
}

function tableNames(db: Database.Database): string[] {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    .all()
    .map((row) => row.name);
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('openDb', () => {
  it('文件数据库：WAL 模式，外键打开，目录不存在时创建', () => {
    const dir = mkdtempSync(join(tmpdir(), 'try-catch-db-'));
    tempDirs.push(dir);
    const path = join(dir, 'nested', 'try-catch.db');
    const db = openDb(path);
    opened.push(db);
    expect(existsSync(path)).toBe(true);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('migrateDb', () => {
  it(':memory: 上把 user_version 升到 schemaMigrations.length，并写入 created_at', () => {
    const db = memoryDb();
    expect(migrateDb(db, schemaMigrations, 1_764_300_000_000)).toBe(schemaMigrations.length);
    expect(userVersion(db)).toBe(schemaMigrations.length);
    expect(tableNames(db)).toContain('server_meta');
    expect(
      db
        .prepare<[], { value: string }>("SELECT value FROM server_meta WHERE key = 'created_at'")
        .get(),
    ).toEqual({ value: '1764300000000' });
  });

  it('重复调用不重复执行', () => {
    const db = memoryDb();
    let runs = 0;
    const migrations: Migration[] = [
      () => {
        runs++;
      },
    ];
    expect(migrateDb(db, migrations, 0)).toBe(1);
    expect(migrateDb(db, migrations, 0)).toBe(1);
    expect(runs).toBe(1);
    expect(userVersion(db)).toBe(1);
  });

  it('传入自定义迁移表时按顺序执行（后面的迁移可以用前面建的表）', () => {
    const db = memoryDb();
    const migrations: Migration[] = [
      'CREATE TABLE a (x INTEGER)',
      'INSERT INTO a (x) VALUES (1); CREATE TABLE b (x INTEGER); CREATE TABLE c (x INTEGER)',
    ];
    expect(migrateDb(db, migrations, 0)).toBe(2);
    expect(userVersion(db)).toBe(2);
    expect(tableNames(db)).toEqual(['a', 'b', 'c']);
    expect(db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM a').get()).toEqual({ n: 1 });
  });

  it('某一步出错：这一步回滚，user_version 停在上一步', () => {
    const db = memoryDb();
    const migrations: Migration[] = [
      'CREATE TABLE a (x INTEGER)',
      'CREATE TABLE b (x INTEGER); THIS IS NOT SQL',
    ];
    expect(() => migrateDb(db, migrations, 0)).toThrow();
    expect(userVersion(db)).toBe(1);
    expect(tableNames(db)).toEqual(['a']);
  });

  it('函数形式的迁移出错同样回滚', () => {
    const db = memoryDb();
    const migrations: Migration[] = [
      'CREATE TABLE a (x INTEGER)',
      (database) => {
        database.exec('CREATE TABLE b (x INTEGER)');
        throw new Error('boom');
      },
    ];
    expect(() => migrateDb(db, migrations, 0)).toThrow('boom');
    expect(userVersion(db)).toBe(1);
    expect(tableNames(db)).toEqual(['a']);
  });

  it('数据库版本比迁移表还新时直接抛错，不做任何改动', () => {
    const db = memoryDb();
    // 比迁移表多一个版本（C5 加了第 5 条迁移，原来写死的 5 已经是支持的版本了）
    const newer = schemaMigrations.length + 1;
    db.pragma(`user_version = ${newer}`);
    expect(() => migrateDb(db, schemaMigrations, 0)).toThrow(/请先升级程序/);
    expect(userVersion(db)).toBe(newer);
  });
});
