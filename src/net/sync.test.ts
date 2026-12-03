import type { StoreApi } from 'zustand/vanilla';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameClock, createManualClock, type ManualClock } from '../core/clock';
import type { CoopDelivery, TradeDelivery } from '../core/delivery';
import { createRng } from '../core/rng';
import { newSave, SAVE_VERSION, type Individual, type SaveV10 } from '../core/save';
import { defaultLoadout, skillsKnownAt } from '../core/stats';
import { coopConfig } from '../data/coop-config';
import { creatures } from '../data/creatures';
import { syncConfig } from '../data/sync-config';
import {
  CLIENT_VERSION,
  type BroadcastItem,
  type CoopView,
  type HornItem,
  type SaveGetResponse,
  type SavePutResponse,
  type SyncResponse,
  type UserInfo,
} from '../shared/api';
import { createGameStore, type GameState } from '../state/game-store';
import { createSessionStore, type SessionState } from '../state/session-store';
import type { KeyValueStorage } from '../state/storage';
import { ApiError, NetworkError, type ApiClient } from './api';
import { AUTH_KEY, writeAuth } from './auth-storage';
import { HORN_KEY } from './horn-notice';
import { createSyncEngine, readSyncMeta, SYNC_KEY, type SyncEngine, type SyncNotice } from './sync';

const NOW = 1_764_300_000_000;
const USER: UserInfo = { id: 1, name: '甲' };
const SAVE_VERSION_NOW = SAVE_VERSION;

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
    },
    remove: (key) => {
      data.delete(key);
    },
  };
}

/** 一份本机同步状态的 JSON，放进存储用。 */
function syncMeta(ownerId: number | null, rev: number, dirty: boolean): string {
  return JSON.stringify({ ownerId, rev, dirty });
}

/** 按 JSON 往返一次：和云端存进去、读出来的样子一致。 */
function asCloud(save: SaveV10): unknown {
  const value: unknown = JSON.parse(JSON.stringify(save));
  return value;
}

function fakeApi() {
  const inbox = vi.fn<ApiClient['inbox']>(async () => []);
  const ackDeliveries = vi.fn<ApiClient['ackDeliveries']>(async () => undefined);
  const broadcasts = vi.fn<ApiClient['broadcasts']>(async () => []);
  const firstCatches = vi.fn<ApiClient['firstCatches']>(async () => []);
  const coop = vi.fn<ApiClient['coop']>(async () => ({ open: [], mine: null }));
  const horns = vi.fn<ApiClient['horns']>(async () => []);
  const sync = vi.fn<ApiClient['sync']>();
  sync.mockResolvedValue({ rev: 0, appVersion: CLIENT_VERSION, saveVersion: SAVE_VERSION_NOW });
  const getSave = vi.fn<ApiClient['getSave']>();
  getSave.mockResolvedValue({ rev: 0, save: null });
  const putSave = vi.fn<ApiClient['putSave']>();
  putSave.mockImplementation(async (req): Promise<SavePutResponse> => ({ rev: req.baseRev + 1 }));
  const api: ApiClient = {
    register: vi.fn<ApiClient['register']>(),
    login: vi.fn<ApiClient['login']>(),
    logout: vi.fn<ApiClient['logout']>(async () => undefined),
    me: vi.fn<ApiClient['me']>(),
    getSave,
    putSave,
    sync,
    players: vi.fn<ApiClient['players']>(),
    challenge: vi.fn<ApiClient['challenge']>(),
    battles: vi.fn<ApiClient['battles']>(async () => []),
    battle: vi.fn<ApiClient['battle']>(),
    markBattleSeen: vi.fn<ApiClient['markBattleSeen']>(async () => undefined),
    collection: vi.fn<ApiClient['collection']>(async () => []),
    createTrade: vi.fn<ApiClient['createTrade']>(),
    trades: vi.fn<ApiClient['trades']>(async () => ({ incoming: [], outgoing: [] })),
    acceptTrade: vi.fn<ApiClient['acceptTrade']>(),
    declineTrade: vi.fn<ApiClient['declineTrade']>(async () => undefined),
    cancelTrade: vi.fn<ApiClient['cancelTrade']>(async () => undefined),
    inbox,
    ackDeliveries,
    leaderboard: vi.fn<ApiClient['leaderboard']>(async () => ({
      weekStart: 0,
      catches: [],
      pvpWins: [],
    })),
    broadcasts,
    firstCatches,
    startCoop: vi.fn<ApiClient['startCoop']>(),
    coop,
    joinCoop: vi.fn<ApiClient['joinCoop']>(),
    sendHorn: vi.fn<ApiClient['sendHorn']>(async () => ({ recorded: true })),
    horns,
    incident: vi.fn<ApiClient['incident']>(),
    attackIncident: vi.fn<ApiClient['attackIncident']>(),
    iteration: vi.fn<ApiClient['iteration']>(async () => ({ iteration: null })),
    duty: vi.fn<ApiClient['duty']>(),
    startDuty: vi.fn<ApiClient['startDuty']>(),
    fightDuty: vi.fn<ApiClient['fightDuty']>(),
    chooseDuty: vi.fn<ApiClient['chooseDuty']>(),
    leaveDuty: vi.fn<ApiClient['leaveDuty']>(),
    review: vi.fn<ApiClient['review']>(),
    submitReview: vi.fn<ApiClient['submitReview']>(),
    stress: vi.fn<ApiClient['stress']>(),
    startStress: vi.fn<ApiClient['startStress']>(),
    fightStress: vi.fn<ApiClient['fightStress']>(),
    leaveStress: vi.fn<ApiClient['leaveStress']>(),
  };
  return {
    api,
    sync,
    getSave,
    putSave,
    inbox,
    ackDeliveries,
    broadcasts,
    firstCatches,
    coop,
    horns,
  };
}

