import type { Delivery } from '../core/delivery';
import { isGymClear } from '../core/save';
import { isRecord } from '../core/world';
import { GYM_IDS, type GymClear, type GymId } from '../data/gyms';
import { syncConfig } from '../data/sync-config';
import {
  isCoopDelivery,
  isCoopView,
  isDelivery,
  isIncidentStatus,
  isPublicIndividual,
  isPvpFighterView,
  isPvpRecord,
  isPvpResult,
  isTradeDelivery,
  isTradeView,
  type AcceptTradeResponse,
  type AckRequest,
  type ApiErrorBody,
  type AuthRequest,
  type AuthResponse,
  type BattleDetail,
  type BattleSummary,
  type BattlesResponse,
  type BroadcastItem,
  type BroadcastsResponse,
  type ChallengeRequest,
  type CollectionResponse,
  type CoopListResponse,
  type CoopView,
  type CreateCoopRequest,
  type CreateHornRequest,
  type CreateHornResponse,
  type CreateTradeRequest,
  type FirstCatchEntry,
  type FirstCatchesResponse,
  type HornItem,
  type HornsResponse,
  type IncidentAttackResponse,
  type IncidentRankEntry,
  type IncidentResponse,
  type IncidentSummary,
  type IncidentView,
  type InboxResponse,
  type JoinCoopResponse,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type PublicIndividual,
  type PlayerCard,
  type PlayersResponse,
  type SaveConflictBody,
  type SaveGetResponse,
  type SavePutRequest,
  type SavePutResponse,
  type SyncResponse,
  type TradesResponse,
  type TradeView,
  type UserInfo,
} from '../shared/api';

/** 服务器返回了非 2xx，或者 2xx 但内容不对。code、message 来自服务器的错误体。 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: unknown;

  constructor(status: number, code: string, message: string, body: unknown = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** 网络不通、超时。 */
export class NetworkError extends Error {
  constructor(message = '连不上服务器，稍后再试') {
    super(message);
    this.name = 'NetworkError';
  }
}

/**
 * 连不上后端：网络不通、超时，或者反向代理（nginx、开发时的 Vite 代理）在后端没起来时返回的 502 / 503 / 504。
 * 这些响应没有我们自己的错误体（code 是 http_<状态码>），按「离线」处理，而不是「出错」。
 */
// TODO(规则待定): 文档只写了「网络不通、超时」。这里把反向代理的 502 / 503 / 504 也算连不上（后端没起来时就是这样）。
export function isUnreachable(error: unknown): boolean {
  if (error instanceof NetworkError) {
    return true;
  }
  return (
    error instanceof ApiError &&
    [502, 503, 504].includes(error.status) &&
    error.code === `http_${error.status}`
  );
}

