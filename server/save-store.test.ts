import { describe, expect, it } from 'vitest';
import { createRng } from '../src/core/rng';
import { newSave, SAVE_VERSION } from '../src/core/save';
import { migrateDb, openDb } from './db';
import { loadUserSave } from './save-store';

const NOW = Date.UTC(2026, 10, 28, 4, 0);

function dbWithSave(data: unknown) {
  const db = openDb(':memory:');
  migrateDb(db, undefined, NOW);
  db.prepare(
    "INSERT INTO users (id, name, name_key, pass_hash, pass_salt, created_at, last_seen_at) VALUES (1, '甲', '甲', 'x', 'x', 0, 0)",
  ).run();
  db.prepare('INSERT INTO saves (user_id, rev, data, updated_at) VALUES (1, 3, ?, 0)').run(
    JSON.stringify(data),
  );
  return db;
}

describe('loadUserSave', () => {
  it('当前版本的存档直接读出', () => {
    const save = newSave(NOW, createRng(1));
    const loaded = loadUserSave(dbWithSave(save), 1, NOW);
    expect(loaded?.rev).toBe(3);
    expect(loaded?.save.collection).toHaveLength(1);
  });

  it('主人还没用新版本登录过的 v4 存档先升级再读（防守队 = 出战队伍）', () => {
    const { defense: _defense, ...rest } = newSave(NOW, createRng(1));
    void _defense;
    const old = { ...rest, version: 4 };
    const loaded = loadUserSave(dbWithSave(old), 1, NOW);
    expect(loaded?.save.version).toBe(SAVE_VERSION);
    expect(loaded?.save.defense).toEqual(old.team);
  });

  it('坏存档和没有存档返回 null', () => {
    expect(loadUserSave(dbWithSave({ version: 'x' }), 1, NOW)).toBeNull();
    expect(loadUserSave(dbWithSave(newSave(NOW, createRng(1))), 2, NOW)).toBeNull();
  });
});
