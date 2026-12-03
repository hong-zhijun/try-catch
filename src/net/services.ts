import { isBossMode } from '../ui/boss/boss-mode';
import { toast } from '../ui/components/toast/toast-bus';
import { gameClock, gameStore, rng } from '../state/game-store';
import { sessionStore } from '../state/session-store';
import { localStorageAdapter } from '../state/storage';
import { createAccount } from './account';
import { createApiClient } from './api';
import { createBattleNotice } from './battle-notice';
import { createCoopNotice } from './coop-notice';
import { incidentRewardNoticesOf } from './incident-notice';
import { iterationRewardNoticesOf } from './iteration-notice';
import {
  dutyRewardNoticesOf,
  reviewRewardNoticesOf,
  stressRewardNoticesOf,
} from './duty-notice';
import { readAuth } from './auth-storage';
import { createHornSender } from './horn-notice';
import { createSyncEngine } from './sync';
import { createTradeNotice } from './trade-notice';
import { evolutionQueue } from '../state/evolution-queue';
import { subscribeHornSpawn } from '../state/horn-spawn';

/**
 * 网络和同步的单例（C2 3.8）。界面只从这里取，测试里直接用 createXxx 传假的依赖。
 */
export const apiClient = createApiClient({
  getToken: () => readAuth(localStorageAdapter)?.token ?? null,
  fetch: (input, init) => window.fetch(input, init),
});

/** 战报提示（C3，S21）：轮询拿到未读战报数后，有新的就弹 Toast。 */
const battleNotice = createBattleNotice({
  api: apiClient,
  notify: (notice) => toast(notice),
});

/** 交换的提示（C4，S24、S27）：交付单应用后弹「交换完成」，换到手的个体当场进化就排进进化演出队列。 */
const tradeNotice = createTradeNotice({
  notify: (notice) => toast(notice),
  queueEvolutions: (items) => evolutionQueue.getState().push(items),
});

/** 协作捕捉成功的提示（C6，4.1）：交付单应用后弹「和 {partner} 一起抓到了…」。 */
const coopNotice = createCoopNotice({
  notify: (notice) => toast(notice),
});

/** 自然刷出的广播喇叭花告诉服务器（J3，12 文档 2.3）：没登录（离线玩）就不发。 */
const hornSender = createHornSender({
  api: apiClient,
  isLoggedIn: () => sessionStore.getState().user !== null,
});
subscribeHornSpawn((at) => hornSender.send(at));

export const syncEngine = createSyncEngine({
  api: apiClient,
  game: gameStore,
  session: sessionStore,
  storage: localStorageAdapter,
  clock: gameClock,
  rng,
  timers: { setTimeout, clearTimeout },
  isHidden: () => document.hidden,
  notify: (notice) => toast(notice),
  onSynced: (info) => battleNotice.observe(info.unreadBattles ?? 0),
  onDelivered: (outcomes) => {
    tradeNotice.announce(outcomes);
    coopNotice.announce(outcomes);
    for (const notice of incidentRewardNoticesOf(outcomes)) toast(notice);
    for (const notice of iterationRewardNoticesOf(outcomes)) toast(notice);
    for (const notice of dutyRewardNoticesOf(outcomes)) toast(notice);
    for (const notice of reviewRewardNoticesOf(outcomes)) toast(notice);
    for (const notice of stressRewardNoticesOf(outcomes)) toast(notice);
  },
  // 老板键模式下广播不弹 Toast（C5，S30）
  isQuiet: isBossMode,
});

export const account = createAccount({
  api: apiClient,
  storage: localStorageAdapter,
  session: sessionStore,
  sync: syncEngine,
});

/** 启动时读登录状态：有令牌就直接进游戏（令牌失效时第一次请求会收到 unauthorized，自然回到登录页）。 */
sessionStore.setState({ user: readAuth(localStorageAdapter)?.user ?? null });
