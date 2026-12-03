import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { activeLocations, newlyUnlocked } from '../core/areas';
import { battleRewards, type BattleResult, type BattleState, type WildSpec } from '../core/battle';
import { applyAttempt, type AttemptOutcome } from '../core/capture';
import { createGameClock, createSystemClock, type GameClock } from '../core/clock';
import { makeId, rollTraits } from '../core/individual';
import { createRng, type Rng } from '../core/rng';
import { rollSecondTwin } from '../core/twins';
import {
  addCaught,
  addToCollection,
  appendEvent,
  LOG_LIMIT,
  markCaught,
  markSeen as markSeenInSave,
  migrate,
  newSave,
  type LogEntry,
  type NewIndividual,
  type SaveEvent,
  type SaveV10,
} from '../core/save';
import {
  afterMiss,
  displayInfo,
  isCommented,
  isDisguised,
  isPopupPending,
  missCost,
  onPageHidden,
  onPageVisible,
  withoutDisguise,
  type MissCost,
} from '../core/specials';
import { applyBattleGrowth, learnForLevels, type GrowthReport } from '../core/growth';
import { applyDelivery, type Delivery, type DeliveryOutcome } from '../core/delivery';
import { receiveGifts as receiveGiftsInSave } from '../core/gift';
import {
  applyMergePlan,
  mergeBranch as mergeBranchInSave,
  type MergePlan,
} from '../core/stage';
import {
  archive as archiveInSave,
  claimSupplies as claimInSave,
  exchange as exchangeInSave,
  gameDay,
  spendBlock,
  type ClaimReport,
} from '../core/supply';
import {
  dispatchBlockedReason,
  ensureBoard,
  recallJob,
  rollBoard,
  settleJob,
  startDispatch as startDispatchInSave,
  type SettleReport,
} from '../core/dispatch';
import { findCreature, findCreatureBySpecial } from '../core/spawn';
import { withDefense, withLoadout, withTeam } from '../core/team';
import {
  canChallenge,
  challengeLogText,
  gymOpponents,
  resultLogText,
  settleGym,
  startGymChallenge,
  type GymReport,
} from '../core/gym';
import {
  LOCATION_IDS,
  endEncounter as endInWorld,
  forceSpawn as spawnInWorld,
  hornArrival,
  lostSheepTarget,
  moveEncounter,
  nextLitter,
  replaceEncounter,
  tick as tickWorld,
  type Encounter,
  type EndReason,
  type WorldEvent,
} from '../core/world';
import { isHornFresh } from '../core/horn';
import type { AreaId } from '../data/areas';
import type { GiftDef } from '../data/gift-config';
import { catchBlocks, type CatchBlockId } from '../data/catch-blocks';
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import type { GymId, GymTier } from '../data/gyms';
import { locations } from '../data/locations';
import { spawnConfig } from '../data/spawn-config';
import type { LocationId } from '../data/types';
import { loadSave, writeSave } from './save-storage';
import { notifyHornSpawn } from './horn-spawn';
import { notifySaveError } from './save-error';
import { localStorageAdapter, type KeyValueStorage } from './storage';
import { encounterIds } from './unseen';

/** 同一条存档错误在这个间隔内只提示一次。 */
const SAVE_ERROR_THROTTLE_MS = 10_000;
/** 调试面板「复制第一只队员」：复制出来的个体等级、一次最多几只。 */
const CLONE_LEVEL = 5;
const CLONE_MAX = 10;

/**
 * 直接捕捉一次尝试的结果：AttemptOutcome 照旧；迷路羊（067）没打中、搬走了的返回 { moved }（搬到的地点），
 * 界面据此 Toast 后回楼层。
 */
export type AttemptResult = AttemptOutcome | { moved: LocationId };

/** 页面切回前台时现身的遭遇，界面用它弹 Toast。 */
export interface RevealInfo {
  location: LocationId;
  creatureId: string;
}

