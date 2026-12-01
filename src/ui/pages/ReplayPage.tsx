import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type Phaser from 'phaser';
import { versionOf } from '../../core/individual';
import type { PvpFighterView, PvpRecord } from '../../core/pvp';
import { findCreature } from '../../core/spawn';
import { pvpConfig } from '../../data/pvp-config';
import { PhaserHost } from '../../game/PhaserHost';
import {
  EncounterScene,
  ENCOUNTER_HEIGHT,
  ENCOUNTER_WIDTH,
  type BattlePlayer,
  type EncounterSceneData,
} from '../../game/scenes/EncounterScene';
import { apiClient } from '../../net/services';
import type { BattleDetail } from '../../shared/api';
import { sessionStore, useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { HpBar } from '../components/HpBar';
import { Modal } from '../components/Modal';
import { ResultStamp } from '../components/ResultStamp';
import { cx } from '../cx';
import { navigate } from '../router';
import { viewResult } from './battle-result';
import { playBattleEvents, type PlaybackHooks } from './encounter/play-events';
import { replayFinal, replayStart, type ReplayFrame } from './encounter/replay-frame';
import styles from './ReplayPage.module.css';

export interface ReplayPageProps {
  /** 战报编号（#/battle/123 里的 123）。 */
  id: number;
  /** 关掉以后回到哪一页：从收件箱点开回收件箱，从同事页挑战回同事页。 */
  backTo: '/inbox' | '/colleagues';
}

/** 日志收起时只显示最近几行（和遭遇页的战斗日志一样），最新的在最下面。 */
const LOG_LINES = 6;

/**
 * 战报回放（C3，4.5）：盖在收件箱上面的公共弹窗（wide）。取到战报后交给 ReplayDialog 播放，
 * 播完盖结果章（胜 / 负 / 平，从看的人的角度）。打开时如果我是防守方且没看过，标为已看，并把未读数减一。
 */
export function ReplayPage({ id, backTo }: ReplayPageProps) {
  const me = useSession((s) => s.user);
  const [battle, setBattle] = useState<BattleDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const markedRef = useRef(false);

  // 取战报详情
  useEffect(() => {
    let cancelled = false;
    apiClient.battle(id).then(
      (detail) => {
        if (!cancelled) setBattle(detail);
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  // 打开时：我是防守方且还没看过，就标为已看，未读数减一（S21）
  useEffect(() => {
    if (battle === null || me === null || markedRef.current) return;
    markedRef.current = true;
    if (battle.defender.id === me.id && battle.unread) {
      sessionStore.setState((state) => ({ unreadBattles: Math.max(0, state.unreadBattles - 1) }));
      apiClient.markBattleSeen(battle.id).catch(() => {
        // 没标上的话，下次轮询会按服务器的数字纠正
      });
    }
  }, [battle, me]);

  const close = () => navigate(backTo);

  if (loadError !== null) {
    return (
      <Modal open size="wide" title="战报" onClose={close}>
        <p className={styles.notice}>{loadError}</p>
      </Modal>
    );
  }
  if (battle === null) {
    return (
      <Modal open size="wide" title="战报" onClose={close}>
        <p className={styles.notice}>正在读取战报…</p>
      </Modal>
    );
  }

  return (
    <ReplayDialog
      record={battle.record}
      title={`${battle.attacker.name} 挑战了 ${battle.defender.name}`}
      attackerOwner={battle.attacker.name}
      defenderOwner={battle.defender.name}
      stamp={<ResultStamp result={viewResult(battle, me?.id ?? -1)} size="big" />}
      onClose={close}
    />
  );
}

export interface ReplayDialogProps {
  /** 要播的回放记录（异步 PvP 的战报、线上事故的出战都是这个格式）。 */
  record: PvpRecord;
  /** 弹窗标题。 */
  title: string;
  /** 两边工牌上写的「谁的」：挑战方（左下）和防守方（右上）。 */
  attackerOwner: string;
  defenderOwner: string;
  /** 播完盖在画面上的章。 */
  stamp: ReactNode;
  onClose: () => void;
}

/**
 * 回放弹窗（wide）：照片画框里是 Phaser 画布（和遭遇页一样的场景），挑战方在左下，防守方在右上，不管谁在看。
 * 按 record.steps 逐个事件播放，每个事件的演出和日志用 play-events.ts 的共用函数。
 * 「跳过」直接显示最终画面和完整日志，「重播」从头来。播完盖 stamp。
 */
export function ReplayDialog({
  record,
  title,
  attackerOwner,
  defenderOwner,
  stamp,
  onClose,
}: ReplayDialogProps) {
  /** 播放中的画面（体力、防守方的下标、日志）。null 时用开战的画面。 */
  const [frame, setFrame] = useState<ReplayFrame | null>(null);
  const [finished, setFinished] = useState(false);
  /** 画布的挂载次数：重播和跳过时换一个 key，画布重新创建。wildIndex 是挂载时防守方在场的那只，final 表示跳过后要直接摆最终的样子。 */
  const [mount, setMount] = useState({ key: 0, wildIndex: 0, final: false });
  const [sceneReady, setSceneReady] = useState(false);
  const sceneRef = useRef<EncounterScene | null>(null);

  const handleReady = useCallback((scene: Phaser.Scene) => {
    if (scene instanceof EncounterScene) {
      sceneRef.current = scene;
      setSceneReady(true);
    }
  }, []);

  // 画布就绪后开始播放（或者跳过后直接摆最终的样子）。mount 变化时旧的播放停下（alive 变 false）。
  useEffect(() => {
    if (!sceneReady) return;
    let alive = true;

    if (mount.final) {
      // 跳过时画面和结果已经在 skip 里设好了，这里只把画布摆成最终的样子
      const final = replayFinal(record);
      void performOn(sceneRef.current, (scene) => finalPose(scene, record, final));
      return () => {
        alive = false;
      };
    }

    let defender = 0;
    const hooks: PlaybackHooks = {
      alive: () => alive,
      logKind: 'pvp',
      perform: (run) => performOn(sceneRef.current, run),
      player: (index) => {
        const view = record.attacker[index];
        return { name: findCreature(view.creatureId).name, sprite: spriteOf(view) };
      },
      wildName: () => findCreature(record.defender[defender].creatureId).name,
      wildSwitch: () => {
        defender += 1;
        const next = record.defender[defender];
        return { hp: next.maxHp, sprite: sceneOf(record, defender) };
      },
      reveal: (view, line) => {
        if (!alive) return;
        setFrame((prev) => {
          const base = prev ?? replayStart(record);
          return {
            hp: view,
            defender,
            log: line === null ? base.log : [...base.log, line],
          };
        });
      },
    };

    const play = async (): Promise<void> => {
      let view = replayStart(record).hp;
      // 开战：我方第一只上场（和遭遇页的战斗一样）
      await performOn(sceneRef.current, (scene) => scene.enterBattle(spriteOf(record.attacker[0])));
      for (const step of record.steps) {
        const outcome = await playBattleEvents(view, step.events, hooks);
        if (outcome.kind === 'aborted') return;
        if (outcome.kind === 'ended') break;
        view = outcome.view;
      }
      if (alive) setFinished(true);
    };
    void play();

    return () => {
      alive = false;
    };
  }, [record, sceneReady, mount]);

  const restart = () => {
    sceneRef.current = null;
    setSceneReady(false);
    setFrame(null);
    setFinished(false);
    setMount((prev) => ({ key: prev.key + 1, wildIndex: 0, final: false }));
  };

  const skip = () => {
    const final = replayFinal(record);
    sceneRef.current = null;
    setSceneReady(false);
    setFrame(final);
    setFinished(true);
    setMount((prev) => ({ key: prev.key + 1, wildIndex: final.defender, final: true }));
  };

  const shown = frame ?? replayStart(record);
  const attackerView = record.attacker[shown.hp.active];
  const defenderView = record.defender[shown.defender];
  // 当前在场的防守方（挂载时的那只）：画布的初始数据。重播和跳过时会换 key 重新挂载。
  const initialDefender = sceneOf(record, mount.wildIndex);

  return (
    <Modal
      open
      size="wide"
      title={title}
      onClose={onClose}
      footer={
        <>
          {/* TODO(规则待定): 播完以后「跳过」不可用（文档没写），这里按「没有可跳的」处理。 */}
          <Button onClick={skip} disabled={finished}>
            跳过
          </Button>
          <Button onClick={restart}>重播</Button>
          <Button variant="primary" onClick={onClose}>
            关闭
          </Button>
        </>
      }
    >
      <div className={styles.frame}>
        <div className={styles.scene}>
          <PhaserHost
            key={mount.key}
            scene={EncounterScene}
            data={initialDefender}
            width={ENCOUNTER_WIDTH}
            height={ENCOUNTER_HEIGHT}
            onReady={handleReady}
          />
          {finished && <div className={styles.stamp}>{stamp}</div>}
        </div>
      </div>

      <div className={styles.sides}>
        <SideCard owner={attackerOwner} view={attackerView} hp={shown.hp.player[shown.hp.active]} />
        <SideCard owner={defenderOwner} view={defenderView} hp={shown.hp.wild} />
      </div>

      <ReplayLog lines={shown.log} />
    </Modal>
  );
}

/**
 * 战斗日志：默认只显示最近 LOG_LINES 行（固定高度，播放时弹窗不会越拉越长）。
 * 行数更多时下面一个「完整日志」开关，展开后在框里滚动，并且一直停在最新一行。
 */
function ReplayLog({ lines }: { lines: readonly string[] }) {
  const [expanded, setExpanded] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const foldable = lines.length > LOG_LINES;
  const open = expanded && foldable;
  const visible = open ? lines : lines.slice(-LOG_LINES);
  // 第几行是 visible 的第一行：key 用真实行号，收起 / 展开时同一行不重新挂载
  const offset = lines.length - visible.length;

  useEffect(() => {
    const box = boxRef.current;
    if (open && box !== null) {
      box.scrollTop = box.scrollHeight;
    }
  }, [open, lines.length]);

  return (
    <>
      <div ref={boxRef} className={cx(styles.log, open && styles.logOpen)} aria-label="战斗日志">
        {visible.map((line, index) => (
          <div key={offset + index}>&gt; {line}</div>
        ))}
      </div>
      {foldable && (
        <button
          type="button"
          className={styles.logToggle}
          aria-expanded={open}
          onClick={() => setExpanded((on) => !on)}
        >
          {open ? '收起日志' : `完整日志 · ${lines.length} 行`}
        </button>
      )}
    </>
  );
}

interface SideCardProps {
  owner: string;
  view: PvpFighterView;
  hp: number;
}

/** 双方的工牌（C3，4.5）：「{用户名} 的 {精灵名}」、版本号和体力条。 */
function SideCard({ owner, view, hp }: SideCardProps) {
  const creature = findCreature(view.creatureId);
  return (
    <div className={styles.side}>
      <div className={styles.nm}>
        {owner} 的 {creature.name}
        <span className={styles.no}>
          #{creature.id} · {versionOf(view.level, view.stage)}
        </span>
      </div>
      <HpBar hp={hp} max={view.maxHp} />
    </div>
  );
}

/** 战报里一只的画布数据（我方用）。 */
function spriteOf(view: PvpFighterView): BattlePlayer {
  return { creatureId: view.creatureId, shiny: view.shiny, stage: view.stage };
}

/** 防守方第 index 只的画布数据：野生方的位置，立绘按阶段（displayScale 1，不隐身）。 */
function sceneOf(record: PvpRecord, index: number): EncounterSceneData {
  const view = record.defender[index];
  return {
    creatureId: view.creatureId,
    location: pvpConfig.arena,
    shiny: view.shiny,
    displayScale: 1,
    hidden: false,
    unknown: false,
    stage: view.stage,
  };
}

/** 跳过后摆最终的样子：我方在场的那只上场，防守方是最后一只（倒下了就播倒下）。 */
async function finalPose(
  scene: EncounterScene,
  record: PvpRecord,
  final: ReplayFrame,
): Promise<void> {
  await scene.enterBattle(spriteOf(record.attacker[final.hp.active]));
  if (final.hp.player[final.hp.active] <= 0) {
    await scene.playFaint('player');
  }
  if (final.hp.wild <= 0) {
    await scene.playFaint('wild');
  }
}

/** 调画布上的演出；没有画布或演出出错时跳过，不影响画面。 */
async function performOn(
  scene: EncounterScene | null,
  run: (scene: EncounterScene) => Promise<void>,
): Promise<void> {
  if (scene === null) return;
  try {
    await run(scene);
  } catch {
    // 演出出错不影响结果
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