/**
 * 假定时器，外面包一层 vi.fn 记下每次调用的 this。
 * 浏览器的 setTimeout 不接受别的 this（会报 Illegal invocation），所以引擎必须不带 this 调用它，见 sync.ts。
 */
function fakeTimers() {
  return { setTimeout: vi.fn(setTimeout), clearTimeout: vi.fn(clearTimeout) };
}

interface Harness {
  engine: SyncEngine;
  game: StoreApi<GameState>;
  session: StoreApi<SessionState>;
  storage: ReturnType<typeof memoryStorage>;
  clock: ManualClock;
  api: ReturnType<typeof fakeApi>;
  timers: ReturnType<typeof fakeTimers>;
  notices: SyncNotice[];
  hidden: { value: boolean };
  /** 老板键模式（C5）：为 true 时广播不弹。 */
  quiet: { value: boolean };
}

function setup(storage = memoryStorage()): Harness {
  const clock = createManualClock(NOW);
  const gameClock = createGameClock(clock);
  const game = createGameStore({ clock: gameClock, rng: createRng(12), storage });
  const session = createSessionStore();
  const api = fakeApi();
  const timers = fakeTimers();
  const notices: SyncNotice[] = [];
  const hidden = { value: false };
  const quiet = { value: false };
  const engine = createSyncEngine({
    api: api.api,
    game,
    session,
    storage,
    clock: gameClock,
    rng: createRng(4),
    timers,
    isHidden: () => hidden.value,
    isQuiet: () => quiet.value,
    notify: (notice) => {
      notices.push(notice);
    },
  });
  return { engine, game, session, storage, clock, api, timers, notices, hidden, quiet };
}

/** 让时间走过 ms（假定时器），并让排队中的网络操作跑完。 */
async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** 初始化成「已同步」的一份存档：本地和云端同一版本（rev 1）。 */
function syncedHarness(): Harness {
  const storage = memoryStorage();
  storage.set(SYNC_KEY, syncMeta(USER.id, 1, false));
  const h = setup(storage);
  const save = h.game.getState().save;
  h.api.getSave.mockResolvedValue({ rev: 1, save: asCloud(save) });
  return h;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('登录后的初始化', () => {
  it('无主存档 + 云端没有 → 把本地存档上传，并记下这个账号', async () => {
    const h = setup();
    h.api.getSave.mockResolvedValue({ rev: 0, save: null } satisfies SaveGetResponse);

    await h.engine.start(USER);
    await pass(1);

    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    const request = h.api.putSave.mock.calls[0][0];
    expect(request.baseRev).toBe(0);
    expect(request.save).toEqual(h.game.getState().save);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 1, dirty: false });
    expect(h.session.getState()).toMatchObject({ user: USER, ready: true, status: 'synced' });
  });

  it('无主存档 + 收藏超过 1 只 + 云端有存档 → 弹冲突，选云端的就换过去', async () => {
    const h = setup();
    const local = newSave(NOW, createRng(5));
    h.game
      .getState()
      .loadSave(asCloud({ ...local, collection: [...local.collection, ...local.collection] }));
    const cloud = newSave(NOW + 1000, createRng(6));
    h.api.getSave.mockResolvedValue({ rev: 3, save: asCloud(cloud) });

    await h.engine.start(USER);
    const prompt = h.session.getState().conflict;
    expect(prompt).not.toBeNull();
    expect(prompt?.cloud).toEqual({
      collection: cloud.collection.length,
      caught: cloud.dex.caught.length,
      updatedAt: cloud.updatedAt,
    });
    expect(prompt?.local.collection).toBe(2 * local.collection.length);
    expect(h.api.putSave).not.toHaveBeenCalled();

    prompt?.resolve('cloud');
    expect(h.session.getState().conflict).toBeNull();
    expect(h.game.getState().save.playerId).toBe(cloud.playerId);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 3, dirty: false });
  });

  it('无主存档 + 收藏超过 1 只 + 选「用这台的」→ 以云端的版本为基础覆盖上传', async () => {
    const h = setup();
    const local = newSave(NOW, createRng(5));
    h.game
      .getState()
      .loadSave(asCloud({ ...local, collection: [...local.collection, ...local.collection] }));
    h.api.getSave.mockResolvedValue({ rev: 3, save: asCloud(newSave(NOW, createRng(6))) });

    await h.engine.start(USER);
    h.session.getState().conflict?.resolve('local');
    await pass(1);

    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.putSave.mock.calls[0][0].baseRev).toBe(3);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 4, dirty: false });
  });

  it('本地存档属于别的账号 + 云端没有 → 新建一份并上传，不上传旧的', async () => {
    const storage = memoryStorage();
    storage.set(SYNC_KEY, syncMeta(99, 2, true));
    const h = setup(storage);
    const oldSave = newSave(NOW, createRng(7));
    h.game.getState().loadSave(asCloud(oldSave));
    h.api.getSave.mockResolvedValue({ rev: 0, save: null });

    await h.engine.start(USER);
    await pass(1);

    const uploaded = h.api.putSave.mock.calls[0][0].save;
    expect(uploaded).toEqual(h.game.getState().save);
    expect(h.game.getState().save.playerId).not.toBe(oldSave.playerId);
    expect(readSyncMeta(h.storage).ownerId).toBe(USER.id);
  });

  it('离线启动：先用本地的，状态显示离线，之后轮询时再初始化', async () => {
    const h = setup();
    h.api.getSave.mockRejectedValueOnce(new NetworkError());

    await h.engine.start(USER);
    expect(h.session.getState()).toMatchObject({ ready: true, status: 'offline' });
    expect(h.api.putSave).not.toHaveBeenCalled();

    h.api.getSave.mockResolvedValue({ rev: 0, save: null });
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.session.getState().status).toBe('synced');
  });
});

