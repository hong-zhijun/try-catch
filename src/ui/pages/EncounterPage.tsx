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
import { judge, rollZone, type AttemptOutcome, type Zone } from '../../core/capture';
import {
  captureParams,
  displayInfo,
  hitZone,
  isHidden,
  type CaptureParams,
} from '../../core/specials';
import type { GrowthReport } from '../../core/growth';
import { findCreature } from '../../core/spawn';
import { findSkill } from '../../core/stats';
import { battleWildSpecs } from '../../core/twins';
import type { Encounter } from '../../core/world';
import { locations } from '../../data/locations';
import { spawnConfig } from '../../data/spawn-config';
import { scheduleLabels } from '../../data/traits';
import type { LocationId, StageId } from '../../data/types';
import { PhaserHost } from '../../game/PhaserHost';
import {
  EncounterScene,
  ENCOUNTER_HEIGHT,
  ENCOUNTER_WIDTH,
  type BattlePlayer,
  type EncounterSceneData,
} from '../../game/scenes/EncounterScene';
import { gameStore, rng, useGame } from '../../state/game-store';
import { teamMembers } from '../../state/team';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { FighterBadge } from '../components/FighterBadge';
import { Modal } from '../components/Modal';
import { Ruler, type RulerHandle } from '../components/Ruler';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { navigate } from '../router';
import { familyColor } from '../theme';
import { BattleControls } from './encounter/BattleControls';
import { formatBattleEvent, formatGrowth, type BattleNames } from './encounter/battle-log';
import {
  canSwitch,
  fieldTags,
  hpAfterEvent,
  hpViewOf,
  statusTags,
  type HpView,
} from './encounter/battle-view';
import { EvolutionDialog } from './encounter/EvolutionDialog';
import { SwitchDialog, type SwitchMember } from './encounter/SwitchDialog';
import styles from './EncounterPage.module.css';

/** 战斗开始时这只我方精灵的显示名（结算时进化还没发生，名字是战斗里的那个形态）。 */
function nameOfMember(state: BattleState, uid: string): string {
  const fighter = state.player.find((member) => member.uid === uid);
  return fighter === undefined ? '' : findCreature(fighter.creatureId).name;
}

/** 画布里精灵的数据：按遭遇当前的精灵、闪光和显示缩放（竞态双子只剩一只时缩小）算。 */
function sceneDataOf(location: LocationId, target: Encounter): EncounterSceneData {
  const state = gameStore.getState();
  return {
    creatureId: target.creatureId,
    location,
    shiny: target.shiny,
    displayScale: captureParams(target, state.now).displayScale,
    hidden: isHidden(target),
    unknown: displayInfo(target, state.save.dex.caught).unknown,
  };
}

export interface EncounterPageProps {
  location: LocationId;
}

/** 页面内的小状态机：就绪、瞄准、演出中。战斗里 ready 是选技能，aiming 是捕捉时机条。 */
type Phase = 'ready' | 'aiming' | 'animating';

/** 弹窗里是遭遇（直接捕捉、离开）还是战斗。 */
type Mode = 'encounter' | 'battle';

interface AimState {
  params: CaptureParams;
  zone: Zone;
}

interface ResultLine {
  tone: 'ok' | 'bad' | 'plain';
  keyword?: string;
  text: string;
}

/** 抓到后停留多久再回楼层。 */
const BACK_DELAY_MS = 1200;
/** 战斗日志只显示最近几行，最新的在最下面。 */
const BATTLE_LOG_LINES = 6;

