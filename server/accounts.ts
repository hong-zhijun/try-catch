/**
 * 账号接口（C2）：注册、登录、退出、查自己。另外给运维命令用的 listUsers、resetPassword、deleteUser。
 * 规则见 docs/06-v0.3-decisions.md 的 S10、S11。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import {
  userNameKey,
  validatePassword,
  validateUserName,
  type AuthRequest,
  type AuthResponse,
} from '../src/shared/api';
import { requireSession, requireUser } from './auth';
import { HttpError, type Router } from './http';
import { hashPassword, newToken, tokenHash, verifyPassword } from './passwords';

export interface AccountDeps {
  db: Database.Database;
  clock: Clock;
}

/** 用户名不存在和密码错误都返回这一句，不让人试出哪个用户存在。 */
const BAD_CREDENTIALS = '用户名或密码不对';

interface LoginRow {
  id: number;
  name: string;
  pass_hash: string;
  pass_salt: string;
}

/** 注册、登录、退出、查自己：POST /api/register、POST /api/login、POST /api/logout、GET /api/me。 */
export function registerAccountRoutes(router: Router, deps: AccountDeps): void {
  const { db, clock } = deps;

  router.add('POST', '/api/register', (req) => {
    const { name, password } = readAuthBody(req.body);
    const nameError = validateUserName(name);
    if (nameError !== null) {
      throw new HttpError(400, 'bad_name', nameError);
    }
    const passwordError = validatePassword(password);
    if (passwordError !== null) {
      throw new HttpError(400, 'bad_password', passwordError);
    }

    const displayName = name.trim();
    const key = userNameKey(displayName);
    const now = clock.now();
    const { hash, salt } = hashPassword(password);
    const body = db.transaction((): AuthResponse => {
      if (db.prepare('SELECT 1 FROM users WHERE name_key = ?').get(key) !== undefined) {
        throw nameTaken();
      }
      const userId = insertUser(db, { displayName, key, hash, salt, now });
      return { token: issueToken(db, userId, now), user: { id: userId, name: displayName } };
    })();
    return { status: 201, body };
  });

  router.add('POST', '/api/login', (req) => {
    const { name, password } = readAuthBody(req.body);
    const row = db
      .prepare<[string], LoginRow>(
        'SELECT id, name, pass_hash, pass_salt FROM users WHERE name_key = ?',
      )
      .get(userNameKey(name));
    if (row === undefined || !verifyPassword(password, row.pass_hash, row.pass_salt)) {
      throw new HttpError(401, 'bad_credentials', BAD_CREDENTIALS);
    }
    const now = clock.now();
    const body = db.transaction((): AuthResponse => {
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.id);
      return { token: issueToken(db, row.id, now), user: { id: row.id, name: row.name } };
    })();
    return { status: 200, body };
  });

  router.add('POST', '/api/logout', (req) => {
    const { tokenHash: hash } = requireSession(req, db, clock.now());
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return { status: 200, body: { ok: true } };
  });

  router.add('GET', '/api/me', (req) => ({
    status: 200,
    body: { user: requireUser(req, db, clock.now()) },
  }));
}

/** 注册、登录的请求体：name、password 都必须是字符串，否则 400。 */
export function readAuthBody(body: unknown): AuthRequest {
  if (
    typeof body === 'object' &&
    body !== null &&
    'name' in body &&
    'password' in body &&
    typeof body.name === 'string' &&
    typeof body.password === 'string'
  ) {
    return { name: body.name, password: body.password };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}

export interface UserSummary {
  id: number;
  name: string;
  createdAt: number;
  lastSeenAt: number;
  /** 没有存档时为 null。 */
  rev: number | null;
  /** 收藏里的精灵数量；没有存档时为 null。 */
  collectionSize: number | null;
}

interface UserSummaryRow {
  id: number;
  name: string;
  createdAt: number;
  lastSeenAt: number;
  rev: number | null;
  collectionSize: number | null;
}

/** 运维：列出所有用户（按注册先后）。 */
export function listUsers(db: Database.Database): UserSummary[] {
  return db
    .prepare<[], UserSummaryRow>(
      `SELECT users.id AS id, users.name AS name, users.created_at AS createdAt,
              users.last_seen_at AS lastSeenAt, saves.rev AS rev,
              json_array_length(saves.data, '$.collection') AS collectionSize
       FROM users LEFT JOIN saves ON saves.user_id = users.id
       ORDER BY users.id`,
    )
    .all();
}

/** 运维：重置密码，并删掉这个人所有的令牌（所有设备都要重新登录）。用户不存在时抛错。 */
export function resetPassword(db: Database.Database, name: string, password: string): void {
  const passwordError = validatePassword(password);
  if (passwordError !== null) {
    throw new Error(passwordError);
  }
  const user = findUser(db, name);
  const { hash, salt } = hashPassword(password);
  db.transaction(() => {
    db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(
      hash,
      salt,
      user.id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  })();
}

/** 运维：删除用户（存档、令牌随外键级联一起删）。用户不存在时抛错。 */
export function deleteUser(db: Database.Database, name: string): void {
  const user = findUser(db, name);
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
}

function findUser(db: Database.Database, name: string): { id: number } {
  const row = db
    .prepare<[string], { id: number }>('SELECT id FROM users WHERE name_key = ?')
    .get(userNameKey(name));
  if (row === undefined) {
    throw new Error(`找不到用户「${name}」`);
  }
  return row;
}

interface NewUser {
  displayName: string;
  key: string;
  hash: string;
  salt: string;
  now: number;
}

/** 插入用户；名字被占用（并发注册时唯一约束报错）返回 409。 */
function insertUser(db: Database.Database, user: NewUser): number {
  try {
    const result = db
      .prepare(
        `INSERT INTO users (name, name_key, pass_hash, pass_salt, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(user.displayName, user.key, user.hash, user.salt, user.now, user.now);
    return Number(result.lastInsertRowid);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw nameTaken();
    }
    throw error;
  }
}

function issueToken(db: Database.Database, userId: number, now: number): string {
  const token = newToken();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)').run(
    tokenHash(token),
    userId,
    now,
  );
  return token;
}

function nameTaken(): HttpError {
  return new HttpError(409, 'name_taken', '这个用户名已经有人用了');
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'SQLITE_CONSTRAINT_UNIQUE';
}