describe('上传', () => {
  it('收藏变化后 2 秒上传，只有世界变化不会马上上传', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    expect(h.api.putSave).not.toHaveBeenCalled();

    h.game.getState().markSeen(creatures[1].id);
    await pass(syncConfig.debounceMs - 100);
    expect(h.api.putSave).not.toHaveBeenCalled();
    await pass(200);
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.putSave.mock.calls[0][0].baseRev).toBe(1);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 2, dirty: false });
  });

  it('只有世界变化：不立刻上传，最多 5 分钟传一次', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);

    h.game.getState().tick();
    await pass(60_000);
    expect(h.api.putSave).not.toHaveBeenCalled();

    await pass(syncConfig.worldIntervalMs);
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
  });

  it('持续改动时，从第一次变化起最多 10 秒就上传一次', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);

    // 每秒一次改动，防抖一直不触发；从第一次改动起 10 秒，最多等待，此时上传一次
    const ids = creatures.slice(1, 11).map((c) => c.id);
    for (const id of ids) {
      h.game.getState().markSeen(id);
      await pass(1_000);
    }
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.putSave.mock.calls[0][0].baseRev).toBe(1);
  });

  it('flush 立刻上传，不等计时', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().markSeen(creatures[1].id);

    await h.engine.flush();
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
  });

  it('上传 409 且本地有没传的改动：弹冲突；选云端的后存档被换掉', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().markSeen(creatures[1].id);

    const cloud = newSave(NOW + 500, createRng(9));
    h.api.putSave.mockRejectedValueOnce(
      new ApiError(409, 'conflict', '存档已经在另一台设备更新过了', {
        error: { code: 'conflict', message: '存档已经在另一台设备更新过了' },
        rev: 4,
        save: asCloud(cloud),
      }),
    );
    await pass(syncConfig.debounceMs);
    expect(h.session.getState().conflict).not.toBeNull();
    // 等玩家选的时候不显示「同步中」
    expect(h.session.getState().status).toBe('error');
    expect(h.api.putSave).toHaveBeenCalledTimes(1);

    h.session.getState().conflict?.resolve('cloud');
    expect(h.session.getState().conflict).toBeNull();
    expect(h.session.getState().status).toBe('synced');
    expect(h.game.getState().save.playerId).toBe(cloud.playerId);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 4, dirty: false });
  });

  it('上传 409 时选「用这台的」：以云端的 rev 为基础再传一次', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().markSeen(creatures[1].id);

    h.api.putSave.mockRejectedValueOnce(
      new ApiError(409, 'conflict', 'x', {
        error: { code: 'conflict', message: 'x' },
        rev: 4,
        save: asCloud(newSave(NOW, createRng(9))),
      }),
    );
    await pass(syncConfig.debounceMs);
    h.session.getState().conflict?.resolve('local');
    await pass(1);

    expect(h.api.putSave).toHaveBeenCalledTimes(2);
    expect(h.api.putSave.mock.calls[1][0].baseRev).toBe(4);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 5, dirty: false });
  });

  it('上传 409 但本地没有没传的重要改动：静默换成云端的，不弹窗', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const cloud = newSave(NOW + 500, createRng(9));
    h.api.putSave.mockRejectedValueOnce(
      new ApiError(409, 'conflict', 'x', {
        error: { code: 'conflict', message: 'x' },
        rev: 4,
        save: asCloud(cloud),
      }),
    );

    h.game.getState().tick();
    await h.engine.flush();

    expect(h.session.getState().conflict).toBeNull();
    expect(h.game.getState().save.playerId).toBe(cloud.playerId);
  });

  it('网络错误：状态显示离线，30 秒后重试成功就恢复已同步', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.putSave.mockRejectedValueOnce(new NetworkError());
    h.game.getState().markSeen(creatures[1].id);

    await pass(syncConfig.debounceMs);
    expect(h.session.getState().status).toBe('offline');

    await pass(syncConfig.retryMs);
    expect(h.api.putSave).toHaveBeenCalledTimes(2);
    expect(h.session.getState().status).toBe('synced');
  });

  it('登录失效（401）：清掉登录状态，回到登录页，并提醒', async () => {
    const h = syncedHarness();
    writeAuth(h.storage, { token: 't', user: USER });
    h.session.setState({ user: USER });
    await h.engine.start(USER);
    h.api.putSave.mockRejectedValueOnce(
      new ApiError(401, 'unauthorized', '登录已失效，请重新登录'),
    );
    h.game.getState().markSeen(creatures[1].id);

    await pass(syncConfig.debounceMs);
    expect(h.session.getState().user).toBeNull();
    expect(h.storage.get(AUTH_KEY)).toBeNull();
    expect(h.notices.map((n) => n.title)).toContain('登录已失效');
  });

  it('存档没传上去（服务器拒收）：提示，状态显示出错', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.putSave.mockRejectedValueOnce(new ApiError(413, 'too_large', '存档太大，传不上去'));
    h.game.getState().markSeen(creatures[1].id);

    await pass(syncConfig.debounceMs);
    expect(h.session.getState().status).toBe('error');
    expect(h.notices).toContainEqual({
      type: 'error',
      title: '存档没传上去',
      text: '存档太大，传不上去',
    });
  });
});

