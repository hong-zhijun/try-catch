import { toast } from '../ui/components/toast/toast-bus';
import { gameClock, gameStore, rng } from '../state/game-store';
import { sessionStore } from '../state/session-store';
import { localStorageAdapter } from '../state/storage';
import { createAccount } from './account';
import { createApiClient } from './api';
import { createBattleNotice } from './battle-notice';
import { readAuth } from './auth-storage';
import { createSyncEngine } from './sync';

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
});

export const account = createAccount({
  api: apiClient,
  storage: localStorageAdapter,
  session: sessionStore,
  sync: syncEngine,
});

/** 启动时读登录状态：有令牌就直接进游戏（令牌失效时第一次请求会收到 unauthorized，自然回到登录页）。 */
sessionStore.setState({ user: readAuth(localStorageAdapter)?.user ?? null });