export interface ApiClient {
  register(req: AuthRequest): Promise<AuthResponse>;
  login(req: AuthRequest): Promise<AuthResponse>;
  logout(): Promise<void>;
  me(): Promise<UserInfo>;
  getSave(): Promise<SaveGetResponse>;
  putSave(req: SavePutRequest): Promise<SavePutResponse>;
  sync(): Promise<SyncResponse>;
  /** 同事列表（C3）。 */
  players(): Promise<PlayersResponse>;
  /** 挑战一位同事：服务器立刻打完一场，返回战报（带回放记录）。 */
  challenge(defenderId: number): Promise<BattleDetail>;
  /** 收件箱：自己参与的战报，新的在前。 */
  battles(): Promise<BattleSummary[]>;
  /** 一场战报的详情（只有双方能看）。 */
  battle(id: number): Promise<BattleDetail>;
  /** 防守方看过了这场战报。 */
  markBattleSeen(id: number): Promise<void>;
  /** 某位同事的收藏（C4，交换时选对方的精灵）。 */
  collection(playerId: number): Promise<PublicIndividual[]>;
  /** 发出交换请求（C4，S23）：返回这条请求。 */
  createTrade(req: CreateTradeRequest): Promise<TradeView>;
  /** 交换请求：发给我的（incoming）和我发出的（outgoing），都包括还没结束的和最近结束的。 */
  trades(): Promise<TradesResponse>;
  /** 同意（C4，S24）：返回这条请求和同意方自己的交付单。 */
  acceptTrade(id: number): Promise<AcceptTradeResponse>;
  /** 拒绝（只有对方能拒绝）。 */
  declineTrade(id: number): Promise<void>;
  /** 撤回（只有发起方能撤回）。 */
  cancelTrade(id: number): Promise<void>;
  /** 我还没确认应用的交付单（C4，S16；交换和协作捕捉都有）。 */
  inbox(): Promise<Delivery[]>;
  /** 确认已经应用的交付单（C4，S16）。 */
  ackDeliveries(ids: string[]): Promise<void>;
  /** 发起协作捕捉的求助（C6，S33）：返回这条求助。已经有挂着的求助时 409。 */
  startCoop(req: CreateCoopRequest): Promise<CoopView>;
  /** 协作求助：别人挂着的（open）和我最近的一条（mine）（C6）。 */
  coop(): Promise<CoopListResponse>;
  /** 帮忙（C6，S34）：返回这条求助和帮忙的人自己的交付单。已经有人帮了或过期了时 409。 */
  joinCoop(id: number): Promise<JoinCoopResponse>;
  /** 本周排行：捕获数和 PvP 胜场（C5，S29）。 */
  leaderboard(): Promise<LeaderboardResponse>;
  /** 稀有广播（C5，S30）：after 有值时只要编号比它大的；新的在前。 */
  broadcasts(after?: number): Promise<BroadcastItem[]>;
  /** 每种精灵的首抓（C5，S31）。 */
  firstCatches(): Promise<FirstCatchEntry[]>;
  /** 告诉服务器自己刷出了一只广播喇叭花（J3，12 文档 2.3）。同一个人 windowMs 内只记一条。 */
  sendHorn(req: CreateHornRequest): Promise<CreateHornResponse>;
  /** 别人发的、有效期内、编号比 after 大的广播喇叭花，编号从小到大（J3）。 */
  horns(after?: number): Promise<HornItem[]>;
  /** 线上事故：进行中的（或最近结束的）、今天还能出战几次、下一次多久以后开始。 */
  incident(): Promise<IncidentResponse>;
  /** 线上事故出战一次：服务器用云端存档的出战队伍打完一场，返回回放和打完以后的事故。 */
  attackIncident(): Promise<IncidentAttackResponse>;
}

/** 和 fetch 同形的函数，测试里传假的。 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientDeps {
  /** 当前的登录令牌；没有时返回 null。 */
  getToken(): string | null;
  fetch: FetchLike;
  /** 默认 ''（同源；开发时由 Vite 代理到后端）。 */
  baseUrl?: string;
}