describe('轮询和换存档', () => {
  it('云端有更新、本地没有没传的改动：拉下来', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const cloud = newSave(NOW + 900, createRng(10));
    h.api.sync.mockResolvedValue({
      rev: 2,
      appVersion: CLIENT_VERSION,
      saveVersion: SAVE_VERSION_NOW,
    } satisfies SyncResponse);
    h.api.getSave.mockResolvedValue({ rev: 2, save: asCloud(cloud) });

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.game.getState().save.playerId).toBe(cloud.playerId);
    expect(readSyncMeta(h.storage)).toEqual({ ownerId: USER.id, rev: 2, dirty: false });
  });

  it('战斗中拉到新存档：先不换，战斗结束再换', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const local = h.game.getState().save;
    const cloud = newSave(NOW + 900, createRng(10));
    h.api.sync.mockResolvedValue({
      rev: 3,
      appVersion: CLIENT_VERSION,
      saveVersion: SAVE_VERSION_NOW,
    });
    h.api.getSave.mockResolvedValue({ rev: 3, save: asCloud(cloud) });

    h.game.getState().beginBattle('workspace');
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.getSave).toHaveBeenCalled();
    expect(h.game.getState().save.playerId).toBe(local.playerId);

    h.game.getState().cancelBattle();
    expect(h.game.getState().save.playerId).toBe(cloud.playerId);
    expect(readSyncMeta(h.storage).rev).toBe(3);
  });

  it('版本过旧：状态显示有新版本，不再上传', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.sync.mockResolvedValue({ rev: 1, appVersion: '0.2.0', saveVersion: SAVE_VERSION_NOW });

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.session.getState().status).toBe('outdated');
    expect(h.notices.map((n) => n.title)).toContain('游戏有新版本');

    h.game.getState().markSeen(creatures[1].id);
    await pass(syncConfig.debounceMs * 2);
    await h.engine.flush();
    expect(h.api.putSave).not.toHaveBeenCalled();
  });

  it('后台时轮询间隔更长', async () => {
    const h = syncedHarness();
    h.hidden.value = true;
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.sync).not.toHaveBeenCalled();
    await pass(syncConfig.pollHiddenMs);
    expect(h.api.sync).toHaveBeenCalled();
  });
});

describe('停止', () => {
  it('stop 后不再上传、不再轮询，本地存档和 tc.sync 保留', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().markSeen(creatures[1].id);
    h.engine.stop();

    await pass(syncConfig.debounceMs * 2 + syncConfig.pollVisibleMs);
    expect(h.api.putSave).not.toHaveBeenCalled();
    expect(h.api.sync).not.toHaveBeenCalled();
    expect(h.session.getState()).toMatchObject({ status: 'idle', ready: false, conflict: null });
    // 没传上去的改动要记住，下次登录再处理
    expect(h.storage.get(SYNC_KEY)).toBe(syncMeta(USER.id, 1, true));
  });

  it('tc.sync 里有没传的改动：下次启动先按 dirty 处理（云端版本相同则直接上传）', async () => {
    const storage = memoryStorage();
    storage.set(SYNC_KEY, syncMeta(USER.id, 1, true));
    const h = setup(storage);
    const save = h.game.getState().save;
    h.api.getSave.mockResolvedValue({ rev: 1, save: asCloud(save) });

    await h.engine.start(USER);
    await pass(1);
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.putSave.mock.calls[0][0].baseRev).toBe(1);
  });
});

describe('定时器', () => {
  it('定时器不带 this 调用（浏览器的 setTimeout 对别的 this 会报 Illegal invocation）', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().tick();
    h.game.getState().markSeen(creatures[1].id);
    await pass(syncConfig.debounceMs + 1);

    expect(h.timers.setTimeout.mock.contexts.length).toBeGreaterThan(0);
    for (const context of h.timers.setTimeout.mock.contexts) {
      expect(context).toBeUndefined();
    }
    h.engine.stop();
    for (const context of h.timers.clearTimeout.mock.contexts) {
      expect(context).toBeUndefined();
    }
  });
});