export interface GameState {
  /** 游戏时间，每次 tick 更新。 */
  now: number;
  /** 统一存档：世界、日志、收集、图鉴、事件流水、队伍都在这里。 */
  save: SaveV10;
  /** 调试用：下一次生成的遭遇为闪光，用掉后自动关闭。 */
  nextShiny: boolean;
  /** 调试用：按住判定必定成功（07 E23，只替换掷骰，方便验收别的功能）。只存在内存里，不写进存档。 */
  forceHold: boolean;
  /** 已经看过的遭遇编号。只存在内存里，不写进存档。 */
  viewedEncounterIds: string[];
  /** 正在战斗的地点。只存在内存里，不写进存档；tick 时把它交给世界，战斗中不判 60 分钟超时（D11）。 */
  battling: LocationId | null;
  /** 开始战斗：记下地点，之后这个地点的遭遇不判超时。 */
  beginBattle(location: LocationId): void;
  /**
   * 战斗结束：按结果结束遭遇（win 写 defeated 日志，lose / timeout 离开，fled 和放走一样，
   * caught / escaped 的遭遇早已由 attempt 结束，这里不改动），再把成长结算进存档（B4：经验、升级、
   * 学技能、进化；只有 win 和 caught 有经验，见 battleRewards），然后解除冻结。返回成长报告给界面。
   */
  finishBattle(location: LocationId, result: BattleResult, battle: BattleState): GrowthReport[];
  /** 离开战斗画面但没有分出结果（页面卸载）：只解除冻结，遭遇保留。 */
  cancelBattle(): void;
  /**
   * 开始道馆挑战（G2、G6、G12）：检查能不能挑战，扣一次次数，写「gym: 挑战」日志，用随机数源生成馆主的 3 只返回给界面开战。
   * 不能挑战时返回 { error }，存档不变。不设置 battling（道馆不影响楼层，G5）。
   */
  beginGym(gymId: GymId, tier: GymTier): { opponents: WildSpec[] } | { error: string };
  /**
   * 道馆战斗结束（G4、G12）：先结算道馆（赢了加复用点，第一次通过发首通奖励和徽章），再按打倒的馆主精灵给经验
   * （applyBattleGrowth，赢了算「赢一场」），最后写结果日志。返回结算报告和成长报告给界面。
   */
  finishGym(
    gymId: GymId,
    tier: GymTier,
    result: BattleResult,
    battle: BattleState,
  ): { report: GymReport; growth: GrowthReport[] };
  /** 用游戏时钟取当前时间，推进世界，写日志，存档。 */
  tick(): void;
  /** 页面前后台切换：让海森堡虫累计后台时长，返回本次现身的遭遇。 */
  pageVisibility(visible: boolean): RevealInfo[];
  endEncounter(location: LocationId, reason: EndReason): void;
  /**
   * 直接捕捉的一次尝试（不进战斗）：更新遭遇；抓到则加入存档。spent 是这次接住时用掉的捕获块（09 R3：
   * 只有接住才扣，没打中断点传 null）。竞态双子（B8）先抓到的那只时遭遇不结束，
   * 另一只留下（作息相反），捕捉机会重置。返回本次结果；'caught' 时遭遇可能还在，看 world 里还有没有。
   */
  attempt(location: LocationId, hit: boolean, spent?: CatchBlockId | null): AttemptResult;
  /**
   * 战斗中的一次捕捉（B8）：引擎已经结算成 next（resolveTurn 的返回值）。hit 时抓到的入库；
   * 战斗还没结束（竞态双子的替补接着上场）时遭遇换成替补、捕捉机会重置；战斗结束（抓到、逃跑）时遭遇结束。
   * 没中且没有逃跑：只更新剩余次数。spent 同 attempt（接住才扣）。
   */
  battleCapture(
    location: LocationId,
    hit: boolean,
    next: BattleState,
    spent?: CatchBlockId | null,
  ): void;
  /**
   * 注释幽灵（114）点了「取消注释」：遭遇记下 uncommented，之后正常捕捉和战斗。已经取消过、不是注释幽灵时什么也不做。
   */
  uncomment(location: LocationId): void;
  /**
   * 弹窗水母（060）的权限请求：记下已经回答过（之后不再弹）。allow 为 true（允许）时水母跑了，遭遇按 escaped 结束，
   * 写事件流水和日志（和机会用完逃跑一样）；false（拒绝，或关掉弹窗）时遭遇还在，照常捕捉。
   */
  answerPopup(location: LocationId, allow: boolean): void;
  /**
   * 脏读狐（084）揭晓：去掉遭遇上的伪装，之后名字、立绘、稀有度都按真身。开战时调用（战斗日志第一行写「原来是 …」）。
   * 没有伪装时什么也不做。
   */
  revealDisguise(location: LocationId): void;
  /**
   * 战斗中野生方换上替补（B8，竞态双子：在场的那只倒下）：遭遇换成替补的精灵，遭遇里只剩它一只。
   * 捕捉机会不动（只有抓到时才重置）。
   */
  battleWildSwitch(
    location: LocationId,
    wild: Pick<WildSpec, 'creatureId' | 'level' | 'traits'>,
  ): void;
  /**
   * 整份换掉存档（云端拉下来的，C2 3.4）：用 migrate 解析（旧版本会升级，坏的返回新存档），写本地，
   * 清空 viewedEncounterIds 和 nextShiny。不改其他动作的行为。
   */
  loadSave(raw: unknown): void;
  /** 放走这只精灵，结束遭遇。 */
  release(location: LocationId): void;
  /** 记录图鉴的「遇到」。已经记过时什么也不做。 */
  markSeen(creatureId: string): void;
  /** 整队替换（顺序即上场顺序）。不合法（超过 3 只、重复、不在收藏里）时忽略。 */
  setTeam(uids: string[]): void;
  /** 整份换掉防守队（C3，S17）：0 到 3 只、有顺序、不重复、都在收藏里；不合法时忽略。 */
  setDefense(uids: string[]): void;
  /**
   * 照单应用收件箱里的交付单（C4，S16；交换和协作捕捉 C6 都有）：依次应用，一次写入存档。已经应用过的单原样跳过（applied: false）。
   * 规则在 core/delivery.ts。返回每张单的结果，界面用它写 Toast 和进化演出。
   */
  applyDeliveries(list: Delivery[]): DeliveryOutcome[];
  /**
   * 别人的广播把一只广播喇叭花引到这里（J3，12 文档 2.3）：地点已开放、当前没有遭遇、at 在有效期内，就生成一只
   * （新个体，机会满，fromHorn，不会再往外广播）并写日志「horn: {fromName} 的广播把广播喇叭花引来了 @地点」；否则什么也不做。
   * 返回是否生成了。网络层（sync.ts）轮询时调用。
   */
  receiveHorn(location: LocationId, at: number, fromName: string): boolean;
  /** 换这只个体的出战技能。不合法（不在学会的技能里、数量不对）时忽略。 */
  setLoadout(uid: string, skills: string[]): void;
  /**
   * 合并分支（B5）：目标升一阶，materialUids 的个体从收藏里消失，不能撤销。
   * 规则和校验在 core/stage.ts；材料不合法时抛错，由界面提示。
   */
  mergeBranch(targetUid: string, materialUids: string[]): void;
  /** 一键合并（履历表）：按 core/stage.ts 的 autoMergePlan 算好的计划一步一步合并。不合法时抛错，存档不变。 */
  mergeByPlan(plan: MergePlan): void;
  /** 每日领用（09 R4、R5）：能领时领掉并返回报告，不能领返回 null。 */
  claimSupplies(): ClaimReport | null;
  /** 发还没收的礼包（src/data/gift-config.ts），返回这次发了哪些；都收过时返回空数组、存档不变。 */
  receiveGifts(): GiftDef[];
  /** 用复用点兑换捕获块（R14）。点数不够等不合法时抛错，由界面提示。 */
  exchangeBlocks(id: CatchBlockId, count: number): void;
  /**
   * 归档（R6、R7）：这些个体从收藏里消失，换成复用点，不能撤销。返回得到的复用点。
   * locked 是交换中的个体（S23）。不合法时抛错，由界面提示。
   */
  archive(uids: string[], locked: readonly string[]): number;
  /**
   * 派遣（11 文档 W1、W14）：今天的工单还没抽过、或者日期已经过了，就补抽（ensureBoard）。有变化才写存档，不写日志。
   */
  refreshDispatch(): void;
  /**
   * 派人去一张工单（W4、W12、W15、W34）：不能派时返回原因，存档不变。
   * locked 是交换中的个体（同 archive，界面从 useSession 传进来）。
   */
  startDispatch(ticketId: string, uids: string[], locked: readonly string[]): { error: string } | null;
  /** 叫回来（W17）：什么都不给、不算打工次数，这张工单作废。 */
  recallDispatch(ticketId: string): { error: string } | null;
  /**
   * 收工（W2、W16、W19）：到点才能收，否则返回 { error }、存档不变。干成与否和奖励见 core/dispatch.ts；
   * 经验走 applyBattleGrowth（不算赢一场），进化由界面照道馆的做法依次弹。
   */
  settleDispatch(
    ticketId: string,
  ): { report: SettleReport; growth: GrowthReport[] } | { error: string };
  /** 把当前所有遭遇记为已看（楼层页可见时调用），没有变化时不更新状态。 */
  markEncountersViewed(): void;
  /**
   * 新解锁、还没弹过提示的区域（07 E6）。只存在内存里，不写进存档。
   * 界面弹过 Toast 之后用 dismissUnlockNotice 去掉。
   */
  unlockedNotice: AreaId[];
  /** 把这几个区域从 unlockedNotice 里去掉（界面弹过提示之后调用）。 */
  dismissUnlockNotice(areaIds: AreaId[]): void;
  /**
   * 用纯函数更新存档：传入当前存档、游戏时间 now 与随机数源 rng，返回 { save, result }。
   * 当返回的 save 引用变化时自动走 replaceSave（触发新区域解锁检测、updatedAt、本地持久化与云同步）。
   */
  mutateSave<R>(fn: (save: SaveV10, now: number, rng: Rng) => { save: SaveV10; result: R }): R;
  debug: {
    setTime(ms: number): void;
    advance(ms: number): void;
    setSpeed(speed: number): void;
    resetClock(): void;
    forceSpawn(location: LocationId, creatureId: string): void;
    clearEncounters(): void;
    setNextShiny(on: boolean): void;
    /** 调试用：按住判定必定成功（只在内存里，刷新页面后回到关闭）。 */
    setForceHold(on: boolean): void;
    /** 把收藏里所有个体的等级设为 level（限制在 1 到 maxLevel 之间），经验清零，中间经过的等级学会的技能补上。 */
    setCollectionLevel(level: number): void;
    /** 队伍第一只加经验（不算战斗胜利，所以附加条件的进化不会触发），返回成长报告。 */
    giveExp(amount: number): GrowthReport[];
    /** 复制队伍第一只的同种个体 count 只（1–10）：Lv.5、alpha、随机个体差异，不进队伍，用来测合并（B5）。 */
    cloneTeamLeader(count: number): void;
    /** 图鉴全部记为已捕获（调试用，用来凑够区域的解锁门槛）。 */
    markAllCaught(): void;
    /** 调试用：每级有数量的捕获块各加 count 个、复用点加 points（09 文档）。 */
    addSupplies(count: number, points: number): void;
    /** 调试用：清掉「今天领过」，可以再领一次（上次领用记成前一天）。 */
    resetClaim(): void;
    /** 调试用：重置道馆次数（G8），只清今天和本周的计数，通过记录不动。 */
    resetGymUsage(): void;
    /** 调试用（11 文档 W39）：今天的工单重新抽一批，dayKey 记成今天。 */
    rerollDispatchBoard(): void;
    /** 调试用（11 文档 W39）：进行中的工单都改成现在到点，之后可以直接收工。 */
    finishDispatchJobs(): void;
    resetSave(): void;
  };
}

