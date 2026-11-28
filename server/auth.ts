/**
 * 登录校验（C2）。后面的里程碑都用 requireUser 取当前用户。
 * 令牌从 Authorization: Bearer <token> 取，数据库里按哈希查 sessions。
 */
import type Database from 'better-sqlite3';
import type { UserInfo } from '../src/shared/api';
import { serverConfig } from './config';
import { HttpError, type ApiRequest } from './http';
import { tokenHash } from './passwords';

const BEARER = /^Bearer\s+(\S+)\s*$/i;

interface SessionRow {
  id: number;
  name: string;
  lastSeenAt: number;
}

/** 从 Authorization 头取出令牌；没有或格式不对返回 null。 */
export function readToken(req: ApiRequest): string | null {
  const match = BEARER.exec(req.headers.authorization ?? '');
  return match === null ? null : match[1];
}

/**
 * 要求登录：令牌有效返回用户和令牌哈希；没带、无效或已退出抛 401。
 * 顺便把 users.last_seen_at 更新为 now，距上次更新不到 lastSeenWriteMs 就不写。
 */
export function requireSession(
  req: ApiRequest,
  db: Database.Database,
  now: number,
): { user: UserInfo; tokenHash: string } {
  const token = readToken(req);
  if (token === null) {
    throw unauthorized();
  }
  const hash = tokenHash(token);
  const row = db
    .prepare<[string], SessionRow>(
      `SELECT users.id AS id, users.name AS name, users.last_seen_at AS lastSeenAt
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ?`,
    )
    .get(hash);
  if (row === undefined) {
    throw unauthorized();
  }
  if (now - row.lastSeenAt >= serverConfig.lastSeenWriteMs) {
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.id);
  }
  return { user: { id: row.id, name: row.name }, tokenHash: hash };
}

/** 只要用户信息时用这个。 */
export function requireUser(req: ApiRequest, db: Database.Database, now: number): UserInfo {
  return requireSession(req, db, now).user;
}

function unauthorized(): HttpError {
  return new HttpError(401, 'unauthorized', '登录已失效，请重新登录');
}
