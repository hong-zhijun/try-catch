import type { StoreApi } from 'zustand/vanilla';
import type { Clock } from '../core/clock';
import { isRecord } from '../core/world';
import type { Delivery, DeliveryOutcome } from '../core/delivery';
import { migrate, newSave, SAVE_VERSION, type SaveV10 } from '../core/save';
import type { Rng } from '../core/rng';
import { coopConfig } from '../data/coop-config';
import { syncConfig } from '../data/sync-config';
import {
  CLIENT_VERSION,
  isLocationId,
  type BroadcastItem,
  type CoopListResponse,
  type FirstCatchEntry,
  type HornItem,
  type SaveGetResponse,
  type SyncResponse,
  type UserInfo,
} from '../shared/api';
import type { GameState } from '../state/game-store';
import type { ConflictPrompt, SessionState, SyncStatus } from '../state/session-store';
import type { KeyValueStorage } from '../state/storage';
import { ApiError, asConflictBody, isUnreachable, type ApiClient } from './api';
import { clearAuth } from './auth-storage';
import { broadcastNoticeOf, firstCatchRecord, mergeBroadcasts } from './broadcast-notice';
import { coopCallNoticeOf } from './coop-notice';
import { hornNoticeOf, newHornsOf, readHornWatermark, writeHornWatermark } from './horn-notice';
import {
  incidentStartNoticeOf,
  readIncidentWatermark,
  writeIncidentWatermark,
} from './incident-notice';
import {
  isSignificantChange,
  NO_SYNC_META,
  planInitial,
  planPoll,
  summarize,
  type SyncMeta,
} from './sync-logic';

/** 本机同步状态的存储键（C2 3.3）。 */
export const SYNC_KEY = 'tc.sync';

/** 需要提醒玩家的事：登录失效、版本过旧、存档没传上去。界面用 Toast 显示。 */
export interface SyncNotice {
  type: 'info' | 'success' | 'warn' | 'error';
  title: string;
  text?: string;
}

export interface SyncEngine {
  /** 登录成功后调用：拉云端存档，按 planInitial 处理，然后开始监听存档变化和轮询。重复调用先停掉上一轮。 */
  start(user: UserInfo): Promise<void>;
  /** 退出登录或界面卸载时调用：停掉定时器和监听（不清本地存档和 tc.sync）。 */
  stop(): void;
  /** 立刻上传（有没传的改动时）。页面切到后台时调用。 */
  flush(): Promise<void>;
  /**
   * 照单应用交付单（C4，S16、S24；C6，S34）：应用 → 提示 → 立刻上传 → 上传成功后确认。
   * 交换同意、协作帮忙成功时用（拿到的那张单）；轮询发现收件箱有单时也走同一条路。
   */
  applyDeliveries(list: Delivery[]): Promise<void>;
}

/** 定时器：界面里是全局的 setTimeout / clearTimeout，测试里是包了一层的假定时器。 */
export interface SyncTimers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface SyncEngineDeps {
  api: ApiClient;
  game: StoreApi<GameState>;
  session: StoreApi<SessionState>;
  storage: KeyValueStorage;
  /** 游戏时钟，只用来给存档打时间。定时器用下面的 timers。 */
  clock: Clock;
  rng: Rng;
  timers: SyncTimers;
  isHidden(): boolean;
  /** 提醒玩家的事（可选）。 */
  notify?(notice: SyncNotice): void;
  /** 每次轮询拿到服务器的回复后调用（可选）：C3 用它提示新的战报。 */
  onSynced?(info: SyncResponse): void;
  /** 交付单应用之后调用（可选）：C4 用它弹「交换完成」的提示和进化演出。 */
  onDelivered?(outcomes: readonly DeliveryOutcome[]): void;
  /** 老板键模式（可选）：为 true 时不弹广播的 Toast（C5，S30）。 */
  isQuiet?(): boolean;
}

/** 读本机同步状态；没有或损坏时当作无主存档。 */
export function readSyncMeta(storage: KeyValueStorage): SyncMeta {
  const raw = storage.get(SYNC_KEY);
  if (raw === null) {
    return NO_SYNC_META;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return parseSyncMeta(value) ?? NO_SYNC_META;
  } catch {
    return NO_SYNC_META;
  }
}

