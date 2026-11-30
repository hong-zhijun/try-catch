/**
 * 云端存档的读取（C2、C3）。
 * readSaveRow 读原始行（rev 和 JSON 文本），GET /api/save 原样返回给前端，前端自己 migrate（旧版本要升级）。
 * loadUserSave 先按版本逐级升级再校验（upgradeSave），给 PvP 这类服务端业务用：主人还没用新版本登录过的旧存档也能读；解析不了返回 null。
 */
import type Database from 'better-sqlite3';
import { upgradeSave, type SaveV10 } from '../src/core/save';

export interface SaveRow {
  rev: number;
  data: string;
}

/** 读某人的存档行（rev、原始 JSON 文本）；没有存档返回 undefined。 */
export function readSaveRow(db: Database.Database, userId: number): SaveRow | undefined {
  return db.prepare<[number], SaveRow>('SELECT rev, data FROM saves WHERE user_id = ?').get(userId);
}

/** 读某人的云端存档，旧版本先升级到当前版本；没有存档或解析失败返回 null。 */
export function loadUserSave(
  db: Database.Database,
  userId: number,
  now: number,
): { rev: number; save: SaveV10 } | null {
  const row = readSaveRow(db, userId);
  if (row === undefined) {
    return null;
  }
  const save = upgradeSave(parseJson(row.data), now);
  return save === null ? null : { rev: row.rev, save };
}

function parseJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
}