describe('连不上后端', () => {
  it('反向代理返回 502（后端没起来）：状态显示离线，30 秒后重试', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.putSave.mockRejectedValueOnce(new ApiError(502, 'http_502', '服务器出错了'));
    h.game.getState().markSeen(creatures[1].id);

    await pass(syncConfig.debounceMs);
    expect(h.session.getState().status).toBe('offline');
    expect(h.notices).toEqual([]);

    await pass(syncConfig.retryMs);
    expect(h.api.putSave).toHaveBeenCalledTimes(2);
    expect(h.session.getState().status).toBe('synced');
  });
});

/** 一张交付单：拿走当前收藏里第一只（开局那只蛋），得到一只 Lv.9 的警告虫。 */
function deliveryOf(h: Harness, id: string): TradeDelivery {
  const removed = h.game.getState().save.collection[0];
  const added: Individual = {
    uid: 'gggggggggggg',
    creatureId: '001',
    level: 9,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
    shiny: false,
    caughtAt: NOW,
    location: 'pantry',
    reviewed: false,
    learned: skillsKnownAt('001', 9),
    loadout: defaultLoadout('001', 9),
  };
  return { id, kind: 'trade', at: NOW, remove: removed.uid, add: added, from: '乙' };
}

describe('交付单（C4，S16）', () => {
  it('轮询发现收件箱有单：取来、应用、立刻上传，上传成功后确认', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const delivery = deliveryOf(h, 'delivery-1');
    h.api.sync.mockResolvedValue({
      rev: 1,
      appVersion: CLIENT_VERSION,
      saveVersion: SAVE_VERSION_NOW,
      deliveries: 1,
    } satisfies SyncResponse);
    h.api.inbox.mockResolvedValue([delivery]);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.inbox).toHaveBeenCalledTimes(1);
    expect(h.game.getState().save.collection.map((item) => item.uid)).toContain('gggggggggggg');
    expect(h.game.getState().save.collection.map((item) => item.uid)).not.toContain(
      delivery.remove,
    );
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.ackDeliveries).toHaveBeenCalledWith(['delivery-1']);
  });

  it('上传失败时不确认；下次轮询再取到，应用过的不会再应用，上传成功后才确认', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.sync.mockResolvedValue({
      rev: 1,
      appVersion: CLIENT_VERSION,
      saveVersion: SAVE_VERSION_NOW,
      deliveries: 1,
    } satisfies SyncResponse);
    h.api.inbox.mockResolvedValue([deliveryOf(h, 'delivery-1')]);
    h.api.putSave.mockRejectedValueOnce(new NetworkError());

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.ackDeliveries).not.toHaveBeenCalled();

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.ackDeliveries).toHaveBeenCalledWith(['delivery-1']);
    const count = h.game.getState().save.collection.filter((item) => item.uid === 'gggggggggggg');
    expect(count).toHaveLength(1);
  });

  it('applyDeliveries（同意交换后）：照单应用、上传、确认', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const delivery = deliveryOf(h, 'delivery-2');

    await h.engine.applyDeliveries([delivery]);
    expect(h.game.getState().save.collection.map((item) => item.uid)).toContain('gggggggggggg');
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.ackDeliveries).toHaveBeenCalledWith(['delivery-2']);
  });

  it('轮询同时更新待处理的交换请求数和锁定的个体', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.api.sync.mockResolvedValue({
      rev: 1,
      appVersion: CLIENT_VERSION,
      saveVersion: SAVE_VERSION_NOW,
      pendingTrades: 2,
      locked: ['aaaaaaaaaaaa'],
    } satisfies SyncResponse);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.session.getState()).toMatchObject({ pendingTrades: 2, locked: ['aaaaaaaaaaaa'] });
    expect(h.api.inbox).not.toHaveBeenCalled();
  });
});

/** 一条广播（都在机房）。 */
function broadcastOf(
  id: number,
  userId: number,
  userName: string,
  creatureId = '019',
): BroadcastItem {
  return { id, userId, userName, creatureId, shiny: false, location: 'server-room', at: NOW };
}

/** 假的服务器广播列表：按 after 返回编号更大的，新的在前，最多 10 条（和服务端一致）。 */
function serveBroadcasts(h: Harness, list: BroadcastItem[]): void {
  h.api.broadcasts.mockImplementation(async (after) =>
    list
      .filter((item) => item.id > (after ?? 0))
      .sort((a, b) => b.id - a.id)
      .slice(0, 10),
  );
}

/** 一次轮询的回复：版本一致、没有别的变化，可以带上要的字段。 */
function syncInfo(extra: Partial<SyncResponse> = {}): SyncResponse {
  return { rev: 1, appVersion: CLIENT_VERSION, saveVersion: SAVE_VERSION_NOW, ...extra };
}