function parseSyncMeta(value: unknown): SyncMeta | null {
  if (!isRecord(value) || typeof value.rev !== 'number' || typeof value.dirty !== 'boolean') {
    return null;
  }
  if (value.ownerId === null) {
    return { ownerId: null, rev: value.rev, dirty: value.dirty };
  }
  if (typeof value.ownerId === 'number') {
    return { ownerId: value.ownerId, rev: value.rev, dirty: value.dirty };
  }
  return null;
}

type TimerName = 'debounce' | 'max' | 'world' | 'retry' | 'poll';

/**
 * 云存档同步引擎（C2 3.3，规则见 S12–S15）。
 *
 * 网络上的存档操作（上传、拉取、轮询）排成一条队列，同一时间只有一个在进行。
 * 每次 start、stop 把 run 加一，异步操作回来时编号对不上，说明已经换了一轮，结果丢弃。
 */
export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const {
    api,
    game,
    session,
    storage,
    clock,
    rng,
    isHidden,
    notify,
    onSynced,
    onDelivered,
    isQuiet,
  } = deps;
  // 定时器函数单独取出来调用，不写成 timers.setTimeout(...)：那样 this 是 timers 对象，
  // 浏览器里的 setTimeout 会报 Illegal invocation（单元测试里的假定时器不挑 this，所以测不出来）。
  const startTimer = deps.timers.setTimeout;
  const stopTimer = deps.timers.clearTimeout;

  let run = 0;
  let active = false;
  let user: UserInfo | null = null;
  let meta: SyncMeta = NO_SYNC_META;
  /** 已经按 planInitial 处理过，之后才允许上传。 */
  let initialized = false;
  /** 版本过旧或登录失效：不再上传、不再轮询。 */
  let halted = false;
  /** 有没上传的改动（包括世界和日志）。 */
  let pending = false;
  /** 存档变化的计数（不含引擎自己换进去的）。上传时对比，看上传期间有没有新改动。 */
  let anyChanges = 0;
  let significantChanges = 0;
  /** 引擎正在换存档，这期间 store 的变化不算玩家的改动。 */
  let applying = false;
  /** 战斗中拉到的云端存档，等战斗结束再换（C2 3.3）。 */
  let deferred: { rev: number; save: unknown } | null = null;
  let queue: Promise<void> = Promise.resolve();
  let uploadQueued = false;
  let unsubscribe: (() => void) | null = null;
  /**
   * 登录后第一次轮询时服务器最新的广播编号（C5，S30）：不超过它的广播是登录前就有的，不弹。
   * null 表示这一轮还没轮询过。
   */
  let broadcastBaseline: number | null = null;
  /** 上次拉首抓表时的标记（最新广播编号 / 本地抓到的种数，C5，S31）；null 表示这一轮还没拉过。 */
  let firstCatchMarker: string | null = null;
  /** 协作求助（C6）：这一轮是否已经取过一次求助列表（没取过时每次轮询都取，拿到自己挂着的那条）。 */
  let coopChecked = false;
  /** 协作求助（C6）：这一轮是否已经取过第一次列表。第一次拿到的别人的求助只进横条，不弹提示（和广播一样）。 */
  let coopPrimed = false;
  /** 协作求助（C6）：已经见过的求助编号，新出现的才弹提示。 */
  const coopSeen = new Set<number>();
  /** 订阅「自己的协作求助」的变化：挂上或撤下时马上换轮询间隔（C6，4.1）。 */
  let unsubscribeCoop: (() => void) | null = null;
  const timerMap = new Map<TimerName, unknown>();

  const setTimer = (name: TimerName, ms: number, fn: () => void): void => {
    clearTimer(name);
    const id = startTimer(() => {
      timerMap.delete(name);
      fn();
    }, ms);
    timerMap.set(name, id);
  };

  const clearTimer = (name: TimerName): void => {
    const id = timerMap.get(name);
    if (id !== undefined) {
      stopTimer(id);
      timerMap.delete(name);
    }
  };

  const clearAllTimers = (): void => {
    for (const name of [...timerMap.keys()]) {
      clearTimer(name);
    }
  };

  const setStatus = (status: SyncStatus): void => {
    // 版本过旧以后只显示「有新版本」，别的状态不再覆盖它
    if (halted && status !== 'outdated') return;
    if (session.getState().status !== status) {
      session.setState({ status });
    }
  };

  const setMeta = (next: SyncMeta): void => {
    meta = next;
    try {
      storage.set(SYNC_KEY, JSON.stringify(next));
    } catch (error) {
      console.warn('同步状态写入失败', error);
    }
  };

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = queue.then(task);
    queue = next.catch(() => undefined);
    return next;
  };

  const logError = (error: unknown): void => {
    console.warn('同步出错', error);
  };

  /** 停掉这一轮：定时器、监听、等待中的战斗存档都清掉。 */
  const stopRun = (): void => {
    run += 1;
    active = false;
    initialized = false;
    deferred = null;
    uploadQueued = false;
    broadcastBaseline = null;
    firstCatchMarker = null;
    coopChecked = false;
    coopPrimed = false;
    coopSeen.clear();
    clearAllTimers();
    unsubscribe?.();
    unsubscribe = null;
    unsubscribeCoop?.();
    unsubscribeCoop = null;
  };

  const requestUpload = (): void => {
    if (!active || uploadQueued) return;
    uploadQueued = true;
    const my = run;
    enqueue(async () => {
      uploadQueued = false;
      await uploadNow(my);
    }).catch(logError);
  };

  const scheduleSignificantUpload = (): void => {
    // S14：变化后 2 秒上传，从第一次变化起最多等 10 秒
    setTimer('debounce', syncConfig.debounceMs, requestUpload);
    if (!timerMap.has('max')) {
      setTimer('max', syncConfig.maxWaitMs, requestUpload);
    }
  };

  const scheduleWorldUpload = (): void => {
    // S14：只有世界、日志变化时最多 5 分钟传一次。已经有要传的（收藏类变化的计时）就不另排。
    if (!timerMap.has('world') && !timerMap.has('debounce') && !timerMap.has('max')) {
      setTimer('world', syncConfig.worldIntervalMs, requestUpload);
    }
  };

  const markReady = (): void => {
    if (!session.getState().ready) {
      session.setState({ ready: true });
    }
  };

  /** 把云端存档换进来（S14）。正在战斗时先记下，等战斗结束再换。 */
  const adoptCloud = (rev: number, save: unknown): void => {
    if (game.getState().battling !== null) {
      deferred = { rev, save };
      return;
    }
    applyCloud(rev, save);
  };

  const applyCloud = (rev: number, save: unknown): void => {
    const owner = user;
    if (owner === null) return;
    applying = true;
    try {
      game.getState().loadSave(save);
    } finally {
      applying = false;
    }
    pending = false;
    clearTimer('debounce');
    clearTimer('max');
    clearTimer('world');
    clearTimer('retry');
    setMeta({ ownerId: owner.id, rev, dirty: false });
    setStatus('synced');
  };

  /** 弹出冲突弹窗，等玩家选（S14）。已经在问时不重复弹。 */
  const askConflict = (rev: number, save: unknown): void => {
    if (session.getState().conflict !== null) return;
    const cloudSave: SaveV10 = migrate(save, clock.now(), rng);
    const prompt: ConflictPrompt = {
      cloud: summarize(cloudSave),
      local: summarize(game.getState().save),
      resolve: (choice) => {
        // 只认当前这一个弹窗；重复点击或已经处理过的不再理会
        if (session.getState().conflict !== prompt) return;
        session.setState({ conflict: null });
        if (choice === 'cloud') {
          adoptCloud(rev, save);
        } else {
          chooseLocal(rev);
        }
      },
    };
    session.setState({ conflict: prompt });
    // 等玩家选的时候同步停在这里：不显示「同步中」，状态按出错提示（选了以后会改成已同步）
    // TODO(规则待定): 文档没有「等玩家选」这个状态，暂时用「同步出错」表示。
    setStatus('error');
  };

  /** 玩家选「用这台的」：以云端的 rev 为基础把本地存档传上去（覆盖云端）。 */
  const chooseLocal = (cloudRev: number): void => {
    const owner = user;
    if (owner === null) return;
    setMeta({ ownerId: owner.id, rev: cloudRev, dirty: true });
    pending = true;
    requestUpload();
  };

  /** 战斗结束：如果有等着换的云端存档，重新判断一次再换或问。 */
  const applyDeferred = (): void => {
    const next = deferred;
    deferred = null;
    if (next === null || next.rev <= meta.rev) return;
    if (meta.dirty) {
      askConflict(next.rev, next.save);
      return;
    }
    applyCloud(next.rev, next.save);
  };

  /** 登录失效（令牌无效或已退出）：停掉，清登录状态，界面回到登录页。 */
  const loseLogin = (): void => {
    stopRun();
    clearAuth(storage);
    session.setState({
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
    });
    notify?.({ type: 'warn', title: '登录已失效', text: '请重新登录。' });
  };

  /** 前端版本和服务器对不上：不再上传、不再轮询，提示刷新页面。 */
  const haltOutdated = (): void => {
    halted = true;
    clearAllTimers();
    setStatus('outdated');
    notify?.({ type: 'warn', title: '游戏有新版本', text: '请刷新页面。' });
  };

  /** 网络请求失败的统一处理。 */
  const handleFailure = (error: unknown): void => {
    if (isUnreachable(error)) {
      setStatus('offline');
      if (initialized && (pending || meta.dirty)) {
        setTimer('retry', syncConfig.retryMs, requestUpload);
      }
      return;
    }
    if (error instanceof ApiError) {
      if (error.code === 'unauthorized') {
        loseLogin();
        return;
      }
      if (error.code === 'outdated') {
        haltOutdated();
        return;
      }
      if (
        error.code === 'bad_save' ||
        error.code === 'too_large' ||
        error.code === 'server_outdated'
      ) {
        setStatus('error');
        notify?.({ type: 'error', title: '存档没传上去', text: error.message });
        return;
      }
    }
    logError(error);
    setStatus('error');
  };

  /**
   * 上传当前存档。返回是否「已经和云端一致」：没有要传的也算一致（true）；传上去了 true；
   * 冲突、网络不通、别的错误都是 false（交付单据此决定要不要确认）。
   */
  const uploadNow = async (my: number): Promise<boolean> => {
    const owner = user;
    if (my !== run || !active || owner === null || !initialized || halted) return false;
    if (session.getState().conflict !== null || deferred !== null) return false;
    if (!pending && !meta.dirty) return true;

    clearTimer('debounce');
    clearTimer('max');
    clearTimer('world');
    const save = game.getState().save;
    const sentAny = anyChanges;
    const sentSignificant = significantChanges;
    const baseRev = meta.rev;
    setStatus('syncing');
    try {
      const res = await api.putSave({ baseRev, save });
      if (my !== run) return false;
      setMeta({ ownerId: owner.id, rev: res.rev, dirty: significantChanges !== sentSignificant });
      pending = anyChanges !== sentAny;
      clearTimer('retry');
      setStatus('synced');
      if (pending) {
        if (meta.dirty) {
          scheduleSignificantUpload();
        } else {
          scheduleWorldUpload();
        }
      }
      return true;
    } catch (error) {
      if (my !== run) return false;
      if (error instanceof ApiError && error.code === 'conflict') {
        handleConflict(error.body);
        return false;
      }
      handleFailure(error);
      return false;
    }
  };

  /**
   * 照单应用交付单（C4，S16）：应用（game store 一次写入）→ 通知 → 上传 → 上传成功才确认。
   * 没上传成功就不确认，下次轮询还会拿到；appliedDeliveries 保证同一张单不会应用两次。
   * 调用方已经在队列里（轮询的任务里，或 applyDeliveries 包了一层），这里不再排队。
   */
  const applyNow = async (my: number, list: Delivery[]): Promise<void> => {
    const owner = user;
    if (my !== run || !active || owner === null || !initialized || halted) return;
    if (session.getState().conflict !== null || deferred !== null) return;
    if (list.length === 0) return;

    const outcomes = game.getState().applyDeliveries(list);
    onDelivered?.(outcomes);
    const uploaded = await uploadNow(my);
    if (!uploaded || my !== run) return;
    try {
      await api.ackDeliveries(list.map((delivery) => delivery.id));
    } catch (error) {
      // 没确认成功不要紧：下次轮询会再取到，已经应用过的不会再应用
      logError(error);
    }
  };

  /** 轮询发现收件箱有单：去取来，照单应用。取不到按网络失败处理。 */
  const applyFromInbox = async (my: number): Promise<void> => {
    let list: Delivery[];
    try {
      list = await api.inbox();
    } catch (error) {
      if (my === run) handleFailure(error);
      return;
    }
    if (my !== run) return;
    await applyNow(my, list);
  };

  /** 上传时发现云端更新过：没有没传的重要改动就静默换成云端的（S14），有就问。 */
  const handleConflict = (body: unknown): void => {
    const conflict = asConflictBody(body);
    if (conflict === null) {
      setStatus('error');
      return;
    }
    if (!meta.dirty) {
      adoptCloud(conflict.rev, conflict.save);
      return;
    }
    askConflict(conflict.rev, conflict.save);
  };

  /** 登录后第一次：拉云端存档，按 planInitial 处理。失败（离线）时先用本地的，之后轮询时再试。 */
  const initialize = async (my: number): Promise<void> => {
    const owner = user;
    if (owner === null) return;
    let cloud: SaveGetResponse;
    try {
      cloud = await api.getSave();
    } catch (error) {
      if (my !== run) return;
      // TODO(规则待定): 登录后第一次拉云端就连不上时，先用本地存档进游戏、暂不上传，之后轮询时再做 planInitial。
      // 文档没写这种情况。若本地存档属于别的账号，离线期间玩的内容，等之后替换成云端或新存档时会被覆盖。
      handleFailure(error);
      if (my === run) markReady();
      return;
    }
    if (my !== run) return;

    const plan = planInitial(meta, owner.id, game.getState().save, cloud);
    switch (plan) {
      case 'none':
        setMeta({ ...meta, ownerId: owner.id });
        break;
      case 'use-cloud':
        adoptCloud(cloud.rev, cloud.save);
        break;
      case 'upload-local':
        setMeta({ ownerId: owner.id, rev: cloud.rev, dirty: true });
        pending = true;
        break;
      case 'ask':
        askConflict(cloud.rev, cloud.save);
        break;
      case 'new-then-upload': {
        applying = true;
        try {
          game.getState().loadSave(newSave(clock.now(), rng));
        } finally {
          applying = false;
        }
        setMeta({ ownerId: owner.id, rev: cloud.rev, dirty: true });
        pending = true;
        break;
      }
    }
    initialized = true;
    markReady();
    if (plan !== 'ask') {
      setStatus('synced');
    }
    if (meta.dirty) {
      requestUpload();
    } else if (pending) {
      scheduleWorldUpload();
    }
  };

  /**
   * 稀有广播（C5，S30）：服务器的最新广播编号比手里的新，就取新的（after 为手里最新的编号；手里没有就取最近的几条），
   * 合并进 session。Toast 只弹登录后新来的、不是自己的；页面在后台或老板键模式时不弹（新的照样进列表）。
   */
  const fetchBroadcasts = async (my: number, latest: number, me: UserInfo): Promise<void> => {
    const held = session.getState().broadcasts;
    const newest = held.reduce((max, item) => Math.max(max, item.id), 0);
    if (latest <= newest) return;

    let fetched: BroadcastItem[];
    try {
      fetched = await api.broadcasts(newest > 0 ? newest : undefined);
    } catch (error) {
      if (my === run) logError(error);
      return;
    }
    if (my !== run) return;

    const fresh = fetched.filter((item) => item.id > newest);
    session.setState({ broadcasts: mergeBroadcasts(held, fresh) });

    const baseline = broadcastBaseline ?? 0;
    const news = fresh
      .filter((item) => item.id > baseline && item.userId !== me.id)
      .sort((a, b) => a.id - b.id);
    if (news.length === 0 || isHidden() || isQuiet?.() === true) return;
    const caughtIds = game.getState().save.dex.caught;
    for (const item of news) {
      notify?.(broadcastNoticeOf(item, caughtIds));
    }
  };

  /**
   * 首抓（C5，S31）：登录后拉一次；之后每次轮询发现最新广播编号变了、或者本地抓到的种数变了，就重拉。
   * 收藏、图鉴这类重要改动还没传上去时先不拉（拉到的会是旧的），等下一次轮询再拉。
   * 只看 meta.dirty，不看 pending：世界每秒都在走，pending 几乎一直为真。
   */
  const fetchFirstCatches = async (my: number, latest: number): Promise<void> => {
    const marker = `${latest}/${game.getState().save.dex.caught.length}`;
    if (marker === firstCatchMarker || meta.dirty) return;

    let entries: FirstCatchEntry[];
    try {
      entries = await api.firstCatches();
    } catch (error) {
      if (my === run) logError(error);
      return;
    }
    if (my !== run) return;
    firstCatchMarker = marker;
    session.setState({ firstCatches: firstCatchRecord(entries) });
  };

  /** 轮询拿到服务器的回复后：广播和首抓（C5）。取不到只记日志，不影响别的同步。 */
  const syncSocial = async (my: number, info: SyncResponse, me: UserInfo): Promise<void> => {
    const latest = info.latestBroadcast ?? 0;
    if (broadcastBaseline === null) {
      broadcastBaseline = latest;
    }
    await fetchBroadcasts(my, latest, me);
    if (my !== run) return;
    await fetchFirstCatches(my, latest);
  };

  /**
   * 广播喇叭花（J3，12 文档 2.3）：轮询发现别人发的最新喇叭花编号比水位大，就取编号比水位大的（服务器只给别人的、有效期内的），
   * 按编号从小到大逐条：弹 Toast（老板键模式下不弹），再在自己的消息队列里引来一只（store 的 receiveHorn 决定能不能生成）。
   * 水位记在本机（tc.horn，按账号），处理过的不再处理，刷新页面也一样。这个账号在这台设备上第一次轮询时，
   * 水位直接设成当前最新，不补历史。
   */
  const syncHorns = async (my: number, info: SyncResponse, me: UserInfo): Promise<void> => {
    const latest = info.latestHorn ?? 0;
    const seen = readHornWatermark(storage, me.id);
    if (seen === null) {
      writeHornWatermark(storage, me.id, latest);
      return;
    }
    if (latest <= seen) return;

    let fetched: HornItem[];
    try {
      fetched = await api.horns(seen);
    } catch (error) {
      if (my === run) logError(error);
      return;
    }
    if (my !== run) return;

    // 水位推到这次看到的最大编号：编号在 (seen, latest] 之间、没给出来的是自己的或者已经过期了，都不用再处理
    writeHornWatermark(storage, me.id, Math.max(latest, ...fetched.map((item) => item.id)));
    for (const item of newHornsOf(fetched, seen, me.id)) {
      if (isQuiet?.() !== true) notify?.(hornNoticeOf(item));
      if (isLocationId(item.location)) {
        game.getState().receiveHorn(item.location, item.at, item.userName);
      }
    }
  };

  /**
   * 线上事故：进行中的事故编号比这台设备上这个账号提示过的大，就提示一次（老板键模式下不弹，但照样记下，不补弹）。
   */
  const announceIncident = (info: SyncResponse, me: UserInfo): void => {
    const current = info.incident;
    if (current === undefined) return;
    if (current.id <= readIncidentWatermark(storage, me.id)) return;
    writeIncidentWatermark(storage, me.id, current.id);
    if (isQuiet?.() !== true) notify?.(incidentStartNoticeOf(current));
  };

  /**
   * 协作求助（C6，S33–S35）：别人挂着的求助进 session.coopOpen（楼层页横条用），自己最近的一条进 session.coopMine（遭遇页用）。
   * 要去取的情况：登录后第一次、服务器说有别人挂着的、或者自己这边还挂着一条（要看它有没有被帮、有没有过期）。
   * 都没有时只把横条清空，不发请求。
   * 返回这一次是不是把自己挂着的那条从 open 变成了 done：这时交付单一定已经在收件箱里，调用方要马上去取。
   */
  const syncCoop = async (my: number, info: SyncResponse): Promise<boolean> => {
    const before = session.getState().coopMine;
    const others = info.coopOpen ?? 0;
    if (coopChecked && others === 0 && before?.status !== 'open') {
      if (session.getState().coopOpen.length > 0) {
        session.setState({ coopOpen: [] });
      }
      return false;
    }
    let listed: CoopListResponse;
    try {
      listed = await api.coop();
    } catch (error) {
      if (my === run) logError(error);
      return false;
    }
    if (my !== run) return false;
    coopChecked = true;
    // 第一次取到的别人的求助只进横条（和广播一样，刷新页面不弹旧的）；之后没见过的编号页面可见时弹一次（老板键模式下不弹）
    // TODO(规则待定): 文档只写了「新出现的」弹，没写刷新页面后第一次拉到的挂着的求助要不要弹；这里按广播的办法不弹。
    const primed = coopPrimed;
    coopPrimed = true;
    for (const view of listed.open) {
      if (coopSeen.has(view.id)) continue;
      coopSeen.add(view.id);
      if (primed && !isHidden() && isQuiet?.() !== true) {
        notify?.(coopCallNoticeOf(view));
      }
    }
    session.setState({ coopOpen: listed.open, coopMine: listed.mine });
    return (
      before?.status === 'open' &&
      listed.mine?.id === before.id &&
      listed.mine.status === 'done'
    );
  };

  const pollOnce = async (my: number): Promise<void> => {
    if (my !== run || !active || halted || user === null) return;
    if (!initialized) {
      await initialize(my);
      return;
    }
    if (deferred !== null || session.getState().conflict !== null) return;

    let info: SyncResponse;
    try {
      info = await api.sync();
    } catch (error) {
      if (my === run) handleFailure(error);
      return;
    }
    if (my !== run) return;
    if (info.appVersion !== CLIENT_VERSION || info.saveVersion !== SAVE_VERSION) {
      haltOutdated();
      return;
    }
    // 未读战报数（C3，S21）、交换请求数和锁定（C4，S4、S23）：界面的红点、标签页标题、履历表用它
    session.setState({
      unreadBattles: info.unreadBattles ?? 0,
      pendingTrades: info.pendingTrades ?? 0,
      locked: info.locked ?? [],
      incident: info.incident ?? null,
      iteration: info.iteration ?? null,
      duty: info.duty ?? null,
      review: info.review ?? null,
      stress: info.stress ?? null,
    });
    announceIncident(info, user);
    onSynced?.(info);
    if (session.getState().status === 'offline') {
      setStatus('synced');
    }

    await syncSocial(my, info, user);
    if (my !== run) return;

    // 广播喇叭花（J3）：别人发的，在自己的消息队列里引来一只
    await syncHorns(my, info, user);
    if (my !== run) return;

    // 协作求助（C6）：横条和自己挂着的那条
    const finished = await syncCoop(my, info);
    if (my !== run) return;

    const plan = planPoll(meta, info.rev);
    if (plan === 'none') {
      if (meta.dirty) requestUpload();
    } else {
      let cloud: SaveGetResponse;
      try {
        cloud = await api.getSave();
      } catch (error) {
        if (my === run) handleFailure(error);
        return;
      }
      if (my !== run) return;
      const again = planPoll(meta, cloud.rev);
      if (again === 'ask') {
        askConflict(cloud.rev, cloud.save);
      } else if (again === 'pull') {
        adoptCloud(cloud.rev, cloud.save);
      }
    }

    // 收件箱有没确认的交付单（C4，S16）：去取来照单应用；正在问冲突或在战斗中时等下一次。
    // 自己的协作求助刚被帮（done）时交付单和状态是同一个事务写的，这里不用等下一次轮询（C6）。
    if (
      ((info.deliveries ?? 0) > 0 || finished) &&
      deferred === null &&
      session.getState().conflict === null
    ) {
      await applyFromInbox(my);
    }
  };

  /** 下一次轮询隔多久：自己挂着协作求助时每 3 秒（C6，4.1）；否则页面可见 15 秒、后台 60 秒（S6）。 */
  const pollDelay = (): number => {
    if (session.getState().coopMine?.status === 'open') {
      return coopConfig.pollMs;
    }
    return isHidden() ? syncConfig.pollHiddenMs : syncConfig.pollVisibleMs;
  };

  const schedulePoll = (my: number): void => {
    const ms = pollDelay();
    setTimer('poll', ms, () => {
      enqueue(() => pollOnce(my))
        .catch(logError)
        .then(() => {
          if (my === run && active && !halted) {
            schedulePoll(my);
          }
        })
        .catch(logError);
    });
  };

  const onGameChange = (state: GameState, prev: GameState): void => {
    if (!active || applying) return;
    // 战斗结束，等着换的云端存档在这里换（换的本身不算玩家的改动，下一次变化再处理）
    if (prev.battling !== null && state.battling === null && deferred !== null) {
      applyDeferred();
      return;
    }
    if (state.save === prev.save) return;

    anyChanges += 1;
    pending = true;
    // TODO(规则待定): S14 字面上「存档变化就置 dirty」，但游戏每秒 tick 都会改世界，dirty 会一直为真，
    // 「另一台设备传过新的」几乎每次都会弹窗。这里只把收藏、图鉴、队伍、事件的变化记成 dirty（世界、日志只 5 分钟传一次）。
    if (isSignificantChange(prev.save, state.save)) {
      significantChanges += 1;
      if (!meta.dirty) {
        setMeta({ ...meta, dirty: true });
      }
      scheduleSignificantUpload();
    } else {
      scheduleWorldUpload();
    }
  };

  const start = async (next: UserInfo): Promise<void> => {
    stopRun();
    const my = run;
    active = true;
    halted = false;
    user = next;
    meta = readSyncMeta(storage);
    pending = meta.dirty;
    anyChanges = 0;
    significantChanges = 0;
    unsubscribe = game.subscribe((state, prev) => onGameChange(state, prev));
    session.setState({
      user: next,
      status: 'syncing',
      conflict: null,
      ready: false,
      coopOpen: [],
      coopMine: null,
      incident: null,
      iteration: null,
      duty: null,
      review: null,
      stress: null,
    });
    // 自己的协作求助挂上或撤下（遭遇页改了 coopMine）：马上按新的间隔排下一次轮询（C6，4.1）。
    // 登录后第一次轮询之前不管，那时还是 initialize 在跑。
    unsubscribeCoop = session.subscribe((state, prev) => {
      if (!active || !initialized || state.coopMine === prev.coopMine) return;
      schedulePoll(my);
    });

    await initialize(my);
    if (my === run && active && !halted) {
      schedulePoll(my);
    }
  };

  const stop = (): void => {
    stopRun();
    session.setState({
      status: 'idle',
      conflict: null,
      ready: false,
      coopOpen: [],
      coopMine: null,
      incident: null,
      iteration: null,
      duty: null,
      review: null,
      stress: null,
    });
  };

  const flush = async (): Promise<void> => {
    if (!active || !initialized || !(pending || meta.dirty)) return;
    const my = run;
    clearTimer('debounce');
    clearTimer('max');
    clearTimer('world');
    await enqueue(async () => {
      await uploadNow(my);
    }).catch(logError);
  };

  const applyDeliveries = async (list: Delivery[]): Promise<void> => {
    const my = run;
    await enqueue(() => applyNow(my, list)).catch(logError);
  };

  return { start, stop, flush, applyDeliveries };
}
