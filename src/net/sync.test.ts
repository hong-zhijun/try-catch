import type { StoreApi } from 'zustand/vanilla';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameClock, createManualClock, type ManualClock } from '../core/clock';
import type { TradeDelivery } from '../core/delivery';
import { createRng } from '../core/rng';
import { newSave, SAVE_VERSION, type Individual, type SaveV6 } from '../core/save';
import { defaultLoadout, skillsKnownAt } from '../core/stats';
import { creatures } from '../data/creatures';
import { syncConfig } from '../data/sync-config';
import {
  CLIENT_VERSION,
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
function asCloud(save: SaveV6): unknown {
  const value: unknown = JSON.parse(JSON.stringify(save));
  return value;
}

function fakeApi() {
  const inbox = vi.fn<ApiClient['inbox']>(async () => []);
  const ackDeliveries = vi.fn<ApiClient['ackDeliveries']>(async () => undefined);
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
  };
  return { api, sync, getSave, putSave, inbox, ackDeliveries };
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
  const engine = createSyncEngine({
    api: api.api,
    game,
    session,
    storage,
    clock: gameClock,
    rng: createRng(4),
    timers,
    isHidden: () => hidden.value,
    notify: (notice) => {
      notices.push(notice);
    },
  });
  return { engine, game, session, storage, clock, api, timers, notices, hidden };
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