describe('稀有广播和首抓（C5，S30、S31）', () => {
  it('登录后第一次拉到的广播不弹提示；之后新来的、不是自己的弹一次，自己的不弹', async () => {
    const h = syncedHarness();
    const list = [broadcastOf(1, 2, '乙'), broadcastOf(2, 2, '乙')];
    serveBroadcasts(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 2 }));
    await h.engine.start(USER);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.broadcasts).toHaveBeenCalledTimes(1);
    expect(h.api.broadcasts).toHaveBeenNthCalledWith(1, undefined);
    expect(h.session.getState().broadcasts.map((item) => item.id)).toEqual([2, 1]);
    expect(h.notices).toEqual([]);

    list.push(broadcastOf(3, 2, '乙', '014'), broadcastOf(4, USER.id, '甲'));
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 4 }));
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.broadcasts).toHaveBeenLastCalledWith(2);
    expect(h.session.getState().broadcasts.map((item) => item.id)).toEqual([4, 3, 2, 1]);
    expect(h.notices).toEqual([{ type: 'info', title: '乙 在机房抓到了借用检查蟹' }]);
  });

  it('页面在后台时不弹，新的照样进列表', async () => {
    const h = syncedHarness();
    const list = [broadcastOf(1, 2, '乙')];
    serveBroadcasts(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 1 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    list.push(broadcastOf(2, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 2 }));
    h.hidden.value = true;
    await pass(syncConfig.pollHiddenMs + 1);
    expect(h.notices).toEqual([]);
    expect(h.session.getState().broadcasts.map((item) => item.id)).toEqual([2, 1]);
  });

  it('老板键模式下不弹广播的 Toast，列表照样更新', async () => {
    const h = syncedHarness();
    const list = [broadcastOf(1, 2, '乙')];
    serveBroadcasts(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 1 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    list.push(broadcastOf(2, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 2 }));
    h.quiet.value = true;
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.notices).toEqual([]);
    expect(h.session.getState().broadcasts.map((item) => item.id)).toEqual([2, 1]);
  });

  it('首抓：登录后拉一次；本地抓到的种数变了、或者最新广播变了，才再拉', async () => {
    const h = syncedHarness();
    const first019 = { creatureId: '019', userId: 2, userName: '乙', at: NOW - 10 };
    h.api.firstCatches.mockResolvedValue([first019]);
    h.api.sync.mockResolvedValue(syncInfo());
    await h.engine.start(USER);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(1);
    expect(h.session.getState().firstCatches).toEqual({ '019': { userName: '乙', at: NOW - 10 } });

    // 什么都没变：不再拉
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(1);

    // 自己多抓到一种（图鉴变长了）：重拉
    const save = h.game.getState().save;
    h.game.setState({
      save: { ...save, dex: { ...save.dex, caught: [...save.dex.caught, '014'] } },
    });
    h.api.firstCatches.mockResolvedValue([
      first019,
      { creatureId: '014', userId: USER.id, userName: '甲', at: NOW },
    ]);
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(2);
    expect(h.session.getState().firstCatches['014']).toEqual({ userName: '甲', at: NOW });

    // 有新广播（最新编号变了）：也重拉
    h.api.sync.mockResolvedValue(syncInfo({ latestBroadcast: 7 }));
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(3);
  });

  it('首抓：世界每秒都在走（没有没传的重要改动，只有世界和日志的改动）时照样拉', async () => {
    const h = syncedHarness();
    h.api.firstCatches.mockResolvedValue([]);
    h.api.sync.mockResolvedValue(syncInfo());
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(1);

    // 抓到一种（重要改动），等它传上去
    const save = h.game.getState().save;
    h.game.setState({
      save: { ...save, dex: { ...save.dex, caught: [...save.dex.caught, '014'] } },
    });
    await pass(3_000);
    expect(h.api.putSave).toHaveBeenCalledTimes(1);

    // 之后只有世界和日志在变（pending 为真，但没有没传的重要改动）：下一次轮询照样拉首抓
    const uploaded = h.game.getState().save;
    h.game.setState({ save: { ...uploaded, log: [{ at: NOW, text: 'x', tone: 'plain' }] } });
    h.api.firstCatches.mockResolvedValue([
      { creatureId: '014', userId: USER.id, userName: '甲', at: NOW },
    ]);
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.firstCatches).toHaveBeenCalledTimes(2);
    expect(h.session.getState().firstCatches['014']).toEqual({ userName: '甲', at: NOW });
  });
});

/** 一条协作求助（默认是乙在机房喊的，挂着，还有 60 秒）。 */
function coopView(overrides: Partial<CoopView> = {}): CoopView {
  return {
    id: 1,
    owner: { id: 2, name: '乙' },
    creatureId: '008',
    level: 18,
    shiny: false,
    location: 'server-room',
    status: 'open',
    expiresInMs: coopConfig.windowMs,
    helper: null,
    ...overrides,
  };
}

/** 发起人那张交付单：带遭遇里的个体差异和遭遇编号。 */
function coopDeliveryOf(id: string, encounterId: string | null): CoopDelivery {
  return {
    id,
    kind: 'coop',
    at: NOW,
    creatureId: '008',
    level: 18,
    shiny: false,
    location: 'server-room',
    traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
    encounterId,
    partner: '乙',
  };
}

