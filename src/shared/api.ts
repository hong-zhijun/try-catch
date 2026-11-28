/**
 * 前后端共用的接口类型和纯函数（C2、C3）。只放类型和纯函数，不碰 DOM、不碰 node:*。
 * 规则见 docs/06-v0.3-decisions.md 的 S10、S11、S15、S16、S20–S22。
 */
import type { TradeDelivery } from '../core/delivery';
import type { Traits } from '../core/individual';
import type { PvpFighterView, PvpRecord, PvpResult } from '../core/pvp';
import { isIndividual, isStageId } from '../core/save';
import { isRecord } from '../core/world';
import type { StageId } from '../data/types';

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
  /** 发给我的、还在等我回应的交换请求数（C4，S4）。 */
  pendingTrades?: number;
  /** 我还没确认应用的交付单数（C4，S16）：大于 0 时前端去取收件箱。 */
  deliveries?: number;
  /** 我挂着的、还没结束的发出请求里，已经锁定（交换中）的个体 uid（C4，S23）。 */
  locked?: string[];
  /** 最新一条稀有广播的编号（C5，S30）：没有为 0。比手里最新的大，就去取 GET /api/broadcasts。 */
  latestBroadcast?: number;
}

/** 本周排行的一行（C5，S29）：rank 是名次，数量相同的并列同名次。 */
export interface LeaderboardEntry {
  userId: number;
  name: string;
  count: number;
  rank: number;
}

/** GET /api/leaderboard（C5，S29）：本周捕获数、本周 PvP 胜场，两张榜都列所有用户。weekStart 是本周一 00:00（服务器时区）。 */
export interface LeaderboardResponse {
  weekStart: number;
  catches: LeaderboardEntry[];
  pvpWins: LeaderboardEntry[];
}

/** 全楼广播的一条（C5，S30）：「{用户名} 在{地点}抓到了{闪光}{精灵}」的原料。location 是地点编号。 */
export interface BroadcastItem {
  id: number;
  userId: number;
  userName: string;
  creatureId: string;
  shiny: boolean;
  location: string;
  at: number;
}

/** GET /api/broadcasts：broadcast 为 1 的最近几条，新的在前。 */
export interface BroadcastsResponse {
  broadcasts: BroadcastItem[];
}

/** 某种精灵的首抓（C5，S31）：捕捉时间最早的那条「抓到」记录。 */
export interface FirstCatchEntry {
  creatureId: string;
  userId: number;
  userName: string;
  at: number;
}

/** GET /api/first-catches：每种已有人抓到的精灵一条。 */
export interface FirstCatchesResponse {
  entries: FirstCatchEntry[];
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

/** 别人能看到的一只精灵（C4，S4）：交换时对方可以看到的收藏里的个体（不含技能、经验等存档细节）。 */
export interface PublicIndividual {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  shiny: boolean;
  traits: Traits;
}

/** 交换请求的状态（C4，S4、S23）。 */
export type TradeStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired' | 'failed';

/**
 * 交换请求的一行（C4，S4）。give 是发起方给出的（取自发起方现在的云端存档），want 是对方的（取自对方现在的云端存档）；
 * 那只精灵已经不在了为 null。
 */
export interface TradeView {
  id: number;
  from: { id: number; name: string };
  to: { id: number; name: string };
  give: PublicIndividual | null;
  want: PublicIndividual | null;
  status: TradeStatus;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

/** GET /api/players/:id/collection。 */
export interface CollectionResponse {
  individuals: PublicIndividual[];
}

/** POST /api/trades 的请求体。 */
export interface CreateTradeRequest {
  toId: number;
  giveUid: string;
  wantUid: string;
}

/** POST /api/trades 的响应（201）。 */
export interface CreateTradeResponse {
  trade: TradeView;
}

/** GET /api/trades：incoming 是发给我的，outgoing 是我发出的；都包括 pending 的和最近结束的，新的在前。 */
export interface TradesResponse {
  incoming: TradeView[];
  outgoing: TradeView[];
}

/** POST /api/trades/:id/accept 的响应：同意方自己的交付单（发起方的那张投在发起方的收件箱里）。 */
export interface AcceptTradeResponse {
  trade: TradeView;
  delivery: TradeDelivery;
}

/** GET /api/inbox：我还没确认应用的交付单，按时间从早到晚。 */
export interface InboxResponse {
  deliveries: TradeDelivery[];
}

/** POST /api/inbox/ack 的请求体。 */
export interface AckRequest {
  ids: string[];
}

const TRADE_STATUSES: readonly string[] = [
  'pending',
  'accepted',
  'declined',
  'cancelled',
  'expired',
  'failed',
];

/** 是不是交换请求的状态。 */
export function isTradeStatus(value: unknown): value is TradeStatus {
  return typeof value === 'string' && TRADE_STATUSES.includes(value);
}

/** 别人看到的一只精灵的结构检查。 */
export function isPublicIndividual(value: unknown): value is PublicIndividual {
  return (
    isRecord(value) &&
    typeof value.uid === 'string' &&
    typeof value.creatureId === 'string' &&
    typeof value.level === 'number' &&
    isStageId(value.stage) &&
    typeof value.shiny === 'boolean' &&
    isRecord(value.traits) &&
    typeof value.traits.indent === 'string' &&
    typeof value.traits.schedule === 'string' &&
    typeof value.traits.editor === 'string'
  );
}

/** 交换请求的一行的结构检查（只查顶层字段和两只精灵的结构）。 */
export function isTradeView(value: unknown): value is TradeView {
  if (!isRecord(value)) {
    return false;
  }
  const { give, want, from, to } = value;
  return (
    typeof value.id === 'number' &&
    isNamed(from) &&
    isNamed(to) &&
    (give === null || isPublicIndividual(give)) &&
    (want === null || isPublicIndividual(want)) &&
    isTradeStatus(value.status) &&
    typeof value.createdAt === 'number' &&
    typeof value.expiresAt === 'number' &&
    (value.resolvedAt === null || typeof value.resolvedAt === 'number')
  );
}

/** 交付单的结构检查：拿走的 uid、得到的个体（完整的存档个体）、对方用户名。 */
export function isTradeDelivery(value: unknown): value is TradeDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'trade' &&
    typeof value.at === 'number' &&
    typeof value.remove === 'string' &&
    isIndividual(value.add) &&
    typeof value.from === 'string'
  );
}

function isNamed(value: unknown): value is { id: number; name: string } {
  return isRecord(value) && typeof value.id === 'number' && typeof value.name === 'string';
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export const USER_NAME_MAX = 8;
export const PASSWORD_MIN = 6;
/** 广播栏和手里保留的广播条数（C5，S30），和服务端 server/config.ts 的 social.broadcastList 一致。 */
export const BROADCAST_LIST = 10;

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
