import { useCallback, useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import { judge, rollZone, type AttemptOutcome, type Zone } from '../../core/capture';
import {
  captureParams,
  displayInfo,
  hitZone,
  isHidden,
  type CaptureParams,
} from '../../core/specials';
import { findCreature } from '../../core/spawn';
import type { Encounter } from '../../core/world';
import { locations } from '../../data/locations';
import { spawnConfig } from '../../data/spawn-config';
import type { LocationId } from '../../data/types';
import { PhaserHost } from '../../game/PhaserHost';
import {
  EncounterScene,
  ENCOUNTER_HEIGHT,
  ENCOUNTER_WIDTH,
} from '../../game/scenes/EncounterScene';
import { gameStore, rng, useGame } from '../../state/game-store';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { Ruler, type RulerHandle } from '../components/Ruler';
import { useToast } from '../components/toast/useToast';
import { navigate } from '../router';
import { familyColor } from '../theme';
import styles from './EncounterPage.module.css';

export interface EncounterPageProps {
  location: LocationId;
}

/** 页面内的小状态机：就绪、瞄准、演出中。 */
type Phase = 'ready' | 'aiming' | 'animating';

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

/**
 * 遭遇弹窗（样张 2）：盖在楼层上面的宽弹窗，里面是画面、工牌、直尺时机条、操作按钮和日志行。
 * 「×」、点遮罩、窄屏的 Esc 和「离开」都走 requestLeave（电脑端 Esc 是老板键）；关掉弹窗时 Phaser 画布随页面一起卸载。
 * 进入页面时取一份遭遇，失败后跟着 store 换成最新的（剩余次数、判定参数都用新的）；
 * 演出期间 store 里的遭遇已经结束时，仍保留最后一次的值显示。
 */
export function EncounterPage({ location }: EncounterPageProps) {
  const liveEncounter = useGame((s) => s.save.world.locations[location].encounter);
  const now = useGame((s) => s.now);
  const caughtIds = useGame((s) => s.save.dex.caught);
  const attempt = useGame((s) => s.attempt);
  const release = useGame((s) => s.release);
  const markSeen = useGame((s) => s.markSeen);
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
  const [result, setResult] = useState<ResultLine | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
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
  /** 自己正在处理这次遭遇（尝试或放走），此时 store 里遭遇结束不算「没动静了」。 */
  const resolvingRef = useRef(false);
  const redirectedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // 离开页面后不再 setState、不再把用户拉回楼层；Toast 是全局的，可以照常弹
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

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

  // 滴答姆阶段变化或变身：按新参数重新生成一轮判定区，页面切回 ready
  useEffect(() => {
    if (stageKey === null || encounter === null) {
      return;
    }
    const previous = stageKeyRef.current;
    stageKeyRef.current = stageKey;
    if (previous === null || previous === stageKey) {
      return;
    }
    if (phaseRef.current === 'animating') {
      return;
    }
    beginReady(encounter);
  }, [stageKey, encounter, beginReady]);

  // 画布里的精灵跟着遭遇一起变：尺寸缓动、变身换图、现身入场、空指针虚线圆。
  // 遭遇已经结束时（抓到 / 逃跑 / 放走）不再改画布，免得演出中途被换掉。
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null || encounter === null || liveEncounter === null) {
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
  }, [encounter, liveEncounter, liveDisplayScale, liveHidden, liveUnknown, location]);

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
        setResult({ tone: 'ok', keyword: 'caught:', text: ` ${name}` });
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
        setResult({ tone: 'bad', keyword: 'escaped:', text: ` ${name}` });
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
      setResult({ tone: 'plain', text: `捕捉失败，还剩 ${latest.attemptsLeft} 次机会` });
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

  /** 「离开」按钮、「×」、点遮罩、窄屏的 Esc 走同一套逻辑：演出中不能离开，其余情况弹出放走确认。 */
  const requestLeave = () => {
    if (phase === 'animating') {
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
          <Badge encounter={encounter} caughtIds={caughtIds} />
        </div>

        <div className={styles.ctrl}>
          <div>
            <Ruler
              ref={rulerRef}
              zone={aim.zone}
              color={familyColor[creature.family]}
              oneWayMs={aim.params.oneWayMs}
              running={phase === 'aiming'}
              onStop={stop}
              attemptsLeft={attemptsLeft}
              attemptsTotal={spawnConfig.attempts}
              disabled={phase === 'animating' || leaveOpen || hidden}
            />
          </div>
          <div className={styles.acts}>
            <Button
              variant="primary"
              disabled={phase === 'animating' || hidden}
              onClick={handlePrimary}
            >
              {phase === 'aiming' ? '停笔' : '捕捉'}
            </Button>
            <Button disabled={phase === 'animating'} onClick={requestLeave}>
              离开
            </Button>
          </div>
        </div>

        <div className={styles.log}>
          {hidden ? (
            <div>&gt; 它好像在你看着的时候不会出现……</div>
          ) : (
            <div>&gt; 一只野生的 {name} 出现了</div>
          )}
          {result !== null && (
            <div>
              &gt;{' '}
              {result.keyword !== undefined && (
                <span className={result.tone === 'ok' ? styles.ok : styles.bad}>
                  {result.keyword}
                </span>
              )}
              {result.text}
            </div>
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
    </>
  );
}