export function createApiClient(deps: ApiClientDeps): ApiClient {
  const baseUrl = deps.baseUrl ?? '';

  /** 发一次请求，返回状态码和解析好的 JSON（没有或解析失败为 undefined）。非 2xx 抛 ApiError。 */
  async function call(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; data: unknown }> {
    const headers: Record<string, string> = {};
    const token = deps.getToken();
    if (token !== null) {
      headers.Authorization = `Bearer ${token}`;
    }
    let payload: string | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    let res: Response;
    let text: string;
    try {
      res = await deps.fetch(baseUrl + path, {
        method,
        headers,
        body: payload,
        signal: AbortSignal.timeout(syncConfig.requestTimeoutMs),
      });
      text = await res.text();
    } catch {
      throw new NetworkError();
    }

    const data = parseJson(text);
    if (!res.ok) {
      const error = errorBodyOf(data);
      if (error === null) {
        throw new ApiError(res.status, `http_${res.status}`, '服务器出错了', data);
      }
      throw new ApiError(res.status, error.code, error.message, data);
    }
    return { status: res.status, data };
  }

  /** 响应体不符合预期时抛 bad_response。 */
  const required = <T>(status: number, data: unknown, value: T | null): T => {
    if (value === null) {
      throw new ApiError(status, 'bad_response', '服务器返回的内容看不懂', data);
    }
    return value;
  };

  return {
    async register(req) {
      const { status, data } = await call('POST', '/api/register', req);
      return required(status, data, asAuthResponse(data));
    },
    async login(req) {
      const { status, data } = await call('POST', '/api/login', req);
      return required(status, data, asAuthResponse(data));
    },
    async logout() {
      await call('POST', '/api/logout');
    },
    async me() {
      const { status, data } = await call('GET', '/api/me');
      const user = isRecord(data) ? asUserInfo(data.user) : null;
      return required(status, data, user);
    },
    async getSave() {
      const { status, data } = await call('GET', '/api/save');
      return required(status, data, asSaveGetResponse(data));
    },
    async putSave(req) {
      const { status, data } = await call('PUT', '/api/save', req);
      return required(status, data, asSavePutResponse(data));
    },
    async sync() {
      const { status, data } = await call('GET', '/api/sync');
      return required(status, data, asSyncResponse(data));
    },
    async players() {
      const { status, data } = await call('GET', '/api/players');
      return required(status, data, asPlayersResponse(data));
    },
    async challenge(defenderId) {
      const req: ChallengeRequest = { defenderId };
      const { status, data } = await call('POST', '/api/challenges', req);
      return required(status, data, asBattleDetailOf(data));
    },
    async battles() {
      const { status, data } = await call('GET', '/api/battles');
      return required(status, data, asBattlesResponse(data)).battles;
    },
    async battle(id) {
      const { status, data } = await call('GET', `/api/battles/${id}`);
      return required(status, data, asBattleDetailOf(data));
    },
    async markBattleSeen(id) {
      await call('POST', `/api/battles/${id}/seen`);
    },
    async collection(playerId) {
      const { status, data } = await call('GET', `/api/players/${playerId}/collection`);
      return required(status, data, asCollectionResponse(data)).individuals;
    },
    async createTrade(req) {
      const { status, data } = await call('POST', '/api/trades', req);
      const trade = isRecord(data) ? asTradeView(data.trade) : null;
      return required(status, data, trade);
    },
    async trades() {
      const { status, data } = await call('GET', '/api/trades');
      return required(status, data, asTradesResponse(data));
    },
    async acceptTrade(id) {
      const { status, data } = await call('POST', `/api/trades/${id}/accept`);
      return required(status, data, asAcceptTradeResponse(data));
    },
    async declineTrade(id) {
      await call('POST', `/api/trades/${id}/decline`);
    },
    async cancelTrade(id) {
      await call('POST', `/api/trades/${id}/cancel`);
    },
    async inbox() {
      const { status, data } = await call('GET', '/api/inbox');
      return required(status, data, asInboxResponse(data)).deliveries;
    },
    async ackDeliveries(ids) {
      const body: AckRequest = { ids };
      await call('POST', '/api/inbox/ack', body);
    },
    async startCoop(req) {
      const { status, data } = await call('POST', '/api/coop', req);
      const view = isRecord(data) ? asCoopView(data.request) : null;
      return required(status, data, view);
    },
    async coop() {
      const { status, data } = await call('GET', '/api/coop');
      return required(status, data, asCoopListResponse(data));
    },
    async joinCoop(id) {
      const { status, data } = await call('POST', `/api/coop/${id}/join`);
      return required(status, data, asJoinCoopResponse(data));
    },
    async leaderboard() {
      const { status, data } = await call('GET', '/api/leaderboard');
      return required(status, data, asLeaderboardResponse(data));
    },
    async broadcasts(after) {
      const query = after === undefined ? '' : `?after=${after}`;
      const { status, data } = await call('GET', `/api/broadcasts${query}`);
      return required(status, data, asBroadcastsResponse(data)).broadcasts;
    },
    async firstCatches() {
      const { status, data } = await call('GET', '/api/first-catches');
      return required(status, data, asFirstCatchesResponse(data)).entries;
    },
    async sendHorn(req) {
      const body: CreateHornRequest = req;
      const { status, data } = await call('POST', '/api/horns', body);
      return required(status, data, asCreateHornResponse(data));
    },
    async horns(after) {
      const query = after === undefined ? '' : `?after=${after}`;
      const { status, data } = await call('GET', `/api/horns${query}`);
      return required(status, data, asHornsResponse(data)).horns;
    },
    async incident() {
      const { status, data } = await call('GET', '/api/incident');
      return required(status, data, asIncidentResponse(data));
    },
    async attackIncident() {
      const { status, data } = await call('POST', '/api/incident/attack');
      return required(status, data, asIncidentAttackResponse(data));
    },
  };
}