export interface GameStoreDeps {
  clock: GameClock;
  rng: Rng;
  storage: KeyValueStorage;
  /** 存档写入失败时的通知，界面用它弹 Toast。 */
  onSaveError?: () => void;
  /**
   * 一只广播喇叭花被刷出来了（自然刷出或调试强制刷出，别人的广播引来的不算），参数是刷出的游戏时间。
   * 存档写完以后调用；网络层据此告诉服务器（J3，12 文档 2.3）。
   */
  onHornSpawn?: (at: number) => void;
}

/** 这只遭遇要不要往外广播（J3）：是广播喇叭花，并且不是别人的广播引来的。 */
function isBroadcastableHorn(encounter: Encounter | null): boolean {
  return (
    encounter !== null &&
    encounter.fromHorn !== true &&
    findCreature(encounter.creatureId).special === 'horn'
  );
}

/** 创建游戏状态。时钟、随机数、存储都由参数注入，测试里可以换成假的。 */
export function createGameStore(deps: GameStoreDeps): StoreApi<GameState> {
  const { clock, rng, storage, onSaveError, onHornSpawn } = deps;
  let lastSaveErrorAt: number | null = null;

  const reportSaveError = (at: number): void => {
    if (lastSaveErrorAt !== null && Math.abs(at - lastSaveErrorAt) < SAVE_ERROR_THROTTLE_MS) {
      return;
    }
    lastSaveErrorAt = at;
    onSaveError?.();
  };

  const loaded = loadSave(storage, clock.now(), rng, () => reportSaveError(clock.now()));

  return createStore<GameState>()((set, get) => {
    const persist = (save: SaveV10): void => {
      try {
        writeSave(storage, save);
      } catch (error) {
        console.warn('存档写入失败', error);
        reportSaveError(save.updatedAt);
      }
    };

    /**
     * 用一个新存档替换当前存档，更新 updatedAt 并写入。所有写存档的路径都从这里过：
     * 图鉴已捕获种数增加时，看有没有区域刚好在这次解锁（07 E1、E6），有就写一条日志，并记进 unlockedNotice。
     */
    const replaceSave = (next: SaveV10, now: number): void => {
      const opened = newlyUnlocked(get().save.dex.caught.length, next.dex.caught.length);
      const notices = opened.map((area): LogEntry => ({
        at: now,
        text: `新区域开放：${area.name}`,
        tone: 'ok',
      }));
      const log = notices.length === 0 ? next.log : [...notices, ...next.log].slice(0, LOG_LIMIT);
      const save = { ...next, log, updatedAt: now };
      const notice =
        opened.length === 0
          ? {}
          : { unlockedNotice: [...get().unlockedNotice, ...opened.map((area) => area.id)] };
      set({ now, save, ...notice });
      persist(save);
    };

    /** 合并一处改动，日志按「本次新增在前」排列，并写入。 */
    const commit = (
      patch: Partial<
        Pick<
          SaveV10,
          | 'world'
          | 'collection'
          | 'dex'
          | 'events'
          | 'team'
          | 'defense'
          | 'supplies'
          | 'gym'
          | 'dispatch'
        >
      >,
      now: number,
      extraLog: LogEntry[] = [],
    ): void => {
      const prev = get().save;
      const log = [...extraLog, ...prev.log].slice(0, LOG_LIMIT);
      replaceSave({ ...prev, ...patch, log }, now);
    };

    const runTick = (): void => {
      const now = clock.now();
      const current = get().save;
      // 07 E2：只推进已解锁区域的地点
      const result = tickWorld(
        current.world,
        now,
        rng,
        get().battling,
        activeLocations(current.dex.caught.length),
      );
      let world = result.world;
      let nextShiny = get().nextShiny;

      // 「下一只闪光」：本轮自然刷新出的第一只改为闪光，然后自动关闭。
      if (nextShiny) {
        const spawned = result.events.find((event) => event.type === 'spawn');
        const encounter =
          spawned === undefined ? null : world.locations[spawned.location].encounter;
        if (spawned !== undefined && encounter !== null) {
          world = replaceEncounter(world, spawned.location, { ...encounter, shiny: true });
          nextShiny = false;
          set({ nextShiny });
        }
      }

      commit({ world }, now, eventsToLog(result.events));
      // 自然刷出的广播喇叭花告诉网络层（存档写完以后，J3）
      for (const event of result.events) {
        const encounter = world.locations[event.location].encounter;
        if (event.type === 'spawn' && isBroadcastableHorn(encounter)) {
          onHornSpawn?.(now);
        }
      }
    };

    return {
      now: clock.now(),
      save: loaded.save,
      nextShiny: false,
      forceHold: false,
      viewedEncounterIds: [],
      battling: null,
      unlockedNotice: [],
      beginBattle(location) {
        set({ battling: location });
      },
      finishBattle(location, result, battle) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        switch (result) {
          case 'win':
            // TODO(规则待定): 打倒不写事件流水（SaveEvent 只有 caught / escaped / released），文档没说要不要记。
            if (encounter !== null) {
              const ended = endInWorld(save.world, location, now, 'defeated', rng);
              const name = displayInfo(encounter, save.dex.caught).name;
              commit({ world: ended.world }, now, [
                {
                  at: now,
                  text: `defeated: ${name} @${locations[location].name}`,
                  tone: 'plain',
                },
              ]);
            }
            break;
          case 'lose':
          case 'timeout':
            get().endEncounter(location, 'left');
            break;
          case 'fled':
            get().release(location);
            break;
          case 'caught':
          case 'escaped':
            break;
        }
        // 成长最后结算：遭遇已经先结束，所以 evolved 日志排在 defeated 日志的上面
        const won = result === 'win' || result === 'caught';
        const grown = applyBattleGrowth(get().save, battleRewards(battle), won, now);
        if (grown.save !== get().save) {
          replaceSave(grown.save, now);
        }
        set({ battling: null });
        return grown.reports;
      },
      cancelBattle() {
        set({ battling: null });
      },
      beginGym(gymId, tier) {
        const now = clock.now();
        const save = get().save;
        const reason = canChallenge(save, gymId, tier, now);
        if (reason !== null) {
          return { error: reason };
        }
        const started = startGymChallenge(save, gymId, tier, now);
        commit({ gym: started.gym }, now, [
          { at: now, text: challengeLogText(gymId, tier), tone: 'plain' },
        ]);
        return { opponents: gymOpponents(gymId, tier, rng) };
      },
      finishGym(gymId, tier, result, battle) {
        const now = clock.now();
        const won = result === 'win';
        const settled = settleGym(get().save, gymId, tier, won);
        // 结果日志先写，成长（进化）的日志排在它上面，同 finishBattle
        const entry: LogEntry = {
          at: now,
          text: resultLogText(gymId, tier, settled.report),
          tone: won ? 'ok' : 'bad',
        };
        const withResult: SaveV10 = {
          ...settled.save,
          log: [entry, ...settled.save.log].slice(0, LOG_LIMIT),
        };
        const grown = applyBattleGrowth(withResult, battleRewards(battle), won, now);
        replaceSave(grown.save, now);
        return { report: settled.report, growth: grown.reports };
      },
      tick: runTick,
      pageVisibility(visible) {
        const now = clock.now();
        const save = get().save;
        const current = save.world;
        const locationsNext = { ...current.locations };
        const reveals: RevealInfo[] = [];
        let changed = false;

        for (const location of LOCATION_IDS) {
          const encounter = current.locations[location].encounter;
          if (encounter === null) {
            continue;
          }
          if (visible) {
            const result = onPageVisible(encounter, now);
            if (result.encounter !== encounter) {
              locationsNext[location] = {
                ...current.locations[location],
                encounter: result.encounter,
              };
              changed = true;
            }
            if (result.revealed) {
              reveals.push({ location, creatureId: result.encounter.creatureId });
            }
          } else {
            const hidden = onPageHidden(encounter, now);
            if (hidden !== encounter) {
              locationsNext[location] = { ...current.locations[location], encounter: hidden };
              changed = true;
            }
          }
        }

        if (changed) {
          commit({ world: { ...current, locations: locationsNext } }, now);
        }
        return reveals;
      },
      endEncounter(location, reason) {
        const now = clock.now();
        const result = endInWorld(get().save.world, location, now, reason, rng);
        commit({ world: result.world }, now, eventsToLog(result.events));
      },
      attempt(location, hit, spent = null) {
        const now = clock.now();
        const before = get().save;
        const encounter = before.world.locations[location].encounter;
        if (encounter === null) {
          // 页面停留期间遭遇被 tick 收走时，点击已经没有意义，按没中处理，什么也不改。
          return 'miss';
        }
        // 没中的代价（回滚鼹鼠、Vim 隐士）：免费的没中不扣机会，回滚时接住用掉的捕获块退回来
        const cost = missCost(encounter);
        // 09 R3：接住了才扣捕获块（抓到、挣脱都扣），和这次尝试一起写进存档
        const charged = chargedBlock(hit, cost, spent);
        const save = charged === null ? before : spendBlock(before, charged);
        const supplies = { supplies: save.supplies };
        const result = applyAttempt(encounter, hit, cost.attemptsCost);

        if (result.outcome === 'caught') {
          const individual: NewIndividual = {
            uid: makeId(rng),
            creatureId: encounter.creatureId,
            level: encounter.level,
            exp: 0,
            stage: 'alpha',
            traits: encounter.traits,
            shiny: encounter.shiny,
            caughtAt: now,
            location,
            reviewed: false,
          };
          const withCaught = addCaught(save, individual);
          const event: SaveEvent = {
            at: now,
            type: 'caught',
            creatureId: encounter.creatureId,
            uid: individual.uid,
            shiny: individual.shiny,
            location,
          };
          if (encounter.twins?.left === 2) {
            // 竞态双子（B8，D41、D42）：先抓到的这只。遭遇不结束，另一只留下、作息和它相反，捕捉机会重置。
            // TODO(规则待定): 另一只沿用遭遇的 id、闪光和出现时间（60 分钟计时照常），只重新生成个体差异和等级；文档没写。
            const second = rollSecondTwin(
              encounter.creatureId,
              encounter.traits.schedule,
              rng,
              location,
            );
            const remaining: Encounter = {
              ...encounter,
              level: second.level,
              traits: second.traits,
              attemptsLeft: spawnConfig.attempts,
              twins: { left: 1, firstSchedule: encounter.traits.schedule },
            };
            commit(
              {
                world: replaceEncounter(save.world, location, remaining),
                collection: withCaught.collection,
                dex: withCaught.dex,
                team: withCaught.team,
                events: appendEvent(save, event).events,
                ...supplies,
              },
              now,
              [outcomeLog('caught', withoutDisguise(encounter), now, save.dex.caught)],
            );
            return result.outcome;
          }
          // 标签页仓鼠（058）：抓到后原地再冒出一只（一窝最多 maxLitter 只），遭遇不结束
          const litter = nextLitter(encounter, now, rng);
          if (litter !== null) {
            commit(
              {
                world: replaceEncounter(save.world, location, litter),
                collection: withCaught.collection,
                dex: withCaught.dex,
                team: withCaught.team,
                events: appendEvent(save, event).events,
                ...supplies,
              },
              now,
              [outcomeLog('caught', withoutDisguise(encounter), now, save.dex.caught)],
            );
            return result.outcome;
          }
          const ended = endInWorld(withCaught.world, location, now, 'caught', rng);
          commit(
            {
              world: ended.world,
              collection: withCaught.collection,
              dex: withCaught.dex,
              team: withCaught.team,
              events: appendEvent(save, event).events,
              ...supplies,
            },
            now,
            [outcomeLog('caught', withoutDisguise(encounter), now, save.dex.caught)],
          );
        } else if (result.outcome === 'escaped') {
          const ended = endInWorld(save.world, location, now, 'escaped', rng);
          const event: SaveEvent = {
            at: now,
            type: 'escaped',
            creatureId: encounter.creatureId,
            location,
          };
          commit(
            { world: ended.world, events: appendEvent(save, event).events, ...supplies },
            now,
            [outcomeLog('escaped', encounter, now, save.dex.caught)],
          );
        } else {
          // 失败一次：只更新剩余次数（回滚鼹鼠还记下用掉的免费次数），遭遇留在原地。
          const world = replaceEncounter(save.world, location, afterMiss(result.encounter, cost));
          // 迷路羊（067）没打中、还没逃跑：搬到一个开放的、没有遭遇的地点去（没有就留在原地）。剩余机会已经扣过。
          const to = lostSheepTarget(world, location, activeLocations(save.dex.caught.length), rng);
          if (to !== null) {
            const moved = moveEncounter(world, location, to, now, rng);
            commit({ world: moved.world, ...supplies }, now, eventsToLog(moved.events));
            return { moved: to };
          }
          commit({ world, ...supplies }, now);
        }
        return result.outcome;
      },
      battleCapture(location, hit, next, spent = null) {
        const now = clock.now();
        const before = get().save;
        const encounter = before.world.locations[location].encounter;
        if (encounter === null) {
          return;
        }
        // 没中的代价同 attempt：免费的没中不扣机会，回滚时接住用掉的捕获块退回来
        const cost = missCost(encounter);
        // 09 R3：接住了才扣捕获块
        const charged = chargedBlock(hit, cost, spent);
        const save = charged === null ? before : spendBlock(before, charged);
        const supplies = { supplies: save.supplies };
        if (hit) {
          // 引擎把抓到的那只记在 wildDone 里（B8），个体按它建
          const record = next.wildDone.filter((item) => item.captured).at(-1);
          if (record === undefined) {
            return;
          }
          const individual: NewIndividual = {
            uid: makeId(rng),
            creatureId: record.creatureId,
            level: record.level,
            exp: 0,
            stage: 'alpha',
            traits: record.traits,
            shiny: encounter.shiny,
            caughtAt: now,
            location,
            reviewed: false,
          };
          const withCaught = addCaught(save, individual);
          const event: SaveEvent = {
            at: now,
            type: 'caught',
            creatureId: record.creatureId,
            uid: individual.uid,
            shiny: individual.shiny,
            location,
          };
          const common = {
            collection: withCaught.collection,
            dex: withCaught.dex,
            team: withCaught.team,
            events: appendEvent(save, event).events,
            ...supplies,
          };
          const log = [outcomeLog('caught', withoutDisguise(encounter), now, save.dex.caught)];
          if (next.result === null) {
            // 竞态双子（B8）：替补接着上场，遭遇还在，并且立刻换成替补（不等画面播完，免得中途离开留下已抓到的那只）。
            // 捕捉机会已由引擎重置；作息以先抓到的这只为准（D42）。
            const remaining: Encounter = {
              ...encounter,
              creatureId: next.wild.creatureId,
              level: next.wild.level,
              traits: next.wild.traits,
              attemptsLeft: spawnConfig.attempts,
              twins: { left: 1, firstSchedule: record.traits.schedule },
            };
            commit(
              { ...common, world: replaceEncounter(save.world, location, remaining) },
              now,
              log,
            );
            return;
          }
          // 标签页仓鼠（058）：战斗里抓到也是原地再冒出一只；战斗照常以 caught 结束，下一只留在地点上
          const litter = nextLitter(encounter, now, rng);
          if (litter !== null) {
            commit({ ...common, world: replaceEncounter(save.world, location, litter) }, now, log);
            return;
          }
          const ended = endInWorld(save.world, location, now, 'caught', rng);
          commit({ ...common, world: ended.world }, now, log);
          return;
        }
        if (next.result === 'escaped') {
          const ended = endInWorld(save.world, location, now, 'escaped', rng);
          const event: SaveEvent = {
            at: now,
            type: 'escaped',
            creatureId: encounter.creatureId,
            location,
          };
          commit(
            { world: ended.world, events: appendEvent(save, event).events, ...supplies },
            now,
            [outcomeLog('escaped', encounter, now, save.dex.caught)],
          );
          return;
        }
        // 没中：这一下只减剩余次数（回滚鼹鼠记下用掉的免费次数），遭遇留在原地
        commit(
          {
            world: replaceEncounter(save.world, location, {
              ...afterMiss(encounter, cost),
              attemptsLeft: next.attemptsLeft,
            }),
            ...supplies,
          },
          now,
        );
      },
      uncomment(location) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null || !isCommented(encounter)) {
          return;
        }
        commit(
          { world: replaceEncounter(save.world, location, { ...encounter, uncommented: true }) },
          now,
        );
      },
      answerPopup(location, allow) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null || !isPopupPending(encounter)) {
          return;
        }
        if (!allow) {
          // 拒绝（或关掉弹窗）：记下已回答，遭遇还在，照常捕捉
          commit(
            {
              world: replaceEncounter(save.world, location, { ...encounter, popupAnswered: true }),
            },
            now,
          );
          return;
        }
        // 允许：水母跑了，遭遇按 escaped 结束，写事件流水和日志（和机会用完逃跑一样）
        const ended = endInWorld(save.world, location, now, 'escaped', rng);
        const event: SaveEvent = {
          at: now,
          type: 'escaped',
          creatureId: encounter.creatureId,
          location,
        };
        commit({ world: ended.world, events: appendEvent(save, event).events }, now, [
          outcomeLog('escaped', encounter, now, save.dex.caught),
        ]);
      },
      revealDisguise(location) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null || !isDisguised(encounter)) {
          return;
        }
        commit({ world: replaceEncounter(save.world, location, withoutDisguise(encounter)) }, now);
      },
      battleWildSwitch(location, wild) {
        // TODO(规则待定): 在场的那只倒下、替补上场后，遭遇只剩它，twins.left 记为 1；文档没写 left 怎么算。
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null) {
          return;
        }
        // 替补换上来：遭遇的精灵换成它，只剩它一只（D41）。其他（捕捉机会、图鉴）不动。
        const replaced: Encounter = {
          ...encounter,
          creatureId: wild.creatureId,
          level: wild.level,
          traits: wild.traits,
        };
        if (encounter.twins !== undefined) {
          replaced.twins = { ...encounter.twins, left: 1 };
        }
        commit({ world: replaceEncounter(save.world, location, replaced) }, now);
      },
      loadSave(raw) {
        const now = clock.now();
        const save = migrate(raw, now, rng);
        // TODO(规则待定): 云端存档整份换进来时，比本地多出来的区域不弹「新区域开放」提示、也不写日志（区域照常按种数开放）；文档没写。
        set({ now, save, viewedEncounterIds: [], nextShiny: false });
        persist(save);
      },
      release(location) {
        const now = clock.now();
        const save = get().save;
        const encounter = save.world.locations[location].encounter;
        if (encounter === null) {
          return;
        }
        const ended = endInWorld(save.world, location, now, 'released', rng);
        const event: SaveEvent = {
          at: now,
          type: 'released',
          creatureId: encounter.creatureId,
          location,
        };
        commit({ world: ended.world, events: appendEvent(save, event).events }, now, [
          outcomeLog('released', encounter, now, save.dex.caught),
        ]);
      },
      markSeen(creatureId) {
        const save = get().save;
        const next = markSeenInSave(save, creatureId);
        if (next === save) {
          return;
        }
        commit({ dex: next.dex }, clock.now());
      },
      setTeam(uids) {
        const next = withTeam(get().save, uids);
        if (next !== null) {
          commit({ team: next.team }, clock.now());
        }
      },
      setDefense(uids) {
        const next = withDefense(get().save, uids);
        if (next !== null) {
          commit({ defense: next.defense }, clock.now());
        }
      },
      applyDeliveries(list) {
        const now = clock.now();
        let save = get().save;
        const outcomes: DeliveryOutcome[] = [];
        for (const delivery of list) {
          const outcome = applyDelivery(save, delivery, now, rng);
          save = outcome.save;
          outcomes.push(outcome);
        }
        if (save !== get().save) {
          replaceSave(save, now);
        }
        return outcomes;
      },
      receiveHorn(location, at, fromName) {
        const now = clock.now();
        const save = get().save;
        if (!isHornFresh(at, now) || !activeLocations(save.dex.caught.length).includes(location)) {
          return false;
        }
        const horn = findCreatureBySpecial('horn');
        if (horn === undefined) {
          return false;
        }
        const world = hornArrival(save.world, location, horn.id, now, rng);
        if (world === null) {
          return false;
        }
        commit({ world }, now, [
          {
            at: now,
            text: `horn: ${fromName} 的广播把广播喇叭花引来了 @${locations[location].name}`,
            tone: 'plain',
          },
        ]);
        return true;
      },
      setLoadout(uid, skills) {
        const next = withLoadout(get().save, uid, skills);
        if (next !== null) {
          commit({ collection: next.collection }, clock.now());
        }
      },
      mergeBranch(targetUid, materialUids) {
        const now = clock.now();
        replaceSave(mergeBranchInSave(get().save, targetUid, materialUids, now), now);
      },
      mergeByPlan(plan) {
        const now = clock.now();
        replaceSave(applyMergePlan(get().save, plan, now), now);
      },
      claimSupplies() {
        const now = clock.now();
        const result = claimInSave(get().save, now);
        if (result === null) {
          return null;
        }
        replaceSave(result.save, now);
        return result.report;
      },
      receiveGifts() {
        const now = clock.now();
        const result = receiveGiftsInSave(get().save, now);
        if (result.received.length > 0) {
          replaceSave(result.save, now);
        }
        return result.received;
      },
      exchangeBlocks(id, count) {
        const now = clock.now();
        replaceSave(exchangeInSave(get().save, id, count, now), now);
      },
      archive(uids, locked) {
        const now = clock.now();
        const result = archiveInSave(get().save, uids, now, locked);
        replaceSave(result.save, now);
        return result.points;
      },
      refreshDispatch() {
        const now = clock.now();
        const save = get().save;
        const next = ensureBoard(save, now, rng);
        if (next !== save) {
          replaceSave(next, now);
        }
      },
      startDispatch(ticketId, uids, locked) {
        const now = clock.now();
        const save = get().save;
        const reason = dispatchBlockedReason(save, ticketId, uids, locked);
        if (reason !== null) {
          return { error: reason };
        }
        replaceSave(startDispatchInSave(save, ticketId, uids, now, locked), now);
        return null;
      },
      recallDispatch(ticketId) {
        const now = clock.now();
        try {
          replaceSave(recallJob(get().save, ticketId, now), now);
        } catch (error) {
          return { error: errorText(error) };
        }
        return null;
      },
      settleDispatch(ticketId) {
        const now = clock.now();
        let settled: { save: SaveV10; report: SettleReport };
        try {
          settled = settleJob(get().save, ticketId, now, rng);
        } catch (error) {
          return { error: errorText(error) };
        }
        // 经验走战斗同一套（阶段上限、缩进倍率、学技能、进化），但不算「赢一场」（11 文档 W19）
        const grown = applyBattleGrowth(settled.save, settled.report.rewards, false, now);
        replaceSave(grown.save, now);
        return { report: settled.report, growth: grown.reports };
      },
      markEncountersViewed() {
        const ids = encounterIds(get().save.world);
        const viewed = get().viewedEncounterIds;
        if (viewed.length === ids.length && ids.every((id, index) => viewed[index] === id)) {
          return;
        }
        set({ viewedEncounterIds: ids });
      },
      dismissUnlockNotice(areaIds) {
        set({
          unlockedNotice: get().unlockedNotice.filter((id) => !areaIds.includes(id)),
        });
      },
      mutateSave(fn) {
        const now = clock.now();
        const prev = get().save;
        const { save, result } = fn(prev, now, rng);
        if (save !== prev) {
          replaceSave(save, now);
        }
        return result;
      },
      debug: {
        setTime(ms) {
          clock.setTime(ms);
          runTick();
        },
        advance(ms) {
          clock.advance(ms);
          runTick();
        },
        setSpeed(speed) {
          clock.setSpeed(speed);
          runTick();
        },
        resetClock() {
          clock.reset();
          runTick();
        },
        forceSpawn(location, creatureId) {
          const now = clock.now();
          const shiny = get().nextShiny;
          const result = spawnInWorld(
            get().save.world,
            location,
            creatureId,
            now,
            rng,
            shiny ? { shiny: true } : undefined,
          );
          if (shiny) {
            set({ nextShiny: false });
          }
          commit({ world: result.world }, now);
          if (isBroadcastableHorn(get().save.world.locations[location].encounter)) {
            onHornSpawn?.(now);
          }
        },
        clearEncounters() {
          const now = clock.now();
          let world = get().save.world;
          for (const location of LOCATION_IDS) {
            world = endInWorld(world, location, now, 'cleared', rng).world;
          }
          commit({ world }, now);
        },
        setNextShiny(on) {
          set({ nextShiny: on });
        },
        setForceHold(on) {
          set({ forceHold: on });
        },
        setCollectionLevel(level) {
          if (!Number.isFinite(level)) {
            return;
          }
          const next = Math.min(battleConfig.maxLevel, Math.max(1, Math.round(level)));
          const now = clock.now();
          const collection = get().save.collection.map(
            (item) =>
              learnForLevels({ ...item, level: next, exp: 0 }, levelsBetween(item.level, next))
                .individual,
          );
          commit({ collection }, now);
        },
        giveExp(amount) {
          const save = get().save;
          const leader = save.team[0];
          if (leader === undefined || !Number.isFinite(amount) || amount < 1) {
            return [];
          }
          const now = clock.now();
          const grown = applyBattleGrowth(
            save,
            [{ uid: leader, exp: Math.floor(amount) }],
            false,
            now,
          );
          if (grown.save !== save) {
            replaceSave(grown.save, now);
          }
          return grown.reports;
        },
        cloneTeamLeader(count) {
          const save = get().save;
          const leader = save.collection.find((item) => item.uid === save.team[0]);
          if (leader === undefined || !Number.isFinite(count) || count < 1) {
            return;
          }
          const now = clock.now();
          const copies = Math.min(CLONE_MAX, Math.round(count));
          let next = save;
          for (let i = 0; i < copies; i++) {
            // 用 addToCollection 而不是 addCaught：复制出来的不自动上阵
            next = addToCollection(next, {
              uid: makeId(rng),
              creatureId: leader.creatureId,
              level: CLONE_LEVEL,
              exp: 0,
              stage: 'alpha',
              traits: rollTraits(rng),
              shiny: false,
              caughtAt: now,
              location: 'starter',
              reviewed: false,
            });
          }
          commit({ collection: next.collection, dex: next.dex }, now);
        },
        markAllCaught() {
          const now = clock.now();
          const save = get().save;
          let next = save;
          for (const creature of creatures) {
            next = markCaught(next, creature.id);
          }
          if (next !== save) {
            replaceSave(next, now);
          }
        },
        addSupplies(count, points) {
          const now = clock.now();
          const save = get().save;
          const blocks = { ...save.supplies.blocks };
          for (const block of catchBlocks) {
            if (!block.unlimited) {
              blocks[block.id] += count;
            }
          }
          commit(
            { supplies: { ...save.supplies, blocks, points: save.supplies.points + points } },
            now,
          );
        },
        resetClaim() {
          const now = clock.now();
          const save = get().save;
          const last = save.supplies.lastClaimDay;
          if (last === null) {
            return;
          }
          commit({ supplies: { ...save.supplies, lastClaimDay: last - 1 } }, now);
        },
        resetGymUsage() {
          const now = clock.now();
          const { gym } = get().save;
          commit({ gym: { ...gym, dayKey: null, dayCount: 0, weekKey: null, weekCount: 0 } }, now);
        },
        rerollDispatchBoard() {
          const now = clock.now();
          const save = get().save;
          commit(
            {
              dispatch: {
                ...save.dispatch,
                dayKey: gameDay(now),
                board: rollBoard(save, rng),
              },
            },
            now,
          );
        },
        finishDispatchJobs() {
          const now = clock.now();
          const { dispatch } = get().save;
          const jobs = dispatch.jobs.map((job) => ({ ...job, endsAt: now }));
          commit({ dispatch: { ...dispatch, jobs } }, now);
        },
        resetSave() {
          const now = clock.now();
          set({ nextShiny: false, viewedEncounterIds: [] });
          replaceSave(newSave(now, rng), now);
        },
      },
    };
  });
}

