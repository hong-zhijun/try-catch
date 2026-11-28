import { isRecord } from '../core/world';
import type { UserInfo } from '../shared/api';
import type { KeyValueStorage } from '../state/storage';

/** 登录状态的存储键（C2 3.2）：{ token, user }。 */
export const AUTH_KEY = 'tc.auth';

export interface StoredAuth {
  token: string;
  user: UserInfo;
}

/** 读登录状态；内容不合法（损坏、旧格式）当作没登录。 */
export function readAuth(storage: KeyValueStorage): StoredAuth | null {
  const raw = storage.get(AUTH_KEY);
  if (raw === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return parseAuth(value);
  } catch {
    return null;
  }
}

export function writeAuth(storage: KeyValueStorage, auth: StoredAuth): void {
  storage.set(AUTH_KEY, JSON.stringify(auth));
}

export function clearAuth(storage: KeyValueStorage): void {
  storage.remove(AUTH_KEY);
}

function parseAuth(value: unknown): StoredAuth | null {
  if (!isRecord(value) || typeof value.token !== 'string' || value.token.length === 0) {
    return null;
  }
  const user = value.user;
  if (!isRecord(user) || typeof user.id !== 'number' || typeof user.name !== 'string') {
    return null;
  }
  return { token: value.token, user: { id: user.id, name: user.name } };
}