/** PUT /api/save 返回 409 时，错误体里带着云端的 rev 和存档；不是这个形状返回 null。 */
export function asConflictBody(body: unknown): SaveConflictBody | null {
  if (!isRecord(body) || typeof body.rev !== 'number' || !('save' in body)) {
    return null;
  }
  const error = errorBodyOf(body);
  if (error === null) {
    return null;
  }
  return { error, rev: body.rev, save: body.save };
}

function parseJson(text: string): unknown {
  if (text === '') {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
}

function errorBodyOf(body: unknown): ApiErrorBody['error'] | null {
  if (!isRecord(body) || !isRecord(body.error)) {
    return null;
  }
  const { code, message } = body.error;
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null;
}

function asUserInfo(value: unknown): UserInfo | null {
  if (!isRecord(value) || typeof value.id !== 'number' || typeof value.name !== 'string') {
    return null;
  }
  return { id: value.id, name: value.name };
}

function asAuthResponse(value: unknown): AuthResponse | null {
  if (!isRecord(value) || typeof value.token !== 'string') {
    return null;
  }
  const user = asUserInfo(value.user);
  return user === null ? null : { token: value.token, user };
}

function asSaveGetResponse(value: unknown): SaveGetResponse | null {
  if (!isRecord(value) || typeof value.rev !== 'number' || !('save' in value)) {
    return null;
  }
  return { rev: value.rev, save: value.save };
}

function asSavePutResponse(value: unknown): SavePutResponse | null {
  return isRecord(value) && typeof value.rev === 'number' ? { rev: value.rev } : null;
}

function asSyncResponse(value: unknown): SyncResponse | null {
  if (
    !isRecord(value) ||
    typeof value.rev !== 'number' ||
    typeof value.appVersion !== 'string' ||
    typeof value.saveVersion !== 'number'
  ) {
    return null;
  }
  // 之后的里程碑加的字段都是可选的（没有就是 undefined，用的地方按 0 或空算）
  return {
    rev: value.rev,
    appVersion: value.appVersion,
    saveVersion: value.saveVersion,
    unreadBattles: optionalNumber(value.unreadBattles),
    pendingTrades: optionalNumber(value.pendingTrades),
    deliveries: optionalNumber(value.deliveries),
    locked: optionalStrings(value.locked),
    latestBroadcast: optionalNumber(value.latestBroadcast),
    coopOpen: optionalNumber(value.coopOpen),
    latestHorn: optionalNumber(value.latestHorn),
    incident: asIncidentSummary(value.incident) ?? undefined,
  };
}

/** 同步里的进行中事故摘要；没有或结构不对都当没有。 */
function asIncidentSummary(value: unknown): IncidentSummary | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.bossId !== 'string' ||
    typeof value.maxHp !== 'number' ||
    typeof value.damage !== 'number'
  ) {
    return null;
  }
  return { id: value.id, bossId: value.bossId, maxHp: value.maxHp, damage: value.damage };
}

