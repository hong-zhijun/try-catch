/**
 * 前后端共用的接口类型和纯函数（C2、C3）。只放类型和纯函数，不碰 DOM、不碰 node:*。
 * 规则见 docs/06-v0.3-decisions.md 的 S10、S11、S15、S16、S20–S22。
 */
import type {
  CoopDelivery,
  Delivery,
  ReviewDelivery,
  StressDelivery,
  TradeDelivery,
} from '../core/delivery';
import type { DutyDelivery, DutyStatus } from '../core/duty';
import type { IncidentDelivery, IncidentStatus } from '../core/incident';
import type { IterationDelivery } from '../core/iteration';
import type { Traits } from '../core/individual';
import type { PvpFighterView, PvpRecord, PvpResult } from '../core/pvp';
import { isIndividual, isStageId } from '../core/save';
import { isRecord } from '../core/world';
import type { GymClear, GymId } from '../data/gyms';
import { catchBlocks } from '../data/catch-blocks';
import type { BlockBundle } from '../data/supply-config';
import { locations } from '../data/locations';
import type { LocationId, StageId } from '../data/types';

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
  /** 别人挂着的、还没过期的协作求助数（C6，S33）：大于 0 时前端去取 GET /api/coop。 */
  coopOpen?: number;
  /**
   * 别人发的、还在有效期内的最新一条广播喇叭花的编号（J3，12 文档 2.3）：比手里的水位大，就去取 GET /api/horns。
   * 没有就不带。
   */
  latestHorn?: number;
  /** 进行中的线上事故（全楼 Boss）的摘要：工作台区块和「来事故了」的提示用。没有进行中的就不带。 */
  incident?: IncidentSummary;
  /** 本周迭代的摘要（v0.4）：工作台横条用。没有周期数据时不带。 */
  iteration?: IterationSummary;
  /** 值班室的摘要（v0.5）：工作台区块用。没有数据时不带。 */
  duty?: DutySummary;
  /** 评审台的摘要（v0.6）：工作台区块用。 */
  review?: ReviewSummary;
  /** 压测演练场的摘要（v0.6）：工作台区块用。 */
  stress?: StressSummary;
}

/** 同步时带的进行中线上事故摘要。damage 是全楼一共打掉的（不超过 maxHp）。 */
export interface IncidentSummary {
  id: number;
  bossId: string;
  maxHp: number;
  damage: number;
}

/** 线上事故贡献榜的一行：名次从 1 开始，按打掉的体力从多到少（一样多时先打到的在前）。 */
export interface IncidentRankEntry {
  rank: number;
  userId: number;
  name: string;
  damage: number;
  attacks: number;
}

/** 一次线上事故（全楼一起打的 Boss）。 */
export interface IncidentView {
  id: number;
  bossId: string;
  status: IncidentStatus;
  maxHp: number;
  /** 全楼一共打掉的体力，不超过 maxHp。 */
  damage: number;
  startedAt: number;
  endsAt: number;
  /** 距结束还有多少毫秒（服务器算好，前端只拿来显示）；不是进行中时为 0。 */
  endsInMs: number;
  /** Boss 出战带的技能（按它的个体差异算，攻略用）。 */
  skills: string[];
  /** 贡献榜前几名。 */
  board: IncidentRankEntry[];
  /** 我自己的：打掉多少、出战几次、名次（没打过时 rank 为 null）。 */
  mine: { damage: number; attacks: number; rank: number | null };
}

/** GET /api/incident。 */
export interface IncidentResponse {
  /** 最近的一次事故：进行中的，或者最近结束的；从来没有过为 null。 */
  incident: IncidentView | null;
  /** 今天还能出战几次。 */
  attacksLeft: number;
  /** 没有进行中的事故时，距下一次开始还有多少毫秒；有进行中的时为 null。 */
  nextInMs: number | null;
}

/** POST /api/incident/attack：这一场的回放和打掉的体力，外加打完以后的事故（同 GET）。 */
export interface IncidentAttackResponse extends IncidentResponse {
  attack: {
    record: PvpRecord;
    /** 算进血条的体力（最后一击不超过剩下的血）。 */
    damage: number;
    /** 这一场把血条打空了（事故解决）。 */
    finished: boolean;
  };
}

/** 协作求助的状态（C6，S33–S35）。 */
export type CoopStatus = 'open' | 'done' | 'expired';

/** 迭代周期的状态（v0.4）：进行中 / 已发版。 */
export type IterationStatus = 'open' | 'settled';

