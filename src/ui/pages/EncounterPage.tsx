import { useCallback, useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import {
  bannedSkill,
  captureZoneWidth,
  chooseNext,
  openBattle,
  resolveTurn,
  startBattle,
  type BattleEvent,
  type BattleResult,
  type BattleState,
  type Fighter,
  type PlayerAction,
} from '../../core/battle';
import { type Zone } from '../../core/capture';
import {
  blockZoneScale,
  captureZoneFactor,
  defaultBlock,
  judgeCatch,
  type CatchResult,
} from '../../core/catch-block';
import {
  barLook,
  barPos,
  bandVisible,
  captureParams,
  displayInfo,
  isCommented,
  isDisguised,
  isHidden,
  isPopupPending,
  leaveLabelOf,
  missCost,
  rollAimZone,
  shownCreatureOf,
  spriteCaptureParams,
  withoutDisguise,
  zoneHitOf,
  type CaptureParams,
  type MissNote,
} from '../../core/specials';
import type { GrowthReport } from '../../core/growth';
import { findCreature } from '../../core/spawn';
import { findSkill } from '../../core/stats';
import { battleWildSpecs } from '../../core/twins';
import type { Encounter } from '../../core/world';
import { findCatchBlock, type CatchBlockDef, type CatchBlockId } from '../../data/catch-blocks';
import { encounterHintsOf, specialHints } from '../../data/special-config';
import { blockCount } from '../../core/supply';
import { coopConfig } from '../../data/coop-config';
import { locations } from '../../data/locations';
import { rarities } from '../../data/rarities';
import { spawnConfig } from '../../data/spawn-config';
import { scheduleLabels } from '../../data/traits';
import type { LocationId, RarityId, StageId } from '../../data/types';
import { PhaserHost } from '../../game/PhaserHost';
import {
  EncounterScene,
  ENCOUNTER_HEIGHT,
  ENCOUNTER_WIDTH,
  type BattlePlayer,
  type EncounterSceneData,
} from '../../game/scenes/EncounterScene';
import { apiClient } from '../../net/services';
import { ApiError } from '../../net/api';
import { gameStore, rng, useGame, type AttemptResult } from '../../state/game-store';
import { sessionStore, useSession } from '../../state/session-store';
import { teamMembers } from '../../state/team';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Countdown } from '../components/Countdown';
import { FighterBadge } from '../components/FighterBadge';
import { Modal } from '../components/Modal';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { navigate } from '../router';
import { BattleControls } from './encounter/BattleControls';
import { BreakpointBar, type BreakpointBarHandle } from './encounter/BreakpointBar';
import { CatchTray } from './encounter/CatchTray';
import { SupplyPage } from './SupplyPage';
import { cheaperBlock, overTierShort, pickBlock } from './encounter/catch-block-view';
import { formatGrowth, growthNotice } from './encounter/battle-log';
import { canSwitch, fieldTags, hpViewOf, statusTags, type HpView } from './encounter/battle-view';
import { playBattleEvents } from './encounter/play-events';
import { EvolutionDialog } from './encounter/EvolutionDialog';
import { SwitchDialog, type SwitchMember } from './encounter/SwitchDialog';
import styles from './EncounterPage.module.css';

/** 战斗开始时这只我方精灵的显示名（结算时进化还没发生，名字是战斗里的那个形态）。 */
function nameOfMember(state: BattleState, uid: string): string {
  const fighter = state.player.find((member) => member.uid === uid);
  return fighter === undefined ? '' : findCreature(fighter.creatureId).name;
}

/**
 * 画布里精灵的数据：按遭遇当前显示的精灵（脏读狐抓到之前是伪装的那只）、闪光和显示缩放（竞态双子只剩一只时缩小）算。
 */
function sceneDataOf(location: LocationId, target: Encounter): EncounterSceneData {
  const state = gameStore.getState();
  return {
    creatureId: shownCreatureOf(target).id,
    location,
    shiny: target.shiny,
    displayScale: captureParams(target, state.now).displayScale,
    hidden: isHidden(target),
    unknown: displayInfo(target, state.save.dex.caught).unknown,
    commented: isCommented(target),
  };
}

export interface EncounterPageProps {
  location: LocationId;
}

/** 页面内的小状态机：就绪、瞄准、演出中。直接捕捉的 ready 是托盘；战斗里 ready 是选技能（或托盘），aiming 是打断点条。 */
type Phase = 'ready' | 'aiming' | 'animating';

/** 弹窗里是遭遇（直接捕捉、离开）还是战斗。 */
type Mode = 'encounter' | 'battle';

interface AimState {
  params: CaptureParams;
  zone: Zone;
  /** 生成 zone 时乘过的捕获块缩放（blockZoneScale）；就绪时换了捕获块，显示按新旧之比换算。 */
  zoneScale: number;
}

interface ResultLine {
  tone: 'ok' | 'bad' | 'plain';
  keyword?: string;
  text: string;
}

/** 打断点没抓到的原因和用的捕获块（E3 3.2）：决定结果文字。code 是捕获块的代码写法。 */
interface StrikeNote {
  result: CatchResult;
  code: string;
  /** 用的哪个捕获块（演出按它播）。 */
  block: CatchBlockId;
  /** 这次没中的特殊说法（回滚鼹鼠、Vim 隐士）；没有就按普通的。 */
  missNote?: MissNote;
}

/**
 * 直接捕捉（不进战斗）按满血算判定区（E24）：基础宽度 × 满血时的体力系数 × 捕获块越级的缩放（zoneScale，
 * 见 blockZoneScale；就绪时的预览按 1 生成）；报错段的起点按 rollAimZone。
 */
function directAim(encounter: Encounter, params: CaptureParams, zoneScale = 1): AimState {
  return {
    params,
    zone: rollAimZone(encounter, params.zoneWidth * captureZoneFactor(1) * zoneScale, rng),
    zoneScale,
  };
}

/** 特殊说法的结果行（12 文档 2.2）：回滚鼹鼠「rollback: 这次不算」，Vim 隐士「它也退不出去」。 */
function missNoteText(note: MissNote): string {
  return note === 'rollback' ? 'rollback: 这次不算' : '它也退不出去';
}

/** 没抓到的结果文字：特殊说法优先；否则断错行（U3）、挣脱了、接不住（不能越级的块等级不够，按住直接失败；现在的配置里没有这种块）。 */
function missText(note: StrikeNote, name: string, attemptsLeft: number): string {
  // TODO(规则待定): Vim 隐士剩 1 次时，挣脱 / 接不住也统一写「它也退不出去」；文档只写了「没打中」时这样写。
  if (note.missNote !== undefined) {
    return missNoteText(note.missNote);
  }
  switch (note.result) {
    case 'broke-free':
      return `${name} 挣脱了 ${note.code}！还剩 ${attemptsLeft} 次机会`;
    case 'too-small':
      return `接不住：它比 ${note.code} 的范围更大`;
    default:
      return `断错行了，还剩 ${attemptsLeft} 次机会`;
  }
}

/** 这次停笔用掉的捕获块（09 R3、R21、R39）：接住了（抓到、挣脱，含越级硬接）才扣；没打中、接不住不扣。 */
function spentBy(result: CatchResult, block: CatchBlockId): CatchBlockId | null {
  return result === 'caught' || result === 'broke-free' ? block : null;
}

/** 抓到后停留多久再回楼层。 */
const BACK_DELAY_MS = 1200;
/** 战斗日志只显示最近几行，最新的在最下面。 */
const BATTLE_LOG_LINES = 6;