function asIncidentRankEntry(value: unknown): IncidentRankEntry | null {
  if (
    !isRecord(value) ||
    typeof value.rank !== 'number' ||
    typeof value.userId !== 'number' ||
    typeof value.name !== 'string' ||
    typeof value.damage !== 'number' ||
    typeof value.attacks !== 'number'
  ) {
    return null;
  }
  return {
    rank: value.rank,
    userId: value.userId,
    name: value.name,
    damage: value.damage,
    attacks: value.attacks,
  };
}

function asIncidentView(value: unknown): IncidentView | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.bossId !== 'string' ||
    !isIncidentStatus(value.status) ||
    typeof value.maxHp !== 'number' ||
    typeof value.damage !== 'number' ||
    typeof value.startedAt !== 'number' ||
    typeof value.endsAt !== 'number' ||
    typeof value.endsInMs !== 'number' ||
    !isRecord(value.mine)
  ) {
    return null;
  }
  const board = allOf(value.board, asIncidentRankEntry);
  const mine = value.mine;
  // Boss 的技能是后加的字段：没有或不对就当空的（攻略里不列招式）
  const skills = Array.isArray(value.skills)
    ? value.skills.filter((item): item is string => typeof item === 'string')
    : [];
  if (
    board === null ||
    typeof mine.damage !== 'number' ||
    typeof mine.attacks !== 'number' ||
    (mine.rank !== null && typeof mine.rank !== 'number')
  ) {
    return null;
  }
  return {
    id: value.id,
    bossId: value.bossId,
    status: value.status,
    maxHp: value.maxHp,
    damage: value.damage,
    startedAt: value.startedAt,
    endsAt: value.endsAt,
    endsInMs: value.endsInMs,
    skills,
    board,
    mine: { damage: mine.damage, attacks: mine.attacks, rank: mine.rank },
  };
}

function asIncidentResponse(value: unknown): IncidentResponse | null {
  if (
    !isRecord(value) ||
    typeof value.attacksLeft !== 'number' ||
    (value.nextInMs !== null && typeof value.nextInMs !== 'number')
  ) {
    return null;
  }
  const incident = value.incident === null ? null : asIncidentView(value.incident);
  if (value.incident !== null && incident === null) {
    return null;
  }
  return { incident, attacksLeft: value.attacksLeft, nextInMs: value.nextInMs };
}

function asIncidentAttackResponse(value: unknown): IncidentAttackResponse | null {
  const base = asIncidentResponse(value);
  if (base === null || !isRecord(value) || !isRecord(value.attack)) {
    return null;
  }
  const attack = value.attack;
  if (
    !isPvpRecord(attack.record) ||
    typeof attack.damage !== 'number' ||
    typeof attack.finished !== 'boolean'
  ) {
    return null;
  }
  return {
    ...base,
    attack: { record: attack.record, damage: attack.damage, finished: attack.finished },
  };
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

/** 字符串数组；有一项不是字符串就整个当没有（undefined）。 */
function optionalStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length === value.length ? items : undefined;
}

function asCollectionResponse(value: unknown): CollectionResponse | null {
  if (!isRecord(value) || !Array.isArray(value.individuals)) {
    return null;
  }
  const individuals = value.individuals.filter(isPublicIndividual);
  return individuals.length === value.individuals.length ? { individuals } : null;
}

function asTradeView(value: unknown): TradeView | null {
  return isTradeView(value) ? value : null;
}

function asTradeViews(value: unknown): TradeView[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const views = value.filter(isTradeView);
  return views.length === value.length ? views : null;
}

function asTradesResponse(value: unknown): TradesResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const incoming = asTradeViews(value.incoming);
  const outgoing = asTradeViews(value.outgoing);
  return incoming === null || outgoing === null ? null : { incoming, outgoing };
}