/** 一次迭代的摘要（同步响应里带，工作台横条用）。 */
export interface IterationSummary {
  id: number;
  /** 周期标签，例如 v2026.W49。 */
  label: string;
  startsAt: number;
  endsAt: number;
  /** 全楼目标（提交次数）。 */
  target: number;
  /** 全楼一共提交了几次。 */
  commits: number;
  /** 参与人数（至少贡献过 1 次）。 */
  participants: number;
  status: IterationStatus;
  /** 达成没有；进行中为 null，结算后才有。 */
  achieved: boolean | null;
  /** 进行中：距结算还有多少毫秒；已结算为 0。 */
  endsInMs: number;
  /** 已结算：距下个周期开始还有多少毫秒；进行中为 0。 */
  nextInMs: number;
}

/** 贡献榜的一行。 */
export interface IterationRankEntry {
  rank: number;
  userId: number;
  name: string;
  commits: number;
}

/** 我的贡献明细：四个来源各自的次数，加上折算后的总提交和名次。 */
export interface IterationMine {
  commits: number;
  rank: number | null;
  catch: number;
  pvpWin: number;
  incident: number;
  /** 值班通过的关数（v0.5）。 */
  duty: number;
}

/** GET /api/iteration。 */
export interface IterationView extends IterationSummary {
  /** 贡献榜前几名。 */
  board: IterationRankEntry[];
  mine: IterationMine;
  /** 结算后：奖励单已经投给我了。 */
  rewarded: boolean;
  /** 结算后我的奖励；进行中、或者我没参与时为 null。 */
  reward: { blocks: BlockBundle; points: number } | null;
}

/** GET /api/iteration。 */
export interface IterationResponse {
  /** 本周的迭代，或者最近一次已经结算的；没有为 null。 */
  iteration: IterationView | null;
}

/** 值班室的一张处理方案（v0.5）。 */
export interface DutyCardView {
  id: string;
  name: string;
  text: string;
}

/** 下一场的属性加成。 */
export interface DutyBuffView {
  atk?: number;
  def?: number;
  spd?: number;
}

/** 值班名单里的一只：当前体力和上限。 */
export interface DutyMemberView {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  shiny: boolean;
  hp: number;
  maxHp: number;
  fallen: boolean;
}

/** 当前这一局。 */
export interface DutyRunView {
  id: number;
  status: DutyStatus;
  /** 当前打第几关（0 开始）。 */
  alertIndex: number;
  cleared: number;
  rounds: number;
  pendingChoice: boolean;
  /** 三选一；不在选卡阶段时为空。 */
  offer: DutyCardView[];
  buff: DutyBuffView | null;
  members: DutyMemberView[];
}

/** 我本周最好的一局。 */
export interface DutyBestView {
  cleared: number;
  hpPercent: number;
  rounds: number;
  at: number;
}

/** 周榜的一行。 */
export interface DutyRankEntry {
  rank: number;
  userId: number;
  name: string;
  cleared: number;
  hpPercent: number;
  rounds: number;
}

/** GET /api/duty。 */
export interface DutyResponse {
  /** 有没有金徽章（解锁条件）。 */
  unlocked: boolean;
  /** 本周还剩几次。 */
  attemptsLeft: number;
  /** 正在打的那一局；没有为 null。 */
  run: DutyRunView | null;
  /** 我本周最好的一局；没打完过为 null。 */
  best: DutyBestView | null;
  /** 周榜前几名。 */
  board: DutyRankEntry[];
}

/** 打完一关的战果。 */
export interface DutyFightResponse extends DutyResponse {
  fight: {
    won: boolean;
    rounds: number;
    /** 打完以后的通过关数。 */
    cleared: number;
    /** 这一场倒下的个体 uid。 */
    fainted: string[];
  };
}

/** 值班室的摘要（同步响应里带，工作台区块用）。 */
export interface DutySummary {
  /** 本周还剩几次。 */
  attemptsLeft: number;
  /** 正在打的那一局：打到第几关、过了几关；没在打为 null。 */
  run: { alertIndex: number; cleared: number } | null;
  /** 本周最好成绩的通过关数；没打完过为 null。 */
  bestCleared: number | null;
}

/** 评审台（Code Review，v0.6）里一张 PR 的状态。 */
export type ReviewPrStatus = 'pending' | 'passed' | 'failed';

/** 一张待审或已审的 PR。未审完时 bugLine 和 verdictNote 都为 null（防剧透）。 */
export interface ReviewPrView {
  id: string;
  title: string;
  branch: string;
  authorCreatureId: string;
  lines: string[];
  status: ReviewPrStatus;
  triesLeft: number;
  maxTries: number;
  bugLine: number | null;
  verdictNote: string | null;
}

/** 评审台周榜的一行。 */
export interface ReviewRankEntry {
  rank: number;
  userId: number;
  name: string;
  passed: number;
  perfect: number;
}

/** 同步响应里的评审台摘要。 */
export interface ReviewSummary {
  pending: number;
  passedToday: number;
}