describe('协作捕捉（C6，S33–S35）', () => {
  it('自己有挂着的求助：轮询间隔变成 3 秒；被帮了（done）后恢复 15 秒', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const mine = coopView({ id: 7, owner: { id: USER.id, name: USER.name } });
    h.api.coop.mockResolvedValue({ open: [], mine });

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.sync).toHaveBeenCalledTimes(1);
    expect(h.session.getState().coopMine).toMatchObject({ id: 7, status: 'open' });

    await pass(coopConfig.pollMs);
    expect(h.api.sync).toHaveBeenCalledTimes(2);
    await pass(coopConfig.pollMs);
    expect(h.api.sync).toHaveBeenCalledTimes(3);

    // 别人帮了：下一次轮询拿到 done，交付单在同一次轮询里去取
    h.api.coop.mockResolvedValue({
      open: [],
      mine: { ...mine, status: 'done', expiresInMs: 0, helper: { id: 3, name: '丙' } },
    });
    await pass(coopConfig.pollMs);
    expect(h.api.sync).toHaveBeenCalledTimes(4);
    expect(h.session.getState().coopMine?.status).toBe('done');
    expect(h.api.inbox).toHaveBeenCalledTimes(1);

    // 恢复：3 秒后不再轮询，再过 12 秒（合计 15 秒）才问下一次
    await pass(coopConfig.pollMs);
    expect(h.api.sync).toHaveBeenCalledTimes(4);
    await pass(syncConfig.pollVisibleMs - coopConfig.pollMs);
    expect(h.api.sync).toHaveBeenCalledTimes(5);
  });

  it('别人挂着的求助进横条：第一次拉到的不弹提示，之后新出现的页面可见时弹一次；没了横条清空', async () => {
    const h = syncedHarness();
    const first = coopView({ id: 1 });
    h.api.sync.mockResolvedValue(syncInfo({ coopOpen: 1 }));
    h.api.coop.mockResolvedValue({ open: [first], mine: null });
    await h.engine.start(USER);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.session.getState().coopOpen).toEqual([first]);
    expect(h.notices).toEqual([]);

    const second = coopView({ id: 2, owner: { id: 3, name: '丙' } });
    h.api.sync.mockResolvedValue(syncInfo({ coopOpen: 2 }));
    h.api.coop.mockResolvedValue({ open: [first, second], mine: null });
    await pass(syncConfig.pollVisibleMs);
    expect(h.session.getState().coopOpen.map((view) => view.id)).toEqual([1, 2]);
    expect(h.notices).toEqual([
      { type: 'info', title: '丙 在机房遇到了死锁双蛇，快去楼层页帮忙' },
    ]);

    // 没有别人挂着的了：横条清空（这一轮不再取列表）
    h.api.sync.mockResolvedValue(syncInfo({ coopOpen: 0 }));
    h.api.coop.mockClear();
    await pass(syncConfig.pollVisibleMs);
    expect(h.session.getState().coopOpen).toEqual([]);
    expect(h.api.coop).not.toHaveBeenCalled();
  });

  it('老板键模式下新求助不弹提示，横条照样有', async () => {
    const h = syncedHarness();
    h.api.sync.mockResolvedValue(syncInfo({ coopOpen: 0 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    const later = coopView({ id: 5 });
    h.quiet.value = true;
    h.api.sync.mockResolvedValue(syncInfo({ coopOpen: 1 }));
    h.api.coop.mockResolvedValue({ open: [later], mine: null });
    await pass(syncConfig.pollVisibleMs);
    expect(h.notices).toEqual([]);
    expect(h.session.getState().coopOpen).toEqual([later]);
  });

  it('自己的求助被帮了：交付单在轮询里取来应用（遭遇结束、那只进收藏），应用后上传并确认', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    h.game.getState().debug.forceSpawn('server-room', '008');
    const encounter = h.game.getState().save.world.locations['server-room'].encounter;
    expect(encounter).not.toBeNull();
    const encounterId = encounter?.id ?? 'missing';

    const mine = coopView({ id: 9, owner: { id: USER.id, name: USER.name } });
    h.api.coop.mockResolvedValue({ open: [], mine });
    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.session.getState().coopMine?.status).toBe('open');

    h.api.inbox.mockResolvedValue([coopDeliveryOf('coop-delivery-1', encounterId)]);
    h.api.sync.mockResolvedValue(syncInfo({ deliveries: 1 }));
    h.api.coop.mockResolvedValue({
      open: [],
      mine: { ...mine, status: 'done', expiresInMs: 0, helper: { id: 2, name: '乙' } },
    });
    await pass(coopConfig.pollMs);

    expect(h.game.getState().save.world.locations['server-room'].encounter).toBeNull();
    expect(h.game.getState().save.collection.map((item) => item.creatureId)).toContain('008');
    expect(h.api.putSave).toHaveBeenCalled();
    expect(h.api.ackDeliveries).toHaveBeenCalledWith(['coop-delivery-1']);
  });

  it('帮忙的人当场应用（applyDeliveries）：拿到的那只是自己随机的个体差异，照单上传、确认', async () => {
    const h = syncedHarness();
    await h.engine.start(USER);
    const helper: CoopDelivery = { ...coopDeliveryOf('coop-helper-1', null), traits: null };

    await h.engine.applyDeliveries([helper]);
    const got = h.game.getState().save.collection.find((item) => item.creatureId === '008');
    expect(got).toMatchObject({ level: 18, shiny: false, location: 'server-room', reviewed: false });
    expect(got?.traits).toEqual(expect.objectContaining({ indent: expect.any(String) }));
    expect(h.api.putSave).toHaveBeenCalledTimes(1);
    expect(h.api.ackDeliveries).toHaveBeenCalledWith(['coop-helper-1']);
  });
});

function hornOf(id: number, userId: number, userName: string, at = NOW): HornItem {
  return { id, userId, userName, location: 'message-queue', at };
}

