/**
 * 前后端共用的接口类型和纯函数（C2、C3）。只放类型和纯函数，不碰 DOM、不碰 node:*。
 * 规则见 docs/06-v0.3-decisions.md 的 S10、S11、S15、S16、S20–S22。
 */
import type { PvpFighterView, PvpRecord, PvpResult } from '../core/pvp';
import { isRecord } from '../core/world';
import { isStageId } from '../core/save';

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

/** GET /api/sync：轮询用。C3 起加 unreadBattles（服务端总是返回），之后的里程碑加的字段都可选。 */
export interface SyncResponse {
  rev: number;
  appVersion: string;
  saveVersion: number;
  /** 我还没看的战报数（C3，防守方的未读）。 */
  unreadBattles?: number;
}

/** 同事页的一张卡片（C3，S22）：除自己以外的每位玩家。 */
export interface PlayerCard {
  id: number;
  name: string;
  /** 云端存档 dex.caught 的数量；没有存档为 0。 */
  caught: number;
  /** 防守队；没有存档或为空时 []。maxHp 只是按配置算的基础值，卡片上不显示。 */
  defense: PvpFighterView[];
  /** 今天还能挑战他几次（同时受每日总数限制，取两者较小，S20）。 */
  challengesLeftVs: number;
}

/** GET /api/players。 */
export interface PlayersResponse {
  players: PlayerCard[];
  /** 今天还能发起几次挑战（每日总数）。 */
  challengesLeft: number;
}

/** 收件箱和战报的一行（C3，S21）。result 是挑战方视角的结果。 */
export interface BattleSummary {
  id: number;
  /** 对战时间（毫秒）。 */
  at: number;
  attacker: { id: number; name: string };
  defender: { id: number; name: string };
  result: PvpResult;
  /** 我是防守方且还没看过。 */
  unread: boolean;
}

/** 战报详情：带回放记录。 */
export interface BattleDetail extends BattleSummary {
  record: PvpRecord;
}

/** GET /api/battles。 */
export interface BattlesResponse {
  battles: BattleSummary[];
}

/** GET /api/battles/:id 和 POST /api/challenges 的响应。 */
export interface BattleResponse {
  battle: BattleDetail;
}

/** POST /api/challenges 的请求体。 */
export interface ChallengeRequest {
  defenderId: number;
}

const PVP_RESULTS: readonly string[] = ['attacker', 'defender', 'draw'];

/** 是不是 PvP 的结果（挑战方视角）。 */
export function isPvpResult(value: unknown): value is PvpResult {
  return typeof value === 'string' && PVP_RESULTS.includes(value);
}

/**
 * 战报记录的结构检查（只查字段类型和数组，不逐项查）：我们自己写进去的，这里防止数据坏了、界面直接崩掉。
 */
export function isPvpRecord(value: unknown): value is PvpRecord {
  return (
    isRecord(value) &&
    typeof value.startedAt === 'number' &&
    typeof value.turns === 'number' &&
    isPvpResult(value.result) &&
    Array.isArray(value.attacker) &&
    Array.isArray(value.defender) &&
    Array.isArray(value.steps)
  );
}

/** 一只回放用精灵的样子（PvpFighterView）是否完整。 */
export function isPvpFighterView(value: unknown): value is PvpFighterView {
  return (
    isRecord(value) &&
    typeof value.uid === 'string' &&
    typeof value.creatureId === 'string' &&
    typeof value.level === 'number' &&
    isStageId(value.stage) &&
    typeof value.shiny === 'boolean' &&
    typeof value.maxHp === 'number'
  );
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