/** GET /api/review。 */
export interface ReviewResponse {
  prs: ReviewPrView[];
  passedToday: number;
  allPassedBonusClaimed: boolean;
  board: ReviewRankEntry[];
}

/** POST /api/review/submit 请求体：line 为 0 起的行号（打回），或 null（LGTM 合入）。 */
export interface ReviewSubmitRequest {
  prId: string;
  line: number | null;
}

/** POST /api/review/submit 响应体。 */
export interface ReviewSubmitResponse extends ReviewResponse {
  verdict: {
    correct: boolean;
    status: ReviewPrStatus;
    hint: string | null;
    delivery: ReviewDelivery | null;
  };
}

/** 压测演练场（Stress Test，v0.6）一局的状态。 */
export type StressStatus = 'open' | 'wiped' | 'left' | 'completed';

export interface StressEnemyView {
  creatureId: string;
  level: number;
  stage: StageId;
}

export interface StressMemberView {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  shiny: boolean;
  hp: number;
  maxHp: number;
  fallen: boolean;
}

export interface StressRunView {
  id: number;
  status: StressStatus;
  waves: number;
  qps: number;
  nextWave: number;
  nextQps: number;
  nextSpike: boolean;
  nextEnemies: StressEnemyView[];
  rounds: number;
  members: StressMemberView[];
}

export interface StressRankEntry {
  rank: number;
  userId: number;
  name: string;
  waves: number;
  qps: number;
  rounds: number;
}

export interface StressSummary {
  attemptsLeft: number;
  run: { waves: number; nextQps: number } | null;
  bestQps: number | null;
}

export interface StressResponse {
  attemptsLeft: number;
  run: StressRunView | null;
  bestWaves: number | null;
  bestQps: number | null;
  claimedMilestones: number[];
  board: StressRankEntry[];
}

export interface StressFightResponse extends StressResponse {
  fight: {
    won: boolean;
    wave: number;
    qps: number;
    rounds: number;
    fainted: string[];
    healed: number;
    delivery: StressDelivery | null;
  };
}

export interface StressLeaveResponse extends StressResponse {
  delivery: StressDelivery | null;
}

/**
 * 一次协作求助（C6，S33）。owner 是发起人，helper 是帮忙的人（没人帮时为 null）。
 * expiresInMs 是距过期还有多少毫秒（服务器算好，前端只拿来倒数显示）；不是 open 时为 0。
 */
export interface CoopView {
  id: number;
  owner: { id: number; name: string };
  creatureId: string;
  level: number;
  shiny: boolean;
  location: string;
  status: CoopStatus;
  expiresInMs: number;
  helper: { id: number; name: string } | null;
}

/** GET /api/coop：open 是别人挂着的求助；mine 是自己最近的一条（不管状态，没有为 null）。 */
export interface CoopListResponse {
  open: CoopView[];
  mine: CoopView | null;
}

/** POST /api/coop 的请求体：发起求助时的遭遇（C6，S33）。 */
export interface CreateCoopRequest {
  /** 遭遇的编号（Encounter.id），帮忙成功后发起人那只按它结束遭遇。 */
  encounterId: string;
  creatureId: string;
  level: number;
  shiny: boolean;
  location: string;
  traits: Traits;
}

/** POST /api/coop 的响应（201）。 */
export interface CreateCoopResponse {
  request: CoopView;
}

/** POST /api/coop/:id/join 的响应：这条求助和帮忙的人自己的交付单（C6，S34）。 */
export interface JoinCoopResponse {
  request: CoopView;
  delivery: CoopDelivery;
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

/** POST /api/horns 的请求体（J3，12 文档 2.3）：自然刷出一只广播喇叭花的游戏时间（毫秒）。 */
export interface CreateHornRequest {
  at: number;
}

/** POST /api/horns 的响应：recorded 为 false 表示同一个人在 windowMs 内已经记过一条，这次没有新增。 */
export interface CreateHornResponse {
  recorded: boolean;
}

/** 一条广播喇叭花（J3）：location 是地点编号，at 是刷出时的游戏时间（毫秒）。 */
export interface HornItem {
  id: number;
  userId: number;
  userName: string;
  location: string;
  at: number;
}

/** GET /api/horns：别人发的、有效期内、编号比 after 大的，编号从小到大。 */
export interface HornsResponse {
  horns: HornItem[];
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
  /** 道馆徽章（G21）：每座道馆已通过到第几轮（0 没有，1 铜，2 银，3 金）；没有存档的全 0。 */
  badges: Record<GymId, GymClear>;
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

/** GET /api/inbox：我还没确认应用的交付单（交换和协作捕捉都有），按时间从早到晚。 */
export interface InboxResponse {
  deliveries: Delivery[];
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

/** 协作捕捉的交付单（C6，S34）的结构检查。 */
export function isCoopDelivery(value: unknown): value is CoopDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'coop' &&
    typeof value.at === 'number' &&
    typeof value.creatureId === 'string' &&
    typeof value.level === 'number' &&
    typeof value.shiny === 'boolean' &&
    isLocationId(value.location) &&
    (value.traits === null || isTraits(value.traits)) &&
    (value.encounterId === null || typeof value.encounterId === 'string') &&
    typeof value.partner === 'string'
  );
}

/** 线上事故的交付单的结构检查。 */
export function isIncidentDelivery(value: unknown): value is IncidentDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'incident' &&
    typeof value.at === 'number' &&
    typeof value.incidentId === 'number' &&
    typeof value.bossId === 'string' &&
    typeof value.rank === 'number' &&
    isBlockBundle(value.blocks) &&
    typeof value.points === 'number'
  );
}