function asAcceptTradeResponse(value: unknown): AcceptTradeResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const trade = asTradeView(value.trade);
  return trade === null || !isTradeDelivery(value.delivery)
    ? null
    : { trade, delivery: value.delivery };
}

function asInboxResponse(value: unknown): InboxResponse | null {
  if (!isRecord(value) || !Array.isArray(value.deliveries)) {
    return null;
  }
  const deliveries = value.deliveries.filter(isDelivery);
  return deliveries.length === value.deliveries.length ? { deliveries } : null;
}

function asCoopView(value: unknown): CoopView | null {
  return isCoopView(value) ? value : null;
}

/** GET /api/coop（C6）。 */
function asCoopListResponse(value: unknown): CoopListResponse | null {
  if (!isRecord(value) || !Array.isArray(value.open)) {
    return null;
  }
  const open = value.open.map(asCoopView);
  if (open.some((view) => view === null)) {
    return null;
  }
  const mine = value.mine === null ? null : asCoopView(value.mine);
  if (value.mine !== null && mine === null) {
    return null;
  }
  return { open: open.filter((view): view is CoopView => view !== null), mine };
}

/** POST /api/coop/:id/join（C6）：这条求助和帮忙的人自己的交付单。 */
function asJoinCoopResponse(value: unknown): JoinCoopResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const request = asCoopView(value.request);
  return request === null || !isCoopDelivery(value.delivery)
    ? null
    : { request, delivery: value.delivery };
}

function asNamed(value: unknown): { id: number; name: string } | null {
  if (!isRecord(value) || typeof value.id !== 'number' || typeof value.name !== 'string') {
    return null;
  }
  return { id: value.id, name: value.name };
}

function asPlayerCard(value: unknown): PlayerCard | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.name !== 'string' ||
    typeof value.caught !== 'number' ||
    typeof value.challengesLeftVs !== 'number' ||
    !Array.isArray(value.defense)
  ) {
    return null;
  }
  const defense = value.defense.filter(isPvpFighterView);
  if (defense.length !== value.defense.length) {
    return null;
  }
  const badges = asBadges(value.badges);
  if (badges === null) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    caught: value.caught,
    defense,
    challengesLeftVs: value.challengesLeftVs,
    badges,
  };
}

/** 道馆徽章（G21）：每座道馆都有、等级是 0–3 的整数；缺了或者不对返回 null。 */
function asBadges(value: unknown): Record<GymId, GymClear> | null {
  if (!isRecord(value)) {
    return null;
  }
  const badges = {} as Record<GymId, GymClear>;
  for (const id of GYM_IDS) {
    const level = value[id];
    if (!isGymClear(level)) {
      return null;
    }
    badges[id] = level;
  }
  return badges;
}

function asPlayersResponse(value: unknown): PlayersResponse | null {
  if (!isRecord(value) || typeof value.challengesLeft !== 'number' || !Array.isArray(value.players)) {
    return null;
  }
  const players = value.players.map(asPlayerCard);
  if (players.some((player) => player === null)) {
    return null;
  }
  return {
    players: players.filter((player): player is PlayerCard => player !== null),
    challengesLeft: value.challengesLeft,
  };
}

function asBattleSummary(value: unknown): BattleSummary | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.at !== 'number' ||
    !isPvpResult(value.result) ||
    typeof value.unread !== 'boolean'
  ) {
    return null;
  }
  const attacker = asNamed(value.attacker);
  const defender = asNamed(value.defender);
  if (attacker === null || defender === null) {
    return null;
  }
  return {
    id: value.id,
    at: value.at,
    attacker,
    defender,
    result: value.result,
    unread: value.unread,
  };
}

function asBattlesResponse(value: unknown): BattlesResponse | null {
  if (!isRecord(value) || !Array.isArray(value.battles)) {
    return null;
  }
  const battles = value.battles.map(asBattleSummary);
  if (battles.some((battle) => battle === null)) {
    return null;
  }
  return { battles: battles.filter((battle): battle is BattleSummary => battle !== null) };
}