/**
 * 遭遇弹窗（样张 2）：盖在楼层上面的宽弹窗，里面是画面、工牌、捕获块托盘 / 打断点条（U3）、操作按钮和日志行。
 * 「×」、点遮罩、窄屏的 Esc 和「离开」都走 requestLeave（电脑端 Esc 是老板键）；关掉弹窗时 Phaser 画布随页面一起卸载。
 * 进入页面时取一份遭遇，失败后跟着 store 换成最新的（剩余次数、判定参数都用新的）；
 * 演出期间 store 里的遭遇已经结束时，仍保留最后一次的值显示。
 *
 * 战斗（B3）：「战斗」按钮进入战斗模式，控制区换成技能按钮，回合规则全部交给 core/battle；
 * 这里只把玩家的选择交给引擎，再把返回的事件按顺序播出来。
 */
export function EncounterPage({ location }: EncounterPageProps) {
  const liveEncounter = useGame((s) => s.save.world.locations[location].encounter);
  const now = useGame((s) => s.now);
  const caughtIds = useGame((s) => s.save.dex.caught);
  const teamSize = useGame((s) => s.save.team.length);
  /** 捕获块数量（09 R20）：托盘显示、默认选中、能不能捕捉都看它。 */
  const supplies = useGame((s) => s.save.supplies);
  const attempt = useGame((s) => s.attempt);
  const battleCapture = useGame((s) => s.battleCapture);
  const forceHold = useGame((s) => s.forceHold);
  const battleWildSwitch = useGame((s) => s.battleWildSwitch);
  const release = useGame((s) => s.release);
  const markSeen = useGame((s) => s.markSeen);
  const revealDisguise = useGame((s) => s.revealDisguise);
  const beginBattle = useGame((s) => s.beginBattle);
  const finishBattle = useGame((s) => s.finishBattle);
  const cancelBattle = useGame((s) => s.cancelBattle);
  const uncomment = useGame((s) => s.uncomment);
  const answerPopup = useGame((s) => s.answerPopup);
  const toast = useToast();

  const [encounter, setEncounter] = useState(liveEncounter);
  const [aim, setAim] = useState<AimState | null>(() => {
    if (encounter === null) {
      return null;
    }
    return directAim(encounter, captureParams(encounter, gameStore.getState().now));
  });
  const [phase, setPhase] = useState<Phase>('ready');
  /** 遭遇弹窗里非战斗时的结果行（抓到、逃跑、捕捉失败；竞态双子先抓到一只时是两行）。 */
  const [results, setResults] = useState<ResultLine[]>([]);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('encounter');
  const [battle, setBattle] = useState<BattleState | null>(null);
  /** 界面上显示的体力：播事件时逐步变化，回合结束后换成引擎的 state。 */
  const [hpView, setHpView] = useState<HpView | null>(null);
  const [battleLog, setBattleLog] = useState<string[]>([]);
  const [fleeOpen, setFleeOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  /** 捕获块不够时，领用处叠在遭遇上面打开：遭遇不关、不放走，领完或兑换完关掉接着抓。 */
  const [supplyOpen, setSupplyOpen] = useState(false);
  /** 托盘里选的捕获块（U3）：同一个遭遇里记住，换了遭遇就回到默认。 */
  const [blockPick, setBlockPick] = useState<{ encounterId: string; block: CatchBlockId } | null>(
    null,
  );
  /** 高级块抓低级的确认（09 R46）：开着时是建议换成的那个更便宜的块。 */
  const [overAsk, setOverAsk] = useState<CatchBlockId | null>(null);
  /** 这个遭遇里点过「就用这个」的块（09 R47）：同一个块不再问。 */
  const [overOk, setOverOk] = useState<{ encounterId: string; block: CatchBlockId } | null>(null);
  /** 同一个遭遇里选过的捕获块；换了遭遇就不记。 */
  const remembered =
    encounter !== null && blockPick !== null && blockPick.encounterId === encounter.id
      ? blockPick.block
      : null;
  /** 托盘显示用的稀有度：空指针还没抓到过时为 null，托盘不暴露真实稀有度（E3 3.1）。 */
  const shownRarity: RarityId | null =
    encounter === null || displayInfo(encounter, caughtIds).unknown
      ? null
      : shownCreatureOf(encounter).rarity;
  /** 每个捕获块现在有几个：不限量的为 Infinity。 */
  const countOf = (id: CatchBlockId): number =>
    findCatchBlock(id).unlimited ? Infinity : supplies.blocks[id];
  /** 现在选中的捕获块（09 R20、R21、R41）：选过的还有货就用它，否则够用、有货的最低一级，再不行越级硬接。 */
  const chosenBlock: CatchBlockId = pickBlock(shownRarity, countOf, remembered);
  /** 确认框里写的扣减（09 R46），例如「−34%」。 */
  const overCut = overTierShort(findCatchBlock(chosenBlock), shownRarity);
  /** 选中的捕获块没货：不能开始打断点。 */
  const noStock = countOf(chosenBlock) <= 0;
  /** 战斗里点了「捕捉」、托盘开着（U3 A3.4）。 */
  const [battleTray, setBattleTray] = useState(false);
  /** 打完断点后断点行的标记：命中闪黄。回到就绪时清掉。 */
  const [mark, setMark] = useState<'hit' | 'miss' | null>(null);
  /** 这场战斗里进化的个体，依次弹进化窗口；全部关掉后回楼层。 */
  const [evolutions, setEvolutions] = useState<GrowthReport[]>([]);
  /** 剩余次数只保留一份：永远取最新一次读到的遭遇。 */
  const attemptsLeft = encounter?.attemptsLeft ?? 0;

  // 协作捕捉（C6，S33–S35）：死锁双蛇不能自己抓，要喊同事一起抓。由精灵配置的 special 识别，不写死编号。
  const coopMine = useSession((s) => s.coopMine);
  const [coopStarting, setCoopStarting] = useState(false);
  /** 这个页面正在等的那条协作求助（自己喊的，或者刷新后看到挂着的）：它变成 done / expired 时要有反应。 */
  const coopIdRef = useRef<number | null>(null);
  const isCoop = encounter !== null && findCreature(encounter.creatureId).special === 'deadlock';
  /** 挂在这只遭遇上的协作求助（只认这只精灵、这个地点）。 */
  const coopHere =
    isCoop &&
    encounter !== null &&
    coopMine !== null &&
    coopMine.creatureId === encounter.creatureId &&
    coopMine.location === location
      ? coopMine
      : null;
  const coopWaiting = coopHere?.status === 'open';
  const coopId = coopHere?.id ?? null;
  const coopStatus = coopHere?.status ?? null;
  const coopName = encounter === null ? '' : findCreature(encounter.creatureId).name;
  const coopCreatureId = encounter === null ? null : encounter.creatureId;
  /** 60 秒（coopConfig.windowMs）的秒数，界面文字用。 */
  const coopSeconds = Math.round(coopConfig.windowMs / 1000);

  /** 当前遭遇的捕捉参数。now 每次都从 store 取，滴答姆留在页面上也会跟着长。 */
  const liveParams = encounter === null ? null : captureParams(encounter, now);
  /** 精灵阶段的参数（不含闹钟鸡整点加宽）：阶段变了才重新生成判定区，整点那一分钟不算，免得打断点时被重置。 */
  const spriteParams = encounter === null ? null : spriteCaptureParams(encounter, now);
  const liveInfo = encounter === null ? null : displayInfo(encounter, caughtIds);
  const liveHidden = encounter === null ? false : isHidden(encounter);
  /** 注释幽灵还没取消注释：画面发灰半透明（场景），按钮换成「取消注释」。 */
  const liveCommented = encounter === null ? false : isCommented(encounter);
  const liveDisplayScale = liveParams?.displayScale ?? 1;
  const liveUnknown = liveInfo?.unknown ?? false;
  /** 阶段 / 变身会改变这组参数，变了就重新生成一轮判定区。 */
  const stageKey =
    encounter === null || spriteParams === null
      ? null
      : `${encounter.creatureId}|${spriteParams.zoneWidth}|${spriteParams.displayScale}`;
  const stageKeyRef = useRef<string | null>(null);

  const sceneRef = useRef<EncounterScene | null>(null);
  const barRef = useRef<BreakpointBarHandle>(null);
  const phaseRef = useRef<Phase>('ready');
  /** 页面是否还挂着：演出是异步的，回来时可能已经离开了。 */
  const aliveRef = useRef(true);
  /** 自己正在处理这次遭遇（尝试、放走或战斗结束），此时 store 里遭遇结束不算「没动静了」。 */
  const resolvingRef = useRef(false);
  const redirectedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  /** 战斗的当前状态，同步更新，供异步的演出读取。 */
  const battleRef = useRef<BattleState | null>(null);
  /** 演出或结算进行中：同步生效，同一次点击不会触发两个回合。 */
  const busyRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // 离开页面后不再 setState、不再把用户拉回楼层；Toast 是全局的，可以照常弹。
  // 战斗中途离开（页面卸载）：只解除冻结，遭遇保留，战斗状态丢弃。
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (battleRef.current !== null) {
        cancelBattle();
      }
    };
  }, [cancelBattle]);

  // 没有遭遇（进页面时就没有，或者停留期间被 tick 收走）：回楼层并提示
  useEffect(() => {
    if (liveEncounter !== null || resolvingRef.current || redirectedRef.current) {
      return;
    }
    redirectedRef.current = true;
    toast({ type: 'info', title: '这里已经没有动静了' });
    navigate('/floor');
  }, [liveEncounter, toast]);

  // 精灵真正显示出来（名字不是未知、没有隐身、不是伪装）时，记入图鉴「遇到」；伪装期间不记任何一只（脏读狐）
  useEffect(() => {
    if (liveEncounter === null) {
      return;
    }
    if (
      displayInfo(liveEncounter, caughtIds).unknown ||
      isHidden(liveEncounter) ||
      isDisguised(liveEncounter)
    ) {
      return;
    }
    markSeen(liveEncounter.creatureId);
  }, [liveEncounter, markSeen, caughtIds]);

  // store 里的遭遇变了（阶段变化、变身、现身）：页面跟着换成最新的那一份。
  // 订阅而不是在 effect 里直接 setState，避免每次渲染都触发一轮级联渲染。
  useEffect(() => {
    return gameStore.subscribe((state) => {
      const next = state.save.world.locations[location].encounter;
      if (next !== null) {
        setEncounter(next);
      }
    });
  }, [location]);

  /** 协作捕捉成功（C6，4.2）：交付单已经由同步引擎应用（遭遇结束），照普通抓到的流程演出，然后回楼层。 */
  const celebrateCoop = useCallback(
    async (name: string, creatureId: string) => {
      const scene = sceneRef.current;
      if (scene) {
        try {
          // 协作捕捉没有选块：按这只精灵刚好够用的那一级播（U3 B1）
          const block = defaultBlock(findCreature(creatureId).rarity).id;
          await scene.playCapture({ block, result: 'caught', name });
        } catch {
          // 演出出错不影响结果，继续收尾
        }
      }
      if (!aliveRef.current) {
        return;
      }
      toast({ type: 'success', title: `caught: ${name}` });
      setResults([{ tone: 'ok', keyword: 'caught:', text: ` ${name}` }]);
      timerRef.current = window.setTimeout(() => {
        if (aliveRef.current) {
          navigate('/floor');
        }
      }, BACK_DELAY_MS);
    },
    [toast],
  );

  // 协作求助（C6，4.2）：挂着的时候不让页面因为遭遇暂时没了就回楼层（resolvingRef）；
  // 过期就恢复按钮并提示；被帮了（done）就演出成功。这里只认这个页面自己等着的那一条。
  useEffect(() => {
    if (coopId === null || coopStatus === null) {
      return;
    }
    if (coopStatus === 'open') {
      coopIdRef.current = coopId;
      resolvingRef.current = true;
      return;
    }
    if (coopIdRef.current !== coopId) {
      return;
    }
    coopIdRef.current = null;
    if (coopStatus === 'expired') {
      resolvingRef.current = false;
      toast({ type: 'info', title: `${coopSeconds} 秒内没人来帮忙，可以再喊一次` });
      return;
    }
    // TODO(规则待定): 文档写的是「等交付单应用后再演出」。这里一看到 done 就演出；交付单和 done 是同一个事务写的，
    // 同一轮轮询里紧接着就应用了（遭遇随之结束），演出开始时实际已经差不多同时。
    if (coopCreatureId !== null) {
      void celebrateCoop(coopName, coopCreatureId);
    }
  }, [coopId, coopStatus, coopName, coopCreatureId, coopSeconds, celebrateCoop, toast]);

  /** 回到 ready：用最新一次遭遇重取捕捉参数，并生成新的显示判定区。 */
  const beginReady = useCallback((latest: Encounter) => {
    setAim(directAim(latest, captureParams(latest, gameStore.getState().now)));
    setMark(null);
    setPhase('ready');
  }, []);

  // 滴答姆阶段变化或变身：按新参数重新生成一轮判定区，页面切回 ready（战斗中不动，战斗的判定区另算）
  useEffect(() => {
    if (stageKey === null || encounter === null) {
      return;
    }
    const previous = stageKeyRef.current;
    stageKeyRef.current = stageKey;
    if (previous === null || previous === stageKey || mode === 'battle') {
      return;
    }
    if (phaseRef.current === 'animating') {
      return;
    }
    beginReady(encounter);
  }, [stageKey, encounter, beginReady, mode]);

  // 画布里的精灵跟着遭遇一起变：尺寸缓动、变身换图、现身入场、空指针虚线圆。
  // 遭遇已经结束时（抓到 / 逃跑 / 放走）不再改画布，免得演出中途被换掉。
  useEffect(() => {
    const scene = sceneRef.current;
    // 战斗中野生方换了谁由战斗演出负责（替补入场，见 playEvents），这里不跟着 store 改画布
    if (scene === null || encounter === null || liveEncounter === null || mode === 'battle') {
      return;
    }
    scene.applyEncounter({
      creatureId: shownCreatureOf(encounter).id,
      location,
      shiny: encounter.shiny,
      displayScale: liveDisplayScale,
      hidden: liveHidden,
      unknown: liveUnknown,
      commented: liveCommented,
    });
  }, [
    encounter,
    liveEncounter,
    liveDisplayScale,
    liveHidden,
    liveUnknown,
    liveCommented,
    location,
    mode,
  ]);

  /** 演出结束后的收尾：成功、失败、逃跑、迷路羊搬走。 */
  const playOutcome = useCallback(
    async (outcome: AttemptResult, attempted: Encounter, note: StrikeNote) => {
      const info = displayInfo(attempted, caughtIds);
      const name = info.name;
      const scene = sceneRef.current;
      if (scene) {
        try {
          await scene.playCapture({ block: note.block, result: note.result, name });
        } catch {
          // 演出出错不影响结果，继续收尾
        }
      }

      if (typeof outcome !== 'string') {
        // 迷路羊（067）没打中，跑到别的地点去了（这里已经没有遭遇）：Toast 后回楼层
        toast({ type: 'info', title: `${name} 跑到${locations[outcome.moved].name}去了` });
        if (!aliveRef.current) {
          return;
        }
        navigate('/floor');
        return;
      }

      if (outcome === 'caught') {
        toast({ type: 'success', title: `caught: ${name}` });
        if (info.unknown || info.disguisedAs !== undefined) {
          // 空指针、脏读狐抓到之后才揭晓真名，再补一条成功提示
          toast({
            type: 'success',
            title: `原来是 ${findCreature(attempted.creatureId).name}`,
          });
        }
        if (!aliveRef.current) {
          return;
        }
        const remaining = gameStore.getState().save.world.locations[attempted.location].encounter;
        if (remaining !== null) {
          // 竞态双子（B8，D41）：先抓到的这只。另一只留下，立绘换成它，遭遇弹窗里提示一句，重新开始瞄准。
          // 标签页仓鼠（058）：抓到后原地再冒出一只，同样换立绘接着抓，提示一句「旁边又冒出来一只」。
          if (scene) {
            try {
              await scene.switchWild(sceneDataOf(attempted.location, remaining));
            } catch {
              // 演出出错不影响结果
            }
          }
          if (!aliveRef.current) {
            return;
          }
          const stillHere =
            findCreature(attempted.creatureId).special === 'tab-litter'
              ? '旁边又冒出来一只'
              : `另一只还在，看起来${scheduleLabels[remaining.traits.schedule]}`;
          setResults([
            { tone: 'ok', keyword: 'caught:', text: ` ${name}` },
            { tone: 'plain', text: stillHere },
          ]);
          resolvingRef.current = false;
          setEncounter(remaining);
          beginReady(remaining);
          return;
        }
        setResults([{ tone: 'ok', keyword: 'caught:', text: ` ${name}` }]);
        timerRef.current = window.setTimeout(() => {
          if (aliveRef.current) {
            navigate('/floor');
          }
        }, BACK_DELAY_MS);
        return;
      }
      if (outcome === 'escaped') {
        toast({ type: 'warn', title: `${name} 跑了` });
        if (!aliveRef.current) {
          return;
        }
        setResults([{ tone: 'bad', keyword: 'escaped:', text: ` ${name}` }]);
        navigate('/floor');
        return;
      }
      // 失败：动画期间遭遇可能又变了（滴答姆变身、被 tick 收走），演出结束后重新读一次
      if (!aliveRef.current) {
        return;
      }
      const latest = gameStore.getState().save.world.locations[attempted.location].encounter;
      if (latest === null) {
        // 瞄准期间遭遇被 tick 收走了：按「没有动静」收尾，别把页面卡在演出中
        toast({ type: 'info', title: '这里已经没有动静了' });
        navigate('/floor');
        return;
      }
      setResults([{ tone: 'plain', text: missText(note, name, latest.attemptsLeft) }]);
      // 这次尝试结束，遭遇还在，重新开始瞄准
      resolvingRef.current = false;
      setEncounter(latest);
      beginReady(latest);
    },
    [beginReady, caughtIds, toast],
  );

  /** 停笔：判定区、光标萤的亮灭、NaN 精的几率都在 zoneHitOf 里算，判定后交给 store。 */
  const stop = useCallback(
    (pos: number, elapsedMs: number) => {
      if (
        phaseRef.current !== 'aiming' ||
        encounter === null ||
        aim === null ||
        isHidden(encounter)
      ) {
        return;
      }
      setPhase('animating');
      resolvingRef.current = true;
      const block = findCatchBlock(chosenBlock);
      const result = judgeCatch(
        {
          zoneHit: zoneHitOf(encounter, pos, elapsedMs, aim.zone, rng),
          block,
          rarity: findCreature(encounter.creatureId).rarity,
          hpRatio: 1,
          hasStatus: false,
          forced: forceHold,
        },
        rng,
      );
      setMark(result === 'zone-miss' ? 'miss' : 'hit');
      // 09 R3、R21：接住了才扣捕获块（抓到、挣脱）；没打中、接不住都不扣
      const outcome = attempt(location, result === 'caught', spentBy(result, block.id));
      // 失败时 store 里的遭遇换了（剩余次数减一），页面跟着换
      const latest = gameStore.getState().save.world.locations[location].encounter;
      if (outcome === 'miss' && latest !== null) {
        setEncounter(latest);
      }
      void playOutcome(outcome, encounter, {
        result,
        code: block.code,
        block: block.id,
        missNote: missCost(encounter).note,
      });
    },
    [aim, attempt, chosenBlock, encounter, forceHold, location, playOutcome],
  );

  /** 托盘里换捕获块：记在这个遭遇上（U3）。 */
  const chooseBlock = (block: CatchBlockId) => {
    if (encounter === null) {
      return;
    }
    setBlockPick({ encounterId: encounter.id, block });
  };

  /**
   * 开始打断点（就绪时「捕捉」、战斗托盘里「捕捉」、确认框里选完）：
   * 战斗里按野生方当前体力算判定区（captureZoneWidth），直接捕捉沿用进页面时的判定区。
   */
  const beginAim = () => {
    if (encounter === null || busyRef.current || phaseRef.current !== 'ready') {
      return;
    }
    // 判定区在开始打断点时定（闹钟鸡整点那一分钟的加宽也在这时候算，打的过程中不变）：
    // 战斗按野生方当前体力算，直接捕捉按满血算（directAim）
    const params = captureParams(encounter, gameStore.getState().now);
    const current = battleRef.current;
    // 捕获块越级时断点变小（拼写捕获块每差一级只剩 3 成）：按真身的稀有度算，和按住判定一致
    const zoneScale = blockZoneScale(
      findCatchBlock(chosenBlock),
      findCreature(encounter.creatureId).rarity,
    );
    setAim(
      current === null
        ? directAim(encounter, params, zoneScale)
        : {
            params,
            zone: rollAimZone(
              encounter,
              captureZoneWidth(params.zoneWidth, current) * zoneScale,
              rng,
            ),
            zoneScale,
          },
    );
    setMark(null);
    setPhase('aiming');
  };

  /**
   * 点「捕捉」：选中的没货不能开始（09 R20）；高级块抓低级、又有更便宜够用的有货时先确认（09 R46、R47）。
   */
  const tryBeginAim = () => {
    if (encounter === null || isHidden(encounter)) {
      return;
    }
    if (blockCount(gameStore.getState().save, chosenBlock) <= 0) {
      return;
    }
    const cheaper = cheaperBlock(shownRarity, chosenBlock, countOf);
    const confirmed =
      overOk !== null && overOk.encounterId === encounter.id && overOk.block === chosenBlock;
    if (cheaper !== null && !confirmed) {
      setOverAsk(cheaper.id);
      return;
    }
    beginAim();
  };

  /** 确认框「换成 catch (Z)」：换成更便宜的，直接开始打断点。 */
  const overSwitch = () => {
    if (overAsk !== null) {
      chooseBlock(overAsk);
    }
    setOverAsk(null);
    beginAim();
  };

  /** 确认框「就用这个」：记下来，这个遭遇里这个块不再问。 */
  const overKeep = () => {
    if (encounter !== null) {
      setOverOk({ encounterId: encounter.id, block: chosenBlock });
    }
    setOverAsk(null);
    beginAim();
  };

  /** 主按钮：就绪时「捕捉」开始打断点（U3，不再弹窗）；瞄准时「打断点」。 */
  const handlePrimary = () => {
    if (encounter !== null && isHidden(encounter)) {
      return;
    }
    if (phase === 'ready') {
      tryBeginAim();
      return;
    }
    if (phase === 'aiming') {
      barRef.current?.stop();
    }
  };

  /** 瞄准时「取消」：回到托盘，不扣次数。 */
  const cancelAim = () => {
    if (phaseRef.current === 'aiming' && !busyRef.current) {
      setPhase('ready');
    }
  };

  const confirmRelease = () => {
    resolvingRef.current = true;
    release(location);
    setLeaveOpen(false);
    navigate('/floor');
  };

  /**
   * 「喊同事一起抓」（C6，S33）：服务器开一个 60 秒的求助，挂上以后同步引擎每 3 秒问一次（见 session.coopMine）。
   * 已经有挂着的（比如刷新页面前喊的）时服务器返回 409：取回来显示等待，不算出错。
   */
  const startCoopAction = async () => {
    if (encounter === null || coopStarting || coopWaiting || busyRef.current) {
      return;
    }
    setCoopStarting(true);
    try {
      const view = await apiClient.startCoop({
        encounterId: encounter.id,
        creatureId: encounter.creatureId,
        level: encounter.level,
        shiny: encounter.shiny,
        location,
        traits: encounter.traits,
      });
      sessionStore.setState({ coopMine: view });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'coop_open') {
        toast({ type: 'info', title: '你已经在喊人了' });
        try {
          const listed = await apiClient.coop();
          sessionStore.setState({ coopMine: listed.mine });
        } catch {
          // 取不到就等同步引擎下一次轮询
        }
      } else {
        toast({
          type: 'error',
          title: '没能喊到同事',
          text: error instanceof Error ? error.message : '出错了',
        });
      }
    } finally {
      setCoopStarting(false);
    }
  };

  /**
   * 「离开」按钮、「×」、点遮罩、窄屏的 Esc 走同一套逻辑：演出中不能离开；
   * 遭遇中弹出放走确认，战斗中弹出逃跑确认。
   */
  const requestLeave = () => {
    // TODO(规则待定): 文档没写「喊了人之后离开遭遇」怎么办。这里先不让离开（求助最多 60 秒），免得遭遇放走了、别人帮忙后还是照样得到一只。
    if (coopWaiting) {
      // 按钮已经置灰；「×」、遮罩、Esc 点了没反应时给一句话，免得以为卡住了
      toast({ type: 'info', title: '正在等同事来帮忙，倒数结束前先别走' });
      return;
    }
    if (phase === 'animating' || busyRef.current) {
      return;
    }
    if (mode === 'battle') {
      setFleeOpen(true);
      return;
    }
    setLeaveOpen(true);
  };

  const handleReady = useCallback((scene: Phaser.Scene) => {
    if (scene instanceof EncounterScene) {
      sceneRef.current = scene;
    }
  }, []);

  if (encounter === null || aim === null) {
    return null;
  }

  // 下面的函数只在遭遇存在时使用，定义在 guard 之后，可以直接拿到 encounter 和 aim。

  const creature = findCreature(encounter.creatureId);
  const info = displayInfo(encounter, caughtIds);
  const hidden = isHidden(encounter);
  const name = hidden ? '？？？' : info.name;
  const params = captureParams(encounter, now);
  const place = locations[location].name;
  /** 注释幽灵还没取消注释（主按钮换成「取消注释」）。 */
  const commented = isCommented(encounter);
  /** 弹窗水母第一次打开时的权限请求（回答过就不再弹）。 */
  const popupAsk = isPopupPending(encounter);
  /** 「离开」按钮的文字：Vim 隐士是 :q!。 */
  const leaveText = leaveLabelOf(encounter);
  const sceneData = {
    creatureId: shownCreatureOf(encounter).id,
    location,
    shiny: encounter.shiny,
    displayScale: params.displayScale,
    hidden,
    unknown: info.unknown,
    commented,
  };

  // TODO(规则待定): 战斗中滴答姆可能变身，遭遇显示的精灵会跟着变；战斗结算和出招仍用开战时的快照（battle.wild）。
  /** 战斗中的状态（mode 为 battle 时才有）：引擎返回的 state 和界面上显示的体力。 */
  const view =
    mode === 'battle' && battle !== null && hpView !== null ? { state: battle, hp: hpView } : null;
  /** 界面上在场的我方精灵：换人事件播出时就换，不等回合结束。 */
  const activeFighter = view === null ? null : view.state.player[view.hp.active];

  /**
   * 战斗里野生方的显示名和是否未知，与遭遇页其他地方一致（空指针没抓到时显示 null）。
   * 战斗里的野生方永远是真身（开战时已经揭晓脏读狐），所以这里去掉伪装。
   */
  const wildOf = (creatureId: string) =>
    displayInfo({ ...withoutDisguise(encounter), creatureId }, caughtIds);

  /** 我方个体的发布阶段（B5）：从收藏里查；找不到（野生方）按 alpha。 */
  const stageOf = (uid: string | null): StageId =>
    gameStore.getState().save.collection.find((item) => item.uid === uid)?.stage ?? 'alpha';

  /** 派上场的我方精灵：闪光和阶段从收藏里查。 */
  const playerOf = (uid: string | null, creatureId: string): BattlePlayer => ({
    creatureId,
    shiny: gameStore.getState().save.collection.find((item) => item.uid === uid)?.shiny ?? false,
    stage: stageOf(uid),
    uid: uid ?? undefined,
  });

  /** 调用场景里的演出。场景没准备好或演出出错时跳过，不影响战斗结算。 */
  const perform = async (run: (scene: EncounterScene) => Promise<void>): Promise<void> => {
    const scene = sceneRef.current;
    if (scene === null) {
      return;
    }
    try {
      await run(scene);
    } catch {
      // 演出出错不影响结算
    }
  };

  const updateBattle = (next: BattleState) => {
    battleRef.current = next;
    setBattle(next);
  };

  const busyStart = () => {
    busyRef.current = true;
    setPhase('animating');
  };

  const busyEnd = (next: Phase) => {
    busyRef.current = false;
    setPhase(next);
  };

  /** 注释幽灵：点「取消注释」，遭遇记下来（刷新页面也保持），按钮恢复成「捕捉」「战斗」。 */
  const uncommentAction = () => {
    if (busyRef.current) {
      return;
    }
    uncomment(location);
  };

  /**
   * 弹窗水母的权限请求：「允许」水母跑了，遭遇按 escaped 结束（写事件流水和日志，和机会用完逃跑一样），
   * Toast 后回楼层；「拒绝」（或关掉弹窗）记下已回答，遭遇还在，照常捕捉。
   */
  const answerPopupAction = (allow: boolean) => {
    if (!allow) {
      answerPopup(location, false);
      return;
    }
    const escapedName = displayInfo(encounter, caughtIds).name;
    // 遭遇马上结束：先挡住「这里已经没有动静了」的提示，自己收尾
    resolvingRef.current = true;
    answerPopup(location, true);
    toast({ type: 'warn', title: `${escapedName} 跑了` });
    navigate('/floor');
  };

  /** 「战斗」：用临时队伍开战。遭遇进入战斗、不再按 60 分钟超时（D11），我方第一只先上场。 */
  const startBattleAction = () => {
    if (hidden || busyRef.current) {
      return;
    }
    const team = teamMembers(gameStore.getState().save);
    if (team.length === 0) {
      return;
    }
    // 脏读狐（084）：开战时揭晓，之后按真身显示（战斗日志第一行写「原来是 …」，画面换成真身立绘）
    const unmasked = isDisguised(encounter);
    if (unmasked) {
      revealDisguise(location);
    }
    const latest = gameStore.getState().save.world.locations[location].encounter ?? encounter;
    // 竞态双子（B8）：两只都在（left 为 2）时，另一只进替补席
    const started = startBattle(
      team,
      battleWildSpecs(latest, wildOf(latest.creatureId).name, rng),
      latest.attemptsLeft,
      gameStore.getState().now,
      rng,
    );
    // 上场效果（减速、随机伤害）在开战时结算：先在画面上播出来，播完才能出招
    const { state, events } = openBattle(started, rng);
    beginBattle(location);
    updateBattle(started);
    setHpView(hpViewOf(started));
    setBattleLog([
      ...(unmasked ? [`原来是 ${findCreature(latest.creatureId).name}`] : []),
      `派出了 ${findCreature(team[0].creatureId).name}`,
    ]);
    setMode('battle');
    busyStart();
    const lead = team[0];
    void (async () => {
      if (unmasked) {
        await perform((scene) => scene.switchWild(sceneDataOf(location, latest)));
      }
      await perform((scene) => scene.enterBattle(playerOf(lead.uid, lead.creatureId)));
      if (aliveRef.current) {
        await playEvents(started, state, events);
      }
    })();
  };

  /** 战斗里「捕捉」：打开托盘（U3 A3.4），不占回合。 */
  const startBattleCapture = () => {
    if (battleRef.current === null || busyRef.current || phase !== 'ready') {
      return;
    }
    setBattleTray(true);
  };

  /** 托盘里「捕捉」：按野生方当前体力算判定区（beginAim），开始打断点；高级块抓低级的照样先确认。 */
  const aimInBattle = () => {
    if (battleRef.current === null || busyRef.current || phase !== 'ready') {
      return;
    }
    tryBeginAim();
  };

  /** 托盘的「返回」：回到技能按钮，不占回合。 */
  const backFromCapture = () => {
    if (busyRef.current) {
      return;
    }
    setBattleTray(false);
    setPhase('ready');
  };

  /** 战斗里打断点：判定（zoneHitOf），没中的代价（missCost）交给引擎（free）和 store，再把捕捉交给引擎。 */
  const stopInBattle = (pos: number, elapsedMs: number) => {
    const current = battleRef.current;
    if (
      phaseRef.current !== 'aiming' ||
      busyRef.current ||
      current === null ||
      isHidden(encounter)
    ) {
      return;
    }
    busyStart();
    resolvingRef.current = true;
    const block = findCatchBlock(chosenBlock);
    const wild = current.wild;
    const result = judgeCatch(
      {
        zoneHit: zoneHitOf(encounter, pos, elapsedMs, aim.zone, rng),
        block,
        rarity: findCreature(encounter.creatureId).rarity,
        hpRatio: wild.hp / wild.stats.hp,
        hasStatus: wild.statuses.length > 0,
        forced: forceHold,
      },
      rng,
    );
    const hit = result === 'caught';
    setMark(result === 'zone-miss' ? 'miss' : 'hit');
    // 这一回合结束后回到技能按钮
    setBattleTray(false);
    // 引擎先结算（替补上场、捕捉机会都在它里面定），store 再照结果更新遭遇（B8）。接住了没按住的写「挣脱了」（E23）
    // TODO(规则待定): 战斗里接不住（只有空指针没抓到过时会遇到）也写「挣脱了」；文档 3.3 只写了挣脱。
    const brokeFree = result === 'broke-free' || result === 'too-small';
    // 没中的代价（回滚鼹鼠、Vim 隐士）：免费的没中，引擎里机会不减（free），store 同样算
    const cost = missCost(encounter);
    const { state, events } = resolveTurn(
      current,
      { kind: 'capture', hit, brokeFree, free: cost.attemptsCost === 0 },
      rng,
    );
    battleCapture(location, hit, state, spentBy(result, block.id));
    // 战斗还没结束（没抓到，或竞态双子的替补接着上场）时遭遇还在，不算「已经结束」
    resolvingRef.current = state.result !== null;
    // TODO(规则待定): 战斗里回滚鼹鼠、Vim 隐士没中的那一行替代「捕捉失败」行；文档只写了遭遇里的结果行，战斗的日志沿用同样的说法。
    void playEvents(
      current,
      state,
      events,
      block,
      cost.note === undefined ? undefined : missNoteText(cost.note),
    );
  };

  /** 玩家在战斗里选了一个行动：引擎结算，然后播放返回的事件。 */
  const act = (action: PlayerAction) => {
    const current = battleRef.current;
    if (current === null || busyRef.current || current.result !== null || current.needSwitch) {
      return;
    }
    const { state, events } = resolveTurn(current, action, rng);
    busyStart();
    void playEvents(current, state, events);
  };

  const confirmFlee = () => {
    setFleeOpen(false);
    act({ kind: 'flee' });
  };

  /** 「换人」：打开选人弹窗，演出中不能开。 */
  const openSwitch = () => {
    if (busyRef.current) {
      return;
    }
    setSwitchOpen(true);
  };

  /** 换人弹窗的关闭（「×」、遮罩、Esc）：倒下需要换人时不能关，只能选。 */
  const closeSwitch = () => {
    if (battleRef.current?.needSwitch) {
      return;
    }
    setSwitchOpen(false);
  };

  /** 选中了一只：needSwitch 时用 chooseNext（不占回合），否则是主动换人（占一个回合）。 */
  const pickMember = (index: number) => {
    setSwitchOpen(false);
    const current = battleRef.current;
    if (current === null || busyRef.current) {
      return;
    }
    if (current.needSwitch) {
      const { state, events } = chooseNext(current, index, rng);
      busyStart();
      void playEvents(current, state, events);
      return;
    }
    act({ kind: 'switch', to: index });
  };

  /**
   * 按顺序播出一个回合（或换人、开战）的事件。演出和日志的顺序在 play-events.ts 里（遭遇页和战报回放共用），
   * 这里只补遭遇页自己的部分：替补上场时遭遇换成它（store）、战况里的野生也换成它；播完后更新战斗状态，或者分出结果。
   */
  const playEvents = async (
    before: BattleState,
    next: BattleState,
    events: BattleEvent[],
    /** 这次捕捉用的捕获块（挣脱的日志行、捕捉演出用）；没有捕捉时不传。 */
    captureBlock?: CatchBlockDef,
    /** 这次没中的特殊说法（回滚鼹鼠、Vim 隐士）：替代普通的捕捉失败行；没有时不传。 */
    captureMissLine?: string,
  ): Promise<void> => {
    /** 这一回合里野生方在场的那只：替补上场（wild-switch）之后就是替补，名字和立绘都按它。 */
    let wildNow: Fighter = before.wild;
    const outcome = await playBattleEvents(hpViewOf(before), events, {
      alive: () => aliveRef.current,
      perform: (run) => perform(run),
      captureBlock: captureBlock?.code,
      captureBlockId: captureBlock?.id,
      captureMissLine,
      player: (index) => {
        const member = next.player[index];
        return {
          name: findCreature(member.creatureId).name,
          sprite: playerOf(member.uid, member.creatureId),
        };
      },
      wildName: () => wildOf(wildNow.creatureId).name,
      wildSwitch: () => {
        // 竞态双子（B8）：替补站到野生的位置。遭遇换成它（store 里只剩它一只），战况里的野生也换成它。
        wildNow = next.wild;
        battleWildSwitch(location, next.wild);
        updateBattle({ ...before, wild: next.wild });
        const latest = gameStore.getState().save.world.locations[location].encounter;
        return {
          hp: next.wild.hp,
          sprite: latest === null ? null : sceneDataOf(location, latest),
        };
      },
      reveal: (view, line) => {
        setHpView(view);
        if (line !== null) {
          setBattleLog((prev) => [...prev, line]);
        }
      },
    });
    if (outcome.kind === 'aborted') {
      return;
    }
    if (outcome.kind === 'ended') {
      endBattle(next, outcome.result);
      return;
    }
    updateBattle(next);
    setHpView(hpViewOf(next));
    if (next.needSwitch) {
      // 在场的倒下了还有后备：弹出换人弹窗，选之前不能关
      setSwitchOpen(true);
    }
    busyEnd('ready');
  };

  /** 战斗分出结果：Toast、日志已经在事件里写过；这里结束遭遇，然后回楼层。 */
  const endBattle = (state: BattleState, outcome: BattleResult) => {
    resolvingRef.current = true;
    const wild = wildOf(state.wild.creatureId);
    switch (outcome) {
      case 'win':
        toast({ type: 'success', title: `defeated: ${wild.name}` });
        break;
      case 'caught':
        toast({ type: 'success', title: `caught: ${wild.name}` });
        if (wild.unknown) {
          toast({ type: 'success', title: `原来是 ${findCreature(state.wild.creatureId).name}` });
        }
        break;
      case 'escaped':
        toast({ type: 'warn', title: `${wild.name} 跑了` });
        break;
      case 'lose':
        toast({ type: 'warn', title: `${wild.name} 离开了`, text: '我方全部倒下' });
        break;
      case 'timeout':
        toast({ type: 'info', title: `${wild.name} 离开了`, text: '拖得太久了' });
        break;
      case 'fled':
        break;
    }
    updateBattle(state);
    setHpView(hpViewOf(state));
    // 成长（经验、升级、学技能、进化）在 store 里结算，这里只把结果写进遭遇弹窗的日志
    const reports = finishBattle(location, outcome, state);
    const lines = reports.flatMap((report) =>
      formatGrowth(report, nameOfMember(state, report.uid), stageOf(report.uid)),
    );
    if (lines.length > 0) {
      setBattleLog((prev) => [...prev, ...lines]);
    }
    // 升级、学会技能的也弹提示：回楼层之后还看得到
    for (const report of reports) {
      const notice = growthNotice(report, nameOfMember(state, report.uid), stageOf(report.uid));
      if (notice !== null) {
        toast({ type: 'success', ...notice });
      }
    }
    const evolved = reports.filter((report) => report.evolvedTo !== null);
    if (evolved.length > 0) {
      // 有进化：先弹进化窗口，全部关掉之后才回楼层（见 closeEvolution）
      setEvolutions(evolved);
      return;
    }
    // TODO(规则待定): 只升级、没有进化时没有可以「等弹窗关闭」的窗口，这里仍是 1.2 秒后回楼层，升级的日志行可能来不及看。
    timerRef.current = window.setTimeout(() => {
      if (aliveRef.current) {
        navigate('/floor');
      }
    }, BACK_DELAY_MS);
  };

  /** 进化窗口关掉一个：还有就接着弹下一个，全部关完回楼层。 */
  const closeEvolution = () => {
    const rest = evolutions.slice(1);
    setEvolutions(rest);
    if (rest.length === 0 && aliveRef.current) {
      navigate('/floor');
    }
  };

  /** 正在弹的进化窗口：只看第一个，关掉后下一个顶上来。 */
  const evolving = evolutions[0];
  const evolvingShiny =
    evolving === undefined
      ? false
      : gameStore
          .getState()
          .save.collection.some((item) => item.uid === evolving.uid && item.shiny);
  const evolvingStage: StageId = evolving === undefined ? 'alpha' : stageOf(evolving.uid);

  const activeSkills =
    activeFighter === null ? [] : activeFighter.skills.map((id) => findSkill(id));
  const switchMembers: SwitchMember[] =
    view === null
      ? []
      : view.state.player.map((fighter, index) => ({
          index,
          creatureId: fighter.creatureId,
          level: fighter.level,
          stage: stageOf(fighter.uid),
          hp: view.hp.player[index],
          max: fighter.stats.hp,
          active: index === view.hp.active,
          selectable: index !== view.hp.active && view.hp.player[index] > 0,
        }));

  /**
   * 就绪时显示的判定区：按现在选的捕获块换算（越级的拼写捕获块断点变小）；打断点时 beginAim 会按选中的块重新生成。
   * 缩小时起点不变，不会超出尺子。
   */
  const readyScale = blockZoneScale(
    findCatchBlock(chosenBlock),
    findCreature(encounter.creatureId).rarity,
  );
  const shownZone: Zone =
    phase === 'ready' && readyScale !== aim.zoneScale
      ? {
          ...aim.zone,
          width: Math.min(aim.zone.width * (readyScale / aim.zoneScale), 1 - aim.zone.start),
        }
      : aim.zone;
  /** 打断点条（U3）：直接捕捉和战斗共用；判定区按 aim（战斗里按野生方当前体力算过）。 */
  const bar = (
    <BreakpointBar
      ref={barRef}
      zone={shownZone}
      family={shownCreatureOf(encounter).family}
      oneWayMs={aim.params.oneWayMs}
      running={phase === 'aiming'}
      onStop={view === null ? stop : stopInBattle}
      attemptsLeft={attemptsLeft}
      attemptsTotal={spawnConfig.attempts}
      mark={mark}
      look={barLook(encounter)}
      posOf={(elapsedMs) => barPos(encounter, elapsedMs, aim.params.oneWayMs)}
      bandOn={(elapsedMs) => bandVisible(encounter, elapsedMs)}
      disabled={
        phase === 'animating' ||
        leaveOpen ||
        fleeOpen ||
        switchOpen ||
        supplyOpen ||
        overAsk !== null ||
        popupAsk ||
        hidden
      }
    />
  );

  // TODO(规则待定): 注释幽灵还没取消注释时，捕获块托盘照常可以选块（文档没写托盘要不要藏起来）。
  /** 捕获块托盘（U3）：战斗里按野生方当前体力和状态算按住概率，直接捕捉按满血。 */
  const tray = (
    <CatchTray
      rarity={shownRarity}
      hpRatio={view === null ? 1 : view.state.wild.hp / view.state.wild.stats.hp}
      hasStatus={view !== null && view.state.wild.statuses.length > 0}
      value={chosenBlock}
      onChange={chooseBlock}
      attemptsLeft={attemptsLeft}
      attemptsTotal={spawnConfig.attempts}
      count={countOf}
      disabled={phase === 'animating' || hidden}
      onOpenSupply={() => setSupplyOpen(true)}
    />
  );

  return (
    <>
      <Modal open size="wide" allowBossKey title={place} onClose={requestLeave}>
        <div className={styles.stage}>
          <div className={styles.scene}>
            <PhaserHost
              scene={EncounterScene}
              data={sceneData}
              width={ENCOUNTER_WIDTH}
              height={ENCOUNTER_HEIGHT}
              onReady={handleReady}
            />
          </div>
          <Badge
            encounter={encounter}
            caughtIds={caughtIds}
            hp={view === null ? undefined : { hp: view.hp.wild, max: view.state.wild.stats.hp }}
            family={view === null ? undefined : view.state.wild.family}
            statusTags={
              view === null
                ? undefined
                : [...statusTags(view.state.wild.statuses), ...fieldTags(view.state.field)]
            }
          />
          {view !== null && activeFighter !== null && (
            <FighterBadge
              creatureId={activeFighter.creatureId}
              level={activeFighter.level}
              stage={stageOf(activeFighter.uid)}
              hp={{ hp: view.hp.player[view.hp.active], max: activeFighter.stats.hp }}
              family={activeFighter.family}
              statusTags={[...statusTags(activeFighter.statuses), ...fieldTags(view.state.field)]}
            />
          )}
        </div>

        {view !== null ? (
          <div className={styles.battleWrap}>
            <BattleControls
              capture={phase === 'aiming' ? 'aiming' : battleTray ? 'tray' : null}
              busy={phase === 'animating'}
              skills={activeSkills}
              canSwitch={canSwitch(view.state)}
              banned={bannedSkill(view.state, 'player')}
              tray={tray}
              bar={bar}
              onSkill={(skill) => act({ kind: 'skill', skill })}
              onSwitch={openSwitch}
              onCapture={startBattleCapture}
              onFlee={requestLeave}
              onAim={aimInBattle}
              aimDisabled={noStock}
              onBack={backFromCapture}
              onStop={() => barRef.current?.stop()}
              onCancel={cancelAim}
            />
          </div>
        ) : isCoop ? (
          <div className={styles.coopCtrl}>
            <div className={styles.acts}>
              <Button
                variant="primary"
                disabled={coopWaiting || coopStarting}
                onClick={() => void startCoopAction()}
              >
                {coopHere !== null && coopWaiting ? (
                  <>
                    等同事来帮忙…还剩 <Countdown key={coopHere.id} fromMs={coopHere.expiresInMs} />{' '}
                    秒
                  </>
                ) : (
                  '喊同事一起抓'
                )}
              </Button>
              <Button disabled={phase === 'animating' || coopWaiting} onClick={requestLeave}>
                离开
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.ctrl}>
            <div className={styles.capture}>{phase === 'ready' ? tray : bar}</div>
            <div className={styles.acts}>
              {phase === 'ready' ? (
                <>
                  {commented ? (
                    <Button variant="primary" onClick={uncommentAction}>
                      取消注释
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="primary"
                        disabled={hidden || noStock}
                        onClick={handlePrimary}
                      >
                        捕捉
                      </Button>
                      <Button disabled={hidden || teamSize === 0} onClick={startBattleAction}>
                        战斗
                      </Button>
                    </>
                  )}
                  <Button onClick={requestLeave}>{leaveText}</Button>
                </>
              ) : (
                <>
                  <Button
                    variant="primary"
                    disabled={phase === 'animating' || hidden}
                    onClick={handlePrimary}
                  >
                    打断点
                  </Button>
                  <Button disabled={phase === 'animating'} onClick={cancelAim}>
                    取消
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <div className={cx(styles.log, view !== null && styles.battleLog)}>
          {view !== null ? (
            battleLog
              .slice(-BATTLE_LOG_LINES)
              .map((line, index) => <div key={index}>&gt; {line}</div>)
          ) : (
            <>
              {hidden ? (
                specialHints.heisenbergHidden.map((line) => <div key={line}>&gt; {line}</div>)
              ) : (
                <>
                  <div>&gt; 一只野生的 {name} 出现了</div>
                  {encounterHintsOf(creature.special).map((line) => (
                    <div key={line}>&gt; {line}</div>
                  ))}
                </>
              )}
              {results.map((line, index) => (
                <div key={index}>
                  &gt;{' '}
                  {line.keyword !== undefined && (
                    <span className={line.tone === 'ok' ? styles.ok : styles.bad}>
                      {line.keyword}
                    </span>
                  )}
                  {line.text}
                </div>
              ))}
            </>
          )}
        </div>
      </Modal>

      {/* 弹窗水母（12 文档 2.2）：第一次打开遭遇时的假权限请求；「允许」水母跑了，「拒绝」或关掉都是正常抓 */}
      <Modal
        open={popupAsk}
        onClose={() => answerPopupAction(false)}
        title="tab-sea 想要"
        footer={
          <>
            <Button onClick={() => answerPopupAction(true)}>允许</Button>
            <Button variant="primary" onClick={() => answerPopupAction(false)}>
              拒绝
            </Button>
          </>
        }
      >
        <p>显示通知</p>
      </Modal>

      {overAsk !== null && shownRarity !== null && (
        <Modal
          open
          onClose={() => setOverAsk(null)}
          title={`用 ${findCatchBlock(chosenBlock).short} 抓 ${rarities[shownRarity].label} 级？`}
          footer={
            <>
              <Button onClick={overKeep}>就用这个</Button>
              <Button variant="primary" onClick={overSwitch}>
                换成 {findCatchBlock(overAsk).short}
              </Button>
            </>
          }
        >
          <p>
            {findCatchBlock(overAsk).code}（{findCatchBlock(overAsk).name}
            ）就够用了，高级的留着抓更难的。
            {overCut !== null && `用太高级的范围太宽，还更容易挣脱（按住概率 ${overCut}）。`}
          </p>
        </Modal>
      )}

      <Modal
        open={supplyOpen}
        size="wide"
        title="领用处"
        onClose={() => setSupplyOpen(false)}
        footer={<Button onClick={() => setSupplyOpen(false)}>回去接着抓</Button>}
      >
        <SupplyPage />
      </Modal>

      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title={`放走这只${name}？`}
        footer={
          <>
            <Button onClick={() => setLeaveOpen(false)}>再想想</Button>
            <Button variant="primary" onClick={confirmRelease}>
              放走
            </Button>
          </>
        }
      >
        <p>放走后这次遭遇就结束了，{place}会重新开始刷新倒计时。</p>
      </Modal>

      <Modal
        open={fleeOpen}
        onClose={() => setFleeOpen(false)}
        title="逃跑？"
        footer={
          <>
            <Button onClick={() => setFleeOpen(false)}>再想想</Button>
            <Button variant="primary" onClick={confirmFlee}>
              逃跑
            </Button>
          </>
        }
      >
        <p>逃跑后这次遭遇就结束了，{place}会重新开始刷新倒计时。</p>
      </Modal>

      <SwitchDialog
        open={switchOpen}
        members={switchMembers}
        onClose={closeSwitch}
        onPick={pickMember}
      />
      {evolving !== undefined && evolving.evolvedFrom !== null && evolving.evolvedTo !== null && (
        <EvolutionDialog
          from={evolving.evolvedFrom}
          to={evolving.evolvedTo}
          shiny={evolvingShiny}
          stage={evolvingStage}
          onClose={closeEvolution}
        />
      )}
    </>
  );
}
