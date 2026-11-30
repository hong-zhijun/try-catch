import { describe, expect, it } from 'vitest';
import { readEnv, withDevDefaults } from './config';

describe('readEnv', () => {
  it('没有设置时用默认值', () => {
    expect(readEnv({})).toEqual({
      port: 8790,
      host: null,
      dbPath: 'data/try-catch.db',
      staticDir: 'dist',
      backupDir: 'data/backups',
    });
  });

  it('读取环境变量', () => {
    expect(
      readEnv({
        PORT: '9000',
        HOST: '127.0.0.1',
        DB_PATH: '/var/lib/try-catch/main.db',
        STATIC_DIR: 'public',
        BACKUP_DIR: '/var/backups/try-catch',
      }),
    ).toEqual({
      port: 9000,
      host: '127.0.0.1',
      dbPath: '/var/lib/try-catch/main.db',
      staticDir: 'public',
      backupDir: '/var/backups/try-catch',
    });
  });

  it('PORT 不是 1–65535 的整数时抛错', () => {
    for (const port of ['abc', '0', '65536', '1.5', '-1', '80 80', '8790x']) {
      expect(() => readEnv({ PORT: port }), `PORT=${port}`).toThrow(RangeError);
    }
  });

  it('STATIC_DIR 为空字符串时不提供静态文件（null）', () => {
    expect(readEnv({ STATIC_DIR: '' }).staticDir).toBeNull();
  });
});

describe('withDevDefaults', () => {
  it('开发模式用 data/dev.db，不提供静态文件', () => {
    const env = readEnv(withDevDefaults({}));
    expect(env.dbPath).toBe('data/dev.db');
    expect(env.staticDir).toBeNull();
    expect(env.backupDir).toBe('data/backups');
  });

  it('已经设置的环境变量优先', () => {
    const env = readEnv(withDevDefaults({ DB_PATH: 'x.db', STATIC_DIR: 'dist' }));
    expect(env.dbPath).toBe('x.db');
    expect(env.staticDir).toBe('dist');
  });
});
