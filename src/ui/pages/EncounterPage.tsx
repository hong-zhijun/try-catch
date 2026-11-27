import { useCallback, useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import {
  judge,
  rollZone,
  type AttemptOutcome,
  type Zone,
} from '../../core/capture';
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
 * 遭遇页（样张 2）：画面、工牌、直尺时机条、操作按钮和日志行。
 * 进入页面时取一份遭遇，失败后跟着 store 换成最新的（剩余次数、判定参数都用新的）；
 * 演出期间 store 里的遭遇已经结束时，仍保留最后一次的值显示。
 */
export function EncounterPage({ location }: EncounterPageProps) {
  const liveEncounter = useGame((s) => s.save.world.locations[location].encounter);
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
    if (displayInfo(liveEncounter).unknown || isHidden(liveEncounter)) {
      return;
    }
    markSeen(liveEncounter.creatureId);
  }, [liveEncounter, markSeen]);

  /** 回到 ready：用最新一次遭遇重取捕捉参数，并生成新的显示判定区。 */
  const beginReady = useCallback((latest: Encounter) => {
    const next = captureParams(latest, gameStore.getState().now);
    setAim({ params: next, zone: rollZone(next.zoneWidth, rng) });
    setPhase('ready');
  }, []);

  /** 演出结束后的收尾：成功、失败、逃跑。latest 是这次尝试之后 store 里的遭遇。 */
  const playOutcome = useCallback(
    async (outcome: AttemptOutcome, name: string, latest: Encounter | null) => {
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
      // 失败：次数和日志都用最新遭遇，别用进入页面时的那一份
      if (!aliveRef.current) {
        return;
      }
      if (latest === null) {
        // 瞄准期间遭遇被 tick 收走了：按「没有动静」收尾，别把页面卡在演出中
        toast({ type: 'info', title: '这里已经没有动静了' });
        navigate('/');
        return;
      }
      setResult({ tone: 'plain', text: `捕捉失败，还剩 ${latest.attemptsLeft} 次机会` });
      // 这次尝试结束，遭遇还在，重新开始瞄准
      resolvingRef.current = false;
      beginReady(latest);
    },
    [beginReady, toast],
  );

  /** 停笔：显示判定区经 hitZone 得到实际判定区，判定后交给 store。 */
  const stop = useCallback(
    (pos: number) => {
      if (phaseRef.current !== 'aiming' || encounter === null || aim === null) {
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
      void playOutcome(outcome, displayInfo(encounter).name, latest);
    },
    [aim, attempt, encounter, location, playOutcome],
  );

  const handlePrimary = () => {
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

  const handleReady = useCallback((scene: Phaser.Scene) => {
    if (scene instanceof EncounterScene) {
      sceneRef.current = scene;
    }
  }, []);

  if (encounter === null || aim === null) {
    return null;
  }

  const creature = findCreature(encounter.creatureId);
  const name = displayInfo(encounter).name;
  const place = locations[location].name;
  const sceneData = {
    creatureId: encounter.creatureId,
    location,
    shiny: encounter.shiny,
    displayScale: aim.params.displayScale,
    hidden: isHidden(encounter),
  };

  return (
    <section>
      <div className={styles.head}>
        <a className={styles.back} href="#/">
          ← 返回楼层
        </a>
        <span className="hand">{place}</span>
      </div>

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
        <Badge encounter={encounter} />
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
            disabled={phase === 'animating' || leaveOpen}
          />
        </div>
        <div className={styles.acts}>
          <Button variant="primary" disabled={phase === 'animating'} onClick={handlePrimary}>
            {phase === 'aiming' ? '停笔' : '捕捉'}
          </Button>
          <Button disabled={phase === 'animating'} onClick={() => setLeaveOpen(true)}>
            离开
          </Button>
        </div>
      </div>

      <div className={styles.log}>
        <div>&gt; 一只野生的 {name} 出现了</div>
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
    </section>
  );
}