/** 假的服务器喇叭列表：按 after 返回编号更大的，从小到大（和服务端一致，只给别人的由调用方放进去）。 */
function serveHorns(h: Harness, list: HornItem[]): void {
  h.api.horns.mockImplementation(async (after) =>
    list.filter((item) => item.id > (after ?? 0)).sort((a, b) => a.id - b.id),
  );
}

/** 同一台设备上的水位（tc.horn）。 */
function hornWatermarkOf(storage: KeyValueStorage): unknown {
  const raw = storage.get(HORN_KEY);
  return raw === null ? null : JSON.parse(raw);
}

describe('广播喇叭花（J3，12 文档 2.3）', () => {
  it('登录后第一次轮询：水位设成当前最新，不补历史（不取列表、不弹、不引来）', async () => {
    const h = syncedHarness();
    h.game.getState().debug.markAllCaught();
    const list = [hornOf(1, 2, '乙'), hornOf(2, 2, '乙')];
    serveHorns(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 2 }));
    await h.engine.start(USER);

    await pass(syncConfig.pollVisibleMs + 1);
    expect(h.api.horns).not.toHaveBeenCalled();
    expect(h.notices).toEqual([]);
    expect(h.game.getState().save.world.locations['message-queue'].encounter).toBeNull();
    expect(hornWatermarkOf(h.storage)).toEqual({ userId: USER.id, seen: 2 });
  });

  it('之后新来的、别人的喇叭花：弹一条 Toast，消息队列引来一只（fromHorn）；自己发的不弹不引来', async () => {
    const h = syncedHarness();
    h.game.getState().debug.markAllCaught();
    const list: HornItem[] = [];
    serveHorns(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 0 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    list.push(hornOf(1, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 1 }));
    await pass(syncConfig.pollVisibleMs);
    expect(h.api.horns).toHaveBeenLastCalledWith(0);
    expect(h.notices).toEqual([{ type: 'info', title: '📢 乙 在消息队列遇到了广播喇叭花' }]);
    expect(h.game.getState().save.world.locations['message-queue'].encounter).toMatchObject({
      creatureId: '081',
      fromHorn: true,
    });
    expect(hornWatermarkOf(h.storage)).toEqual({ userId: USER.id, seen: 1 });

    // 自己发的（服务器不会在 latestHorn 里算，但万一混进列表）：不弹，也不再引来；别人的 3 号照常处理
    list.push(hornOf(2, USER.id, '甲'), hornOf(3, 3, '丙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 3 }));
    await pass(syncConfig.pollVisibleMs);
    expect(h.api.horns).toHaveBeenLastCalledWith(1);
    expect(h.notices.map((notice) => notice.title)).toEqual([
      '📢 乙 在消息队列遇到了广播喇叭花',
      '📢 丙 在消息队列遇到了广播喇叭花',
    ]);
    expect(hornWatermarkOf(h.storage)).toEqual({ userId: USER.id, seen: 3 });
  });

  it('消息队列已经有遭遇：只弹 Toast，遭遇不覆盖', async () => {
    const h = syncedHarness();
    h.game.getState().debug.markAllCaught();
    h.game.getState().debug.forceSpawn('message-queue', '019');
    const list: HornItem[] = [];
    serveHorns(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 0 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    list.push(hornOf(1, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 1 }));
    await pass(syncConfig.pollVisibleMs);
    expect(h.notices).toHaveLength(1);
    const encounter = h.game.getState().save.world.locations['message-queue'].encounter;
    expect(encounter).toMatchObject({ creatureId: '019' });
    expect(encounter?.fromHorn).toBeUndefined();
  });

  it('老板键模式下不弹 Toast，但照样在消息队列引来一只', async () => {
    const h = syncedHarness();
    h.game.getState().debug.markAllCaught();
    const list: HornItem[] = [];
    serveHorns(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 0 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);

    list.push(hornOf(1, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 1 }));
    h.quiet.value = true;
    await pass(syncConfig.pollVisibleMs);
    expect(h.notices).toEqual([]);
    const encounter = h.game.getState().save.world.locations['message-queue'].encounter;
    expect(encounter?.fromHorn).toBe(true);
  });

  it('刷新页面（新的引擎、同一个存储）：水位还在，已经处理过的不再处理', async () => {
    const h = syncedHarness();
    h.game.getState().debug.markAllCaught();
    const list: HornItem[] = [];
    serveHorns(h, list);
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 0 }));
    await h.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);
    list.push(hornOf(1, 2, '乙'));
    h.api.sync.mockResolvedValue(syncInfo({ latestHorn: 1 }));
    await pass(syncConfig.pollVisibleMs);
    expect(h.notices).toHaveLength(1);

    // 重新打开：存档和同步状态都从存储里来，云端的版本和本机记的一致
    const reloaded = setup(h.storage);
    const rev = readSyncMeta(h.storage).rev;
    reloaded.api.getSave.mockResolvedValue({ rev, save: asCloud(reloaded.game.getState().save) });
    serveHorns(reloaded, list);
    reloaded.api.sync.mockResolvedValue(syncInfo({ latestHorn: 1 }));
    await reloaded.engine.start(USER);
    await pass(syncConfig.pollVisibleMs + 1);
    expect(reloaded.api.horns).not.toHaveBeenCalled();
    expect(reloaded.notices).toEqual([]);
  });
});
