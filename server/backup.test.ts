import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createManualClock } from '../src/core/clock';
import {
  backupFileName,
  nextBackupAt,
  pruneBackups,
  runBackup,
  scheduleDailyBackup,
} from './backup';
import { migrateDb, openDb, schemaMigrations } from './db';

const UTC8 = 480;
const iso = (text: string): number => Date.parse(text);

const tempDirs: string[] = [];
const opened: Database.Database[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'try-catch-backup-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened.splice(0)) db.close();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('nextBackupAt（UTC+8，每天 04:00）', () => {
  it('03:59 → 当天 04:00', () => {
    expect(nextBackupAt(iso('2026-11-27T19:59:00Z'), 4, UTC8)).toBe(
      iso('2026-11-27T20:00:00Z'),
    );
  });

  it('04:00 整 → 次日 04:00（要晚于 now 才算）', () => {
    expect(nextBackupAt(iso('2026-11-27T20:00:00Z'), 4, UTC8)).toBe(
      iso('2026-11-28T20:00:00Z'),
    );
  });

  it('04:01 → 次日 04:00', () => {
    expect(nextBackupAt(iso('2026-11-27T20:01:00Z'), 4, UTC8)).toBe(
      iso('2026-11-28T20:00:00Z'),
    );
  });

  it('跨天：23:30 → 次日 04:00', () => {
    expect(nextBackupAt(iso('2026-11-28T15:30:00Z'), 4, UTC8)).toBe(
      iso('2026-11-28T20:00:00Z'),
    );
  });

  it('时区为 0 时按 UTC 算', () => {
    expect(nextBackupAt(iso('2026-11-28T03:59:00Z'), 4, 0)).toBe(iso('2026-11-28T04:00:00Z'));
  });
});

describe('backupFileName', () => {
  it('日期按服务器时区：UTC 11-28 17:00 在 UTC+8 已经是 11-29', () => {
    expect(backupFileName(iso('2026-11-28T17:00:00Z'), UTC8)).toBe('try-catch-20261129.db');
  });

  it('UTC+8 的 23:59:59 仍是当天', () => {
    expect(backupFileName(iso('2026-11-28T15:59:59Z'), UTC8)).toBe('try-catch-20261128.db');
  });
});

describe('pruneBackups', () => {
  it('只保留最新 7 份，不碰其他文件', () => {
    const dir = tempDir();
    for (let day = 1; day <= 9; day++) {
      writeFileSync(join(dir, `try-catch-202611${String(day).padStart(2, '0')}.db`), '');
    }
    writeFileSync(join(dir, 'notes.txt'), 'keep me');

    pruneBackups(dir, 7);

    const expected = Array.from(
      { length: 7 },
      (_, i) => `try-catch-202611${String(i + 3).padStart(2, '0')}.db`,
    );
    expect(readdirSync(dir).sort()).toEqual([...expected, 'notes.txt'].sort());
  });

  it('备份数不超过保留数时什么都不删', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'try-catch-20261128.db'), '');
    pruneBackups(dir, 7);
    expect(readdirSync(dir)).toEqual(['try-catch-20261128.db']);
  });
});

describe('runBackup', () => {
  it('写出备份文件，可以直接打开并读到数据，然后清理旧备份', async () => {
    const dir = tempDir();
    const live = openDb(join(dir, 'live', 'try-catch.db'));
    migrateDb(live, schemaMigrations, 0);
    live.exec("INSERT INTO server_meta (key, value) VALUES ('probe', 'hello')");

    const backupDir = join(dir, 'backups');
    const file = await runBackup(live, backupDir, iso('2026-11-28T17:00:00Z'));
    live.close();

    expect(file).toBe(join(backupDir, 'try-catch-20261129.db'));
    const copy = new Database(file, { readonly: true });
    opened.push(copy);
    expect(copy.prepare<[], { value: string }>("SELECT value FROM server_meta WHERE key = 'probe'").get())
      .toEqual({ value: 'hello' });
  });

  it('同一天再备份一次不报错（覆盖当天的文件）', async () => {
    const dir = tempDir();
    const live = openDb(join(dir, 'try-catch.db'));
    opened.push(live);
    migrateDb(live, schemaMigrations, 0);
    const now = iso('2026-11-28T17:00:00Z');

    const first = await runBackup(live, join(dir, 'backups'), now);
    const second = await runBackup(live, join(dir, 'backups'), now + 60_000);
    expect(second).toBe(first);
    expect(readdirSync(join(dir, 'backups'))).toEqual(['try-catch-20261129.db']);
  });
});

describe('scheduleDailyBackup', () => {
  it('离下一次备份时刻还有多久就排多久（03:59 → 1 分钟后）', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    const db = openDb(':memory:');
    opened.push(db);
    const cancel = scheduleDailyBackup(
      db,
      tempDir(),
      createManualClock(iso('2026-11-27T19:59:00Z')),
    );
    expect(spy).toHaveBeenLastCalledWith(expect.any(Function), 60_000);
    cancel();
  });

  it('取消后不再排下一次（定时器被清掉）', () => {
    vi.useFakeTimers();
    try {
      const db = openDb(':memory:');
      opened.push(db);
      const dir = tempDir();
      const cancel = scheduleDailyBackup(db, dir, createManualClock(iso('2026-11-27T19:59:00Z')));
      cancel();
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
