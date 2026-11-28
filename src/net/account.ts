import type { StoreApi } from 'zustand/vanilla';
import type { AuthRequest, UserInfo } from '../shared/api';
import type { SessionState } from '../state/session-store';
import type { KeyValueStorage } from '../state/storage';
import type { ApiClient } from './api';
import { clearAuth, writeAuth } from './auth-storage';
import type { SyncEngine } from './sync';

/** 注册、登录、退出。失败时抛出 ApiError 或 NetworkError，由界面显示。 */
export interface AccountService {
  register(req: AuthRequest): Promise<void>;
  login(req: AuthRequest): Promise<void>;
  logout(): Promise<void>;
}

export interface AccountDeps {
  api: ApiClient;
  storage: KeyValueStorage;
  session: StoreApi<SessionState>;
  sync: SyncEngine;
}

export function createAccount(deps: AccountDeps): AccountService {
  const { api, storage, session, sync } = deps;

  /** 记住登录状态；界面据此进入游戏，游戏界面挂载时由同步引擎 start。 */
  const enter = (token: string, user: UserInfo): void => {
    writeAuth(storage, { token, user });
    session.setState({
      user,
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
    });
  };

  return {
    async register(req) {
      const res = await api.register(req);
      enter(res.token, res.user);
    },
    async login(req) {
      const res = await api.login(req);
      enter(res.token, res.user);
    },
    async logout() {
      // 先把没传的改动传上去（失败也继续），再通知服务器（失败也继续），最后清登录状态
      await sync.flush();
      try {
        await api.logout();
      } catch {
        // 网络不通时服务器那边的令牌留着，没关系：本机已经忘掉它
      }
      clearAuth(storage);
      sync.stop();
      session.setState({
        user: null,
        status: 'idle',
        conflict: null,
        ready: false,
        unreadBattles: 0,
        pendingTrades: 0,
        locked: [],
        coopOpen: [],
        coopMine: null,
      });
    },
  };
}