/** 数组里每一项都要按 parse 解析；有一项不对就整个返回 null。 */
function allOf<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (parsed === null) {
      return null;
    }
    items.push(parsed);
  }
  return items;
}

function asLeaderboardEntry(value: unknown): LeaderboardEntry | null {
  if (
    !isRecord(value) ||
    typeof value.userId !== 'number' ||
    typeof value.name !== 'string' ||
    typeof value.count !== 'number' ||
    typeof value.rank !== 'number'
  ) {
    return null;
  }
  return { userId: value.userId, name: value.name, count: value.count, rank: value.rank };
}

/** GET /api/leaderboard（C5，S29）。 */
function asLeaderboardResponse(value: unknown): LeaderboardResponse | null {
  if (!isRecord(value) || typeof value.weekStart !== 'number') {
    return null;
  }
  const catches = allOf(value.catches, asLeaderboardEntry);
  const pvpWins = allOf(value.pvpWins, asLeaderboardEntry);
  return catches === null || pvpWins === null
    ? null
    : { weekStart: value.weekStart, catches, pvpWins };
}

function asBroadcastItem(value: unknown): BroadcastItem | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.userId !== 'number' ||
    typeof value.userName !== 'string' ||
    typeof value.creatureId !== 'string' ||
    typeof value.shiny !== 'boolean' ||
    typeof value.location !== 'string' ||
    typeof value.at !== 'number'
  ) {
    return null;
  }
  return {
    id: value.id,
    userId: value.userId,
    userName: value.userName,
    creatureId: value.creatureId,
    shiny: value.shiny,
    location: value.location,
    at: value.at,
  };
}

/** GET /api/broadcasts（C5，S30）。 */
function asBroadcastsResponse(value: unknown): BroadcastsResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const broadcasts = allOf(value.broadcasts, asBroadcastItem);
  return broadcasts === null ? null : { broadcasts };
}

/** POST /api/horns（J3）。 */
function asCreateHornResponse(value: unknown): CreateHornResponse | null {
  return isRecord(value) && typeof value.recorded === 'boolean'
    ? { recorded: value.recorded }
    : null;
}

function asHornItem(value: unknown): HornItem | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.userId !== 'number' ||
    typeof value.userName !== 'string' ||
    typeof value.location !== 'string' ||
    typeof value.at !== 'number'
  ) {
    return null;
  }
  return {
    id: value.id,
    userId: value.userId,
    userName: value.userName,
    location: value.location,
    at: value.at,
  };
}

/** GET /api/horns（J3）。 */
function asHornsResponse(value: unknown): HornsResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const horns = allOf(value.horns, asHornItem);
  return horns === null ? null : { horns };
}

function asFirstCatchEntry(value: unknown): FirstCatchEntry | null {
  if (
    !isRecord(value) ||
    typeof value.creatureId !== 'string' ||
    typeof value.userId !== 'number' ||
    typeof value.userName !== 'string' ||
    typeof value.at !== 'number'
  ) {
    return null;
  }
  return {
    creatureId: value.creatureId,
    userId: value.userId,
    userName: value.userName,
    at: value.at,
  };
}

/** GET /api/first-catches（C5，S31）。 */
function asFirstCatchesResponse(value: unknown): FirstCatchesResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const entries = allOf(value.entries, asFirstCatchEntry);
  return entries === null ? null : { entries };
}

/** POST /api/challenges 和 GET /api/battles/:id 的响应里 battle 字段是一场战报的详情。 */
function asBattleDetailOf(value: unknown): BattleDetail | null {
  if (!isRecord(value)) {
    return null;
  }
  const summary = asBattleSummary(value.battle);
  if (summary === null || !isRecord(value.battle) || !isPvpRecord(value.battle.record)) {
    return null;
  }
  return { ...summary, record: value.battle.record };
}