/** 一份捕获块：键都是捕获块编号，值都是不小于 0 的整数。 */
export function isBlockBundle(value: unknown): value is BlockBundle {
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).every(
    ([id, amount]) =>
      catchBlocks.some((block) => block.id === id) &&
      typeof amount === 'number' &&
      Number.isInteger(amount) &&
      amount >= 0,
  );
}

const INCIDENT_STATUSES: readonly string[] = ['open', 'resolved', 'expired'];

/** 是不是线上事故的状态。 */
export function isIncidentStatus(value: unknown): value is IncidentStatus {
  return typeof value === 'string' && INCIDENT_STATUSES.includes(value);
}

/** 迭代奖励的交付单（v0.4）的结构检查。 */
export function isIterationDelivery(value: unknown): value is IterationDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'iteration' &&
    typeof value.at === 'number' &&
    typeof value.iterationId === 'number' &&
    typeof value.label === 'string' &&
    typeof value.achieved === 'boolean' &&
    typeof value.rank === 'number' &&
    typeof value.commits === 'number' &&
    isBlockBundle(value.blocks) &&
    typeof value.points === 'number'
  );
}

/** 值班结算的交付单（v0.5）的结构检查。 */
export function isDutyDelivery(value: unknown): value is DutyDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'duty' &&
    typeof value.at === 'number' &&
    typeof value.runId === 'number' &&
    typeof value.cleared === 'number' &&
    Array.isArray(value.firstClear) &&
    value.firstClear.every((tier) => typeof tier === 'number') &&
    isBlockBundle(value.blocks) &&
    typeof value.points === 'number'
  );
}

/** 评审台的交付单（v0.6）的结构检查。 */
export function isReviewDelivery(value: unknown): value is ReviewDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'review' &&
    typeof value.at === 'number' &&
    typeof value.prTitle === 'string' &&
    typeof value.allPassedBonus === 'boolean' &&
    isBlockBundle(value.blocks) &&
    typeof value.points === 'number'
  );
}

/** 压测演练场的交付单（v0.6）的结构检查。 */
export function isStressDelivery(value: unknown): value is StressDelivery {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.kind === 'stress' &&
    typeof value.at === 'number' &&
    typeof value.runId === 'number' &&
    typeof value.waves === 'number' &&
    typeof value.qps === 'number' &&
    Array.isArray(value.milestones) &&
    value.milestones.every((wave) => typeof wave === 'number') &&
    isBlockBundle(value.blocks) &&
    typeof value.points === 'number'
  );
}

/** 收件箱里的任意一张交付单。 */
export function isDelivery(value: unknown): value is Delivery {
  return (
    isTradeDelivery(value) ||
    isCoopDelivery(value) ||
    isIncidentDelivery(value) ||
    isIterationDelivery(value) ||
    isDutyDelivery(value) ||
    isReviewDelivery(value) ||
    isStressDelivery(value)
  );
}

/** 个体差异（缩进、作息、编辑器）的结构检查。 */
export function isTraits(value: unknown): value is Traits {
  return (
    isRecord(value) &&
    typeof value.indent === 'string' &&
    typeof value.schedule === 'string' &&
    typeof value.editor === 'string'
  );
}

/** 协作求助的一行（C6）的结构检查。 */
export function isCoopView(value: unknown): value is CoopView {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    isNamed(value.owner) &&
    typeof value.creatureId === 'string' &&
    typeof value.level === 'number' &&
    typeof value.shiny === 'boolean' &&
    typeof value.location === 'string' &&
    isCoopStatus(value.status) &&
    typeof value.expiresInMs === 'number' &&
    (value.helper === null || isNamed(value.helper))
  );
}

function isCoopStatus(value: unknown): value is CoopStatus {
  return value === 'open' || value === 'done' || value === 'expired';
}

/** 是不是地点编号（和 src/data/locations.ts 的键一致）。 */
export function isLocationId(value: unknown): value is LocationId {
  return typeof value === 'string' && Object.hasOwn(locations, value);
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
export const CLIENT_VERSION = '0.6.0';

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