/** 模块级的游戏时钟和随机数，后续里程碑直接导入使用。 */
export const gameClock = createGameClock(createSystemClock());
export const rng = createRng();

export const gameStore = createGameStore({
  clock: gameClock,
  rng,
  storage: localStorageAdapter,
  onSaveError: notifySaveError,
  onHornSpawn: notifyHornSpawn,
});

/** 界面里取游戏状态的 hook，selector 与 zustand 相同。 */
export function useGame<T>(selector: (state: GameState) => T): T {
  return useStore(gameStore, selector);
}

/**
 * 这次尝试实际扣的捕获块（null 为不扣）：接住了才扣；回滚鼹鼠（cost.refund）的免费没中把接住的那只退回来，不扣。
 */
function chargedBlock(
  hit: boolean,
  cost: MissCost,
  spent: CatchBlockId | null,
): CatchBlockId | null {
  return !hit && cost.refund ? null : spent;
}

/** 把抛出的错误换成界面能显示的文字（派遣的操作不合法时用）。 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}

/** 从 from 升到 to 经过的等级（不含 from，含 to）；to 不大于 from 时为空。 */
function levelsBetween(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + 1 + i);
}

function eventsToLog(events: WorldEvent[]): LogEntry[] {
  return events.flatMap(describeEvent).sort((a, b) => b.at - a.at);
}