/**
 * 遭遇弹窗（样张 2）：盖在楼层上面的宽弹窗，里面是画面、工牌、直尺时机条、操作按钮和日志行。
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
  const attempt = useGame((s) => s.attempt);
  const battleCapture = useGame((s) => s.battleCapture);
  const battleWildSwitch = useGame((s) => s.battleWildSwitch);
  const release = useGame((s) => s.release);
  const markSeen = useGame((s) => s.markSeen);
  const beginBattle = useGame((s) => s.beginBattle);
  const finishBattle = useGame((s) => s.finishBattle);
  const cancelBattle = useGame((s) => s.cancelBattle);
  const toast = useToast();

  const [encounter, setEncounter] = useState(liveEncounter);
  const [aim, setAim] = useState<AimState | null>(() => {
    if (encounter === null) {
      return null;
    }
    const params = captureParams(encounter, gameStore.getState().now);
    return { params, zone: rollZone(params.zoneWidth, rng) };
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
  /** 这场战斗里进化的个体，依次弹进化窗口；全部关掉后回楼层。 */
  const [evolutions, setEvolutions] = useState<GrowthReport[]>([]);
  /** 剩余次数只保留一份：永远取最新一次读到的遭遇。 */
  const attemptsLeft = encounter?.attemptsLeft ?? 0;

  /** 当前遭遇的捕捉参数。now 每次都从 store 取，滴答姆留在页面上也会跟着长。 */
  const liveParams = encounter === null ? null : captureParams(encounter, now);
  const liveInfo = encounter === null ? null : displayInfo(encounter, caughtIds);
  const liveHidden = encounter === null ? false : isHidden(encounter);
  const liveDisplayScale = liveParams?.displayScale ?? 1;
  const liveUnknown = liveInfo?.unknown ?? false;
  /** 阶段 / 变身会改变这组参数，变了就重新生成一轮判定区。 */
  const stageKey =
    encounter === null || liveParams === null
      ? null
      : `${encounter.creatureId}|${liveParams.zoneWidth}|${liveParams.displayScale}`;
  const stageKeyRef = useRef<string | null>(null);

  const sceneRef = useRef<EncounterScene | null>(null);
  const rulerRef = useRef<RulerHandle>(null);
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
    navigate('/');
  }, [liveEncounter, toast]);

  // 精灵真正显示出来（名字不是未知、也没有隐身）时，记入图鉴「遇到」
  useEffect(() => {
    if (liveEncounter === null) {
      return;
    }
    if (displayInfo(liveEncounter, caughtIds).unknown || isHidden(liveEncounter)) {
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

  /** 回到 ready：用最新一次遭遇重取捕捉参数，并生成新的显示判定区。 */
  const beginReady = useCallback((latest: Encounter) => {
    const next = captureParams(latest, gameStore.getState().now);
    setAim({ params: next, zone: rollZone(next.zoneWidth, rng) });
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
      creatureId: encounter.creatureId,
      location,
      shiny: encounter.shiny,
      displayScale: liveDisplayScale,
      hidden: liveHidden,
      unknown: liveUnknown,
    });
  }, [encounter, liveEncounter, liveDisplayScale, liveHidden, liveUnknown, location, mode]);

  /** 演出结束后的收尾：成功、失败、逃跑。 */
  const playOutcome = useCallback(
    async (outcome: AttemptOutcome, attempted: Encounter) => {
      const info = displayInfo(attempted, caughtIds);
      const name = info.name;
      const scene = sceneRef.current;
      if (scene) {
        try {
          await scene.playCapture(outcome === 'caught', name);
        } catch {
          // 演出出错不影响结果，继续收尾
        }
      }

      if (outcome === 'caught') {
        toast({ type: 'success', title: `caught: ${name}` });
        if (info.unknown) {
          // 空指针抓到之后才揭晓真名，再补一条成功提示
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
          setResults([
            { tone: 'ok', keyword: 'caught:', text: ` ${name}` },
            {
              tone: 'plain',
              text: `另一只还在，看起来${scheduleLabels[remaining.traits.schedule]}`,
            },
          ]);
          resolvingRef.current = false;
          setEncounter(remaining);
          beginReady(remaining);
          return;
        }
        setResults([{ tone: 'ok', keyword: 'caught:', text: ` ${name}` }]);
        timerRef.current = window.setTimeout(() => {
          if (aliveRef.current) {
            navigate('/');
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
        navigate('/');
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
        navigate('/');
        return;
      }
      setResults([{ tone: 'plain', text: `捕捉失败，还剩 ${latest.attemptsLeft} 次机会` }]);
      // 这次尝试结束，遭遇还在，重新开始瞄准
      resolvingRef.current = false;
      setEncounter(latest);
      beginReady(latest);
    },
    [beginReady, caughtIds, toast],
  );

  /** 停笔：显示判定区经 hitZone 得到实际判定区，判定后交给 store。 */
  const stop = useCallback(
    (pos: number) => {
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
      const hit = judge(pos, hitZone(aim.zone, encounter));
      const outcome = attempt(location, hit);
      // 失败时 store 里的遭遇换了（剩余次数减一），页面跟着换
      const latest = gameStore.getState().save.world.locations[location].encounter;
      if (outcome === 'miss' && latest !== null) {
        setEncounter(latest);
      }
      void playOutcome(outcome, encounter);
    },
    [aim, attempt, encounter, location, playOutcome],
  );

  const handlePrimary = () => {
    if (encounter !== null && isHidden(encounter)) {
      return;
    }
    if (phase === 'ready') {
      setPhase('aiming');
      return;
    }
    if (phase === 'aiming') {
      rulerRef.current?.stop();
    }
  };

  const confirmRelease = () => {
    resolvingRef.current = true;
    release(location);
    setLeaveOpen(false);
    navigate('/');
  };

  /**
   * 「离开」按钮、「×」、点遮罩、窄屏的 Esc 走同一套逻辑：演出中不能离开；
   * 遭遇中弹出放走确认，战斗中弹出逃跑确认。
   */
  const requestLeave = () => {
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
  const sceneData = {
    creatureId: encounter.creatureId,
    location,
    shiny: encounter.shiny,
    displayScale: params.displayScale,
    hidden,
    unknown: info.unknown,
  };

  // TODO(规则待定): 战斗中滴答姆可能变身，遭遇显示的精灵会跟着变；战斗结算和出招仍用开战时的快照（battle.wild）。
  /** 战斗中的状态（mode 为 battle 时才有）：引擎返回的 state 和界面上显示的体力。 */
  const view =
    mode === 'battle' && battle !== null && hpView !== null ? { state: battle, hp: hpView } : null;
  /** 界面上在场的我方精灵：换人事件播出时就换，不等回合结束。 */
  const activeFighter = view === null ? null : view.state.player[view.hp.active];

  /** 野生方的显示名和是否未知，与遭遇页其他地方一致（空指针没抓到时显示 null）。 */
  const wildOf = (creatureId: string) => displayInfo({ ...encounter, creatureId }, caughtIds);

  /** 我方个体的发布阶段（B5）：从收藏里查；找不到（野生方）按 alpha。 */
  const stageOf = (uid: string | null): StageId =>
    gameStore.getState().save.collection.find((item) => item.uid === uid)?.stage ?? 'alpha';

  /** 派上场的我方精灵：闪光和阶段从收藏里查。 */
  const playerOf = (uid: string | null, creatureId: string): BattlePlayer => ({
    creatureId,
    shiny: gameStore.getState().save.collection.find((item) => item.uid === uid)?.shiny ?? false,
    stage: stageOf(uid),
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

  /** 「战斗」：用临时队伍开战。遭遇进入战斗、不再按 60 分钟超时（D11），我方第一只先上场。 */
  const startBattleAction = () => {
    if (hidden || busyRef.current) {
      return;
    }
    const team = teamMembers(gameStore.getState().save);
    if (team.length === 0) {
      return;
    }
    // 竞态双子（B8）：两只都在（left 为 2）时，另一只进替补席
    const started = startBattle(
      team,
      battleWildSpecs(encounter, wildOf(encounter.creatureId).name, rng),
      encounter.attemptsLeft,
      gameStore.getState().now,
      rng,
    );
    // 上场效果（减速、随机伤害）在开战时结算：先在画面上播出来，播完才能出招
    const { state, events } = openBattle(started, rng);
    beginBattle(location);
    updateBattle(started);
    setHpView(hpViewOf(started));
    setBattleLog([`派出了 ${findCreature(team[0].creatureId).name}`]);
    setMode('battle');
    busyStart();
    const lead = team[0];
    void (async () => {
      await perform((scene) => scene.enterBattle(playerOf(lead.uid, lead.creatureId)));
      if (aliveRef.current) {
        await playEvents(started, state, events);
      }
    })();
  };

  /** 战斗里「捕捉」：判定区宽度按野生方剩余体力放宽（captureZoneWidth），然后进入时机条。 */
  const startBattleCapture = () => {
    const current = battleRef.current;
    if (current === null || busyRef.current || phase !== 'ready') {
      return;
    }
    const next = captureParams(encounter, gameStore.getState().now);
    setAim({ params: next, zone: rollZone(captureZoneWidth(next.zoneWidth, current), rng) });
    setPhase('aiming');
  };

  /** 战斗里「返回」：回到技能按钮，不占回合。 */
  const backFromCapture = () => {
    if (busyRef.current) {
      return;
    }
    setPhase('ready');
  };

  /** 战斗里停笔：判定（区域经 hitZone 放到实际判定区），交给 store 结算尝试，再把捕捉交给引擎。 */
  const stopInBattle = (pos: number) => {
    const current = battleRef.current;
    if (phaseRef.current !== 'aiming' || busyRef.current || current === null || isHidden(encounter)) {
      return;
    }
    busyStart();
    resolvingRef.current = true;
    const hit = judge(pos, hitZone(aim.zone, encounter));
    // 引擎先结算（替补上场、捕捉机会都在它里面定），store 再照结果更新遭遇（B8）
    const { state, events } = resolveTurn(current, { kind: 'capture', hit }, rng);
    battleCapture(location, hit, state);
    // 战斗还没结束（没抓到，或竞态双子的替补接着上场）时遭遇还在，不算「已经结束」
    resolvingRef.current = state.result !== null;
    void playEvents(current, state, events);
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

  /** 按顺序播出一个回合（或换人）的事件：每个事件演完再播下一个，同时写日志、逐步改显示的体力。 */
  const playEvents = async (
    before: BattleState,
    next: BattleState,
    events: BattleEvent[],
  ): Promise<void> => {
    let shown = hpViewOf(before);
    /** 这一回合里野生方在场的那只：替补上场（wild-switch）之后就是替补，名字和立绘都按它。 */
    let wildNow: Fighter = before.wild;
    for (const event of events) {
      if (!aliveRef.current) {
        return;
      }
      if (event.type === 'wild-switch') {
        // 竞态双子（B8）：替补站到野生的位置。遭遇换成它（store 里只剩它一只），战况里的野生也换成它。
        wildNow = next.wild;
        battleWildSwitch(location, next.wild);
        updateBattle({ ...before, wild: next.wild });
      }
      const after =
        event.type === 'wild-switch'
          ? { ...hpAfterEvent(shown, event), wild: next.wild.hp }
          : hpAfterEvent(shown, event);
      shown = after;
      const names: BattleNames = {
        player: findCreature(next.player[after.active].creatureId).name,
        wild: wildOf(wildNow.creatureId).name,
      };
      const line = formatBattleEvent(event, names);
      // 出招的体力和日志在冲刺落地时才变（onImpact）；其他事件立刻生效
      let revealed = false;
      const reveal = () => {
        if (revealed) {
          return;
        }
        revealed = true;
        setHpView(after);
        if (line !== null) {
          setBattleLog((prev) => [...prev, line]);
        }
      };
      if (event.type !== 'move') {
        reveal();
      }
      switch (event.type) {
        case 'switch': {
          const member = next.player[event.to];
          await perform((scene) => scene.switchPlayer(playerOf(member.uid, member.creatureId)));
          break;
        }
        case 'move':
          await perform((scene) =>
            scene.playMove(
              event.side,
              {
                skill: event.skill,
                hit: event.hit,
                damage: event.damage,
                crit: event.crit,
                healed: event.healed,
              },
              reveal,
            ),
          );
          // 没有场景（或演出出错）时也要把体力和日志补上
          reveal();
          break;
        case 'faint':
          await perform((scene) => scene.playFaint(event.side));
          break;
        case 'effect':
          // 有数字的效果在该侧飘数字并闪白；只有文字的只写日志（reveal 已经写过）
          if (event.damage !== undefined || event.healed !== undefined) {
            await perform((scene) =>
              scene.playEffect(event.side, { damage: event.damage, healed: event.healed }),
            );
          }
          break;
        case 'capture': {
          const captured = names.wild;
          await perform((scene) => scene.playCapture(event.hit, captured));
          break;
        }
        case 'wild-switch': {
          // 替补入场：store 已经换成它了（上面），画布里旧的淡出，新的入场
          const latest = gameStore.getState().save.world.locations[location].encounter;
          if (latest !== null) {
            await perform((scene) => scene.switchWild(sceneDataOf(location, latest)));
          }
          break;
        }
        case 'end':
          endBattle(next, event.result);
          return;
      }
    }
    if (!aliveRef.current) {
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
    const evolved = reports.filter((report) => report.evolvedTo !== null);
    if (evolved.length > 0) {
      // 有进化：先弹进化窗口，全部关掉之后才回楼层（见 closeEvolution）
      setEvolutions(evolved);
      return;
    }
    // TODO(规则待定): 只升级、没有进化时没有可以「等弹窗关闭」的窗口，这里仍是 1.2 秒后回楼层，升级的日志行可能来不及看。
    timerRef.current = window.setTimeout(() => {
      if (aliveRef.current) {
        navigate('/');
      }
    }, BACK_DELAY_MS);
  };

  /** 进化窗口关掉一个：还有就接着弹下一个，全部关完回楼层。 */
  const closeEvolution = () => {
    const rest = evolutions.slice(1);
    setEvolutions(rest);
    if (rest.length === 0 && aliveRef.current) {
      navigate('/');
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

  const activeSkills = activeFighter === null ? [] : activeFighter.skills.map((id) => findSkill(id));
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

  const ruler = (
    <Ruler
      ref={rulerRef}
      zone={aim.zone}
      color={familyColor[creature.family]}
      oneWayMs={aim.params.oneWayMs}
      running={phase === 'aiming'}
      onStop={view === null ? stop : stopInBattle}
      attemptsLeft={attemptsLeft}
      attemptsTotal={spawnConfig.attempts}
      disabled={phase === 'animating' || leaveOpen || fleeOpen || switchOpen || hidden}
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
              view === null ? undefined : [...statusTags(view.state.wild.statuses), ...fieldTags(view.state.field)]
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
          <BattleControls
            aiming={phase === 'aiming'}
            busy={phase === 'animating'}
            skills={activeSkills}
            canSwitch={canSwitch(view.state)}
            banned={bannedSkill(view.state, 'player')}
            ruler={ruler}
            onSkill={(skill) => act({ kind: 'skill', skill })}
            onSwitch={openSwitch}
            onCapture={startBattleCapture}
            onFlee={requestLeave}
            onStop={() => rulerRef.current?.stop()}
            onBack={backFromCapture}
          />
        ) : (
          <div className={styles.ctrl}>
            <div>{ruler}</div>
            <div className={styles.acts}>
              <Button
                variant="primary"
                disabled={phase === 'animating' || hidden}
                onClick={handlePrimary}
              >
                {phase === 'aiming' ? '停笔' : '捕捉'}
              </Button>
              <Button
                disabled={phase === 'animating' || hidden || teamSize === 0}
                onClick={startBattleAction}
              >
                战斗
              </Button>
              <Button disabled={phase === 'animating'} onClick={requestLeave}>
                离开
              </Button>
            </div>
          </div>
        )}

        <div className={cx(styles.log, view !== null && styles.battleLog)}>
          {view !== null ? (
            battleLog.slice(-BATTLE_LOG_LINES).map((line, index) => (
              <div key={index}>&gt; {line}</div>
            ))
          ) : (
            <>
              {hidden ? (
                <div>&gt; 它好像在你看着的时候不会出现……</div>
              ) : (
                <div>&gt; 一只野生的 {name} 出现了</div>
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
