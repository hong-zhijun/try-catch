/**
 * 前后端共用的接口类型和纯函数（C2）。只放类型和纯函数，不碰 DOM、不碰 node:*。
 * 规则见 docs/06-v0.3-decisions.md 的 S10、S11、S15、S16。
 */

export interface UserInfo {
  id: number;
  name: string;
}

export interface AuthRequest {
  name: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: UserInfo;
}

/** GET /api/save。云端还没有存档时 rev 为 0、save 为 null。 */
export interface SaveGetResponse {
  rev: number;
  save: unknown;
}

export interface SavePutRequest {
  /** 我基于哪个 rev 改的。 */
  baseRev: number;
  save: unknown;
}

export interface SavePutResponse {
  rev: number;
}

/** PUT /api/save 冲突（409）时的响应体，带上云端当前的存档。 */
export interface SaveConflictBody {
  error: ApiErrorBody['error'];
  rev: number;
  save: unknown;
}

/** GET /api/sync：轮询用。C3 起会加字段（收件箱未读等），加的字段都可选。 */
export interface SyncResponse {
  rev: number;
  appVersion: string;
  saveVersion: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export const USER_NAME_MAX = 8;
export const PASSWORD_MIN = 6;

/**
 * 前端的版本号，和服务端 server/config.ts 的 APP_VERSION 保持一致（server/saves.test.ts 会核对）。
 * 轮询时服务端版本不一样 → 前端提示刷新。
 */
export const CLIENT_VERSION = '0.3.0';

/**
 * S10：去掉首尾空白后 1–8 个字符（按 Unicode 码点计），不能含空白和控制字符。
 * 合法返回 null，否则返回中文错误文案。
 */
export function validateUserName(name: string): string | null {
  const trimmed = name.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > USER_NAME_MAX) {
    return `用户名要 1 到 ${USER_NAME_MAX} 个字`;
  }
  if (/[\s\p{Cc}]/u.test(trimmed)) {
    return '用户名不能有空格或控制字符';
  }
  return null;
}

/** 用于唯一性比较的键：trim 后 toLowerCase，再做 NFKC 规范化。 */
export function userNameKey(name: string): string {
  return name.trim().toLowerCase().normalize('NFKC');
}

/** S10：至少 6 位（按码点计），没有其他要求。合法返回 null，否则返回中文错误文案。 */
export function validatePassword(password: string): string | null {
  if ([...password].length < PASSWORD_MIN) {
    return `密码至少 ${PASSWORD_MIN} 位`;
  }
  return null;
}