/**
 * 把一次尝试的结局写成日志。名称走 displayInfo：
 * 空指针抓到之前这里写 null，图鉴里已经有它之后写真实名称。
 * 脏读狐没抓到就逃跑、放走：这里写伪装的名字（没有揭晓）。
 * TODO(规则待定): 文档没写脏读狐逃跑或放走时要不要揭晓真名；这里沿用「显示什么写什么」。
 * TODO(规则待定): 隐身中的海森堡虫被放走时，日志是否也要隐瞒名称？M4 只规定了遭遇页，
 * 这里沿用原有行为写真实名称。
 */
function outcomeLog(
  type: 'caught' | 'escaped' | 'released',
  encounter: Encounter,
  at: number,
  caughtIds: readonly string[],
): LogEntry {
  const place = locations[encounter.location].name;
  return {
    at,
    text: `${type}: ${displayInfo(encounter, caughtIds).name} @${place}`,
    tone: type === 'caught' ? 'ok' : 'bad',
  };
}

/** 事件 → 日志文案。刷出和空位不写日志；这三类结局由 attempt / release 写。 */
function describeEvent(event: WorldEvent): LogEntry[] {
  const place = locations[event.location].name;
  switch (event.type) {
    case 'left':
      return [{ at: event.at, text: `left: ??? @${place}`, tone: 'plain' }];
    case 'spawn':
    case 'empty':
      return [];
    case 'caught':
    case 'escaped':
    case 'released':
      return [];
    case 'defeated':
      // 胜利的日志由 finishBattle 写（要用到图鉴，名称规则和 outcomeLog 一致）
      return [];
    case 'overflow': {
      const from =
        event.fromCreatureId === undefined ? '???' : findCreature(event.fromCreatureId).name;
      const to = event.creatureId === undefined ? '???' : findCreature(event.creatureId).name;
      return [{ at: event.at, text: `overflow: ${from} → ${to} @${place}`, tone: 'bad' }];
    }
    case 'return': {
      const name = event.creatureId === undefined ? '???' : findCreature(event.creatureId).name;
      return [{ at: event.at, text: `zombie: ${name} 又回来了 @${place}`, tone: 'plain' }];
    }
    case 'moved': {
      const name = event.creatureId === undefined ? '???' : findCreature(event.creatureId).name;
      const to = event.toLocation === undefined ? '???' : locations[event.toLocation].name;
      return [{ at: event.at, text: `lost-sheep: ${name} → ${to} @${place}`, tone: 'plain' }];
    }
    case 'cleared':
      // TODO(规则待定): 文档没写调试面板「清空遭遇」要不要写日志，这里先不写。
      return [];
  }
}
