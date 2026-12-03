import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  BroadcastItem,
  CoopView,
  DutySummary,
  IncidentSummary,
  IterationSummary,
  ReviewSummary,
  StressSummary,
  UserInfo,
} from '../shared/api';

/** 某种精灵的首抓（C5，S31）：谁、什么时候。 */
export interface FirstCatchInfo {
  userName: string;
  at: number;
}

/** 顶栏的同步状态：idle 还没开始同步；outdated 前端版本过旧，要刷新。 */
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'outdated';

/** 冲突弹窗上给玩家看的摘要。 */
export interface SaveSummary {
  /** 收藏里的精灵数。 */
  collection: number;
  /** 图鉴已捕获的种数。 */
  caught: number;
  /** 存档的最后更新时间（毫秒）。 */
  updatedAt: number;
}

/** 两份进度对不上时，等玩家选「用云端的 / 用这台的」。 */
export interface ConflictPrompt {
  cloud: SaveSummary;
  local: SaveSummary;
  resolve(choice: 'cloud' | 'local'): void;
}

export interface SessionState {
  /** 登录的用户；null 表示没登录，界面只显示登录页。 */
  user: UserInfo | null;
  status: SyncStatus;
  /** 等玩家选的时候不为 null，界面据此弹窗。 */
  conflict: ConflictPrompt | null;
  /** 存档已经读好（或确认离线、先用本地的），游戏界面才显示。 */
  ready: boolean;
  /** 我还没看的战报数（C3，防守方）。轮询时更新；收件箱红点和标签页标题用它。 */
  unreadBattles: number;
  /** 发给我的、还在等我回应的交换请求数（C4）。轮询时更新；收件箱红点和标签页标题用它。 */
  pendingTrades: number;
  /** 我挂着的发出请求里已经锁定（交换中）的个体 uid（C4，S23）。轮询时更新；履历表和合并用它。 */
  locked: string[];
  /** 最近的全楼广播（C5，S30），最多 BROADCAST_LIST 条，新的在前。轮询时合并进来；楼层页的广播栏用它。 */
  broadcasts: BroadcastItem[];
  /** 每种精灵的首抓（C5，S31）：编号 → 首抓的人和时间。轮询时更新；履历表用它。 */
  firstCatches: Record<string, FirstCatchInfo>;
  /** 别人挂着的、还没过期的协作求助（C6，S33）：楼层页顶部的横条用。轮询时更新，没有时为空数组。 */
  coopOpen: CoopView[];
  /** 我自己最近的一条协作求助（C6）：遭遇页用来显示等待和结果，null 表示没有。挂着的时候同步引擎每 3 秒问一次。 */
  coopMine: CoopView | null;
  /** 进行中的线上事故（全楼 Boss）的摘要：轮询时更新，没有进行中的为 null。工作台区块用它。 */
  incident: IncidentSummary | null;
  /** 本周迭代（v0.4）的摘要：轮询时更新，没有周期数据时为 null。工作台横条用它。 */
  iteration: IterationSummary | null;
  /** 值班室（v0.5）的摘要：轮询时更新。工作台区块用它。 */
  duty: DutySummary | null;
  /** 评审台（v0.6）的摘要：轮询时更新。工作台区块用它。 */
  review: ReviewSummary | null;
  /** 压测演练场（v0.6）的摘要：轮询时更新。工作台区块用它。 */
  stress: StressSummary | null;
}

export function createSessionStore(): StoreApi<SessionState> {
  return createStore<SessionState>()(() => ({
    user: null,
    status: 'idle',
    conflict: null,
    ready: false,
    unreadBattles: 0,
    pendingTrades: 0,
    locked: [],
    broadcasts: [],
    firstCatches: {},
    coopOpen: [],
    coopMine: null,
    incident: null,
    iteration: null,
    duty: null,
    review: null,
    stress: null,
  }));
}

/** 应用里共用的登录和同步状态。 */
export const sessionStore = createSessionStore();

/** 界面里取登录和同步状态的 hook，selector 与 zustand 相同。 */
export function useSession<T>(selector: (state: SessionState) => T): T {
  return useStore(sessionStore, selector);
}
