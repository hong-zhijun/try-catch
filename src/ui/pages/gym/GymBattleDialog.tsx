import { useCallback, useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import {
  bannedSkill,
  chooseNext,
  openBattle,
  resolveTurn,
  startBattle,
  type BattleEvent,
  type BattleResult,
  type BattleState,
  type Fighter,
  type PlayerAction,
  type WildSpec,
} from '../../../core/battle';
import type { GymReport } from '../../../core/gym';
import type { GrowthReport } from '../../../core/growth';
import { findCreature } from '../../../core/spawn';
import { findSkill } from '../../../core/stats';
import type { Encounter } from '../../../core/world';
import { bundleText } from '../../../core/supply';
import { badgeName, findGym, gymBackground, tierName, type GymId, type GymTier } from '../../../data/gyms';
import { pvpConfig } from '../../../data/pvp-config';
import type { StageId } from '../../../data/types';
import { PhaserHost } from '../../../game/PhaserHost';
import {
  EncounterScene,
  ENCOUNTER_HEIGHT,
  ENCOUNTER_WIDTH,
  type BattlePlayer,
  type EncounterSceneData,
} from '../../../game/scenes/EncounterScene';
import { gameStore, rng, useGame } from '../../../state/game-store';
import { teamMembers } from '../../../state/team';
import { Badge } from '../../components/Badge';
import { BattleControls } from '../encounter/BattleControls';
import { Button } from '../../components/Button';
import { FighterBadge } from '../../components/FighterBadge';
import { GymBadge } from '../../components/GymBadge';
import { LeaderPortrait } from '../../components/LeaderPortrait';
import { Modal } from '../../components/Modal';
import { ResultStamp } from '../../components/ResultStamp';
import { useToast } from '../../components/toast/useToast';
import { cx } from '../../cx';
import { opponentCaption } from '../../gym-view';
import { formatGrowth, growthNotice } from '../encounter/battle-log';
import { canSwitch, fieldTags, hpViewOf, statusTags, type HpView } from '../encounter/battle-view';
import { EvolutionDialog } from '../encounter/EvolutionDialog';
import { playBattleEvents } from '../encounter/play-events';
import { SwitchDialog, type SwitchMember } from '../encounter/SwitchDialog';
import styles from './GymBattleDialog.module.css';

/** 战斗日志只显示最近几行，最新的在最下面（同遭遇弹窗）。 */
const BATTLE_LOG_LINES = 6;

/** 道馆没有捕捉，BattleControls 里捕捉相关的回调用不到，给一个空的。 */
const unused = (): void => undefined;

/** 战斗开始时这只我方精灵的显示名（同遭遇页）。 */
function nameOfMember(state: BattleState, uid: string): string {
  const fighter = state.player.find((member) => member.uid === uid);
  return fighter === undefined ? '' : findCreature(fighter.creatureId).name;
}

/** 我方个体的发布阶段：从收藏里查，找不到按 alpha（同遭遇页）。 */
function stageOfMember(uid: string | null): StageId {
  return gameStore.getState().save.collection.find((item) => item.uid === uid)?.stage ?? 'alpha';
}

/** 派上场的我方精灵：闪光和阶段从收藏里查。 */
function playerOf(uid: string | null, creatureId: string): BattlePlayer {
  const item = gameStore.getState().save.collection.find((member) => member.uid === uid);
  return {
    creatureId,
    shiny: item?.shiny ?? false,
    stage: item?.stage ?? 'alpha',
    uid: uid ?? undefined,
  };
}

/**
 * 馆主的一只在画布上的样子（G13、G19）：不闪光，立绘按本轮的阶段，背景用这座道馆的场景图。
 * location 只是兜底（背景已经给了），用 PvP 的竞技场。
 */
function sceneOf(gymId: GymId, tier: GymTier, creatureId: string): EncounterSceneData {
  return {
    creatureId,
    location: pvpConfig.arena,
    shiny: false,
    displayScale: 1,
    hidden: false,
    unknown: false,
    stage: findGym(gymId).tiers[tier].stage,
    background: gymBackground(gymId),
  };
}

export interface GymBattleDialogProps {
  gymId: GymId;
  tier: GymTier;
  /** 馆主的 3 只（beginGym 生成的，次数已经扣过）。 */
  opponents: WildSpec[];
  /** 关掉：结算之后的「回道馆」，或者战斗中认输之后。 */
  onClose: () => void;
}

/**
 * 道馆的战斗弹窗（G19、G20）：宽弹窗，照遭遇弹窗的战斗画面和控制区，但没有捕捉，「逃跑」换成「认输」（先确认）；
 * 关掉弹窗（或手机端按 Esc）同认输。结束后换成结算：盖章、馆主的结束台词、奖励、进化弹窗，按「回道馆」关闭。
 * 战斗规则都在 core/battle 里，演出和日志用 encounter/ 下的共用函数，这里只把玩家的选择交给引擎、结算交给 store。
 */
export function GymBattleDialog({ gymId, tier, opponents, onClose }: GymBattleDialogProps) {
  const gym = findGym(gymId);
  const def = gym.tiers[tier];
  const toast = useToast();
  const finishGym = useGame((s) => s.finishGym);
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [hpView, setHpView] = useState<HpView | null>(null);
  const [battleLog, setBattleLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [fleeOpen, setFleeOpen] = useState(false);
  /** 结算结果：有了就显示结算，不再显示控制区。 */
  const [report, setReport] = useState<GymReport | null>(null);
  /** 这场里进化的个体，依次弹进化窗口。 */
  const [evolutions, setEvolutions] = useState<GrowthReport[]>([]);

  const sceneRef = useRef<EncounterScene | null>(null);
  const battleRef = useRef<BattleState | null>(null);
  const busyRef = useRef(false);
  const startedRef = useRef(false);
  /** 弹窗还挂着：演出是异步的，关掉以后不再写状态。 */
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    // TODO(规则待定): 战斗中途离开（切换路由、刷新页面）：次数已经扣了，这里不结算（没有经验、没有结果）。文档没写中途离开算什么。
    return () => {
      aliveRef.current = false;
    };
  }, []);

  /** 调用画布上的演出。场景没准备好或演出出错时跳过，不影响结算。 */
  const perform = useCallback(
    async (run: (scene: EncounterScene) => Promise<void>): Promise<void> => {
      const scene = sceneRef.current;
      if (scene === null) {
        return;
      }
      try {
        await run(scene);
      } catch {
        // 演出出错不影响结算
      }
    },
    [],
  );

  const updateBattle = useCallback((next: BattleState) => {
    battleRef.current = next;
    setBattle(next);
  }, []);

  /**
   * 战斗分出结果（G4、G12）：道馆结算（复用点、首通、徽章，经验）在 store 里做，这里把成长写进日志、弹提示，
   * 盖结果章，有进化就排进化弹窗。
   */
  const endBattle = useCallback(
    (state: BattleState, result: BattleResult) => {
      updateBattle(state);
      setHpView(hpViewOf(state));
      const settled = finishGym(gymId, tier, result, state);
      const lines = settled.growth.flatMap((item) =>
        formatGrowth(item, nameOfMember(state, item.uid), stageOfMember(item.uid)),
      );
      if (lines.length > 0) {
        setBattleLog((prev) => [...prev, ...lines]);
      }
      for (const item of settled.growth) {
        const notice = growthNotice(item, nameOfMember(state, item.uid), stageOfMember(item.uid));
        if (notice !== null) {
          toast({ type: 'success', ...notice });
        }
      }
      busyRef.current = false;
      setBusy(false);
      setReport(settled.report);
      setEvolutions(
        settled.growth.filter((item) => item.evolvedFrom !== null && item.evolvedTo !== null),
      );
    },
    [finishGym, gymId, tier, toast, updateBattle],
  );

  /** 按顺序播出一个回合（或开战）的事件；演出和日志的顺序在 play-events.ts 里（遭遇页和道馆共用）。 */
  const playEvents = useCallback(
    async (before: BattleState, next: BattleState, events: BattleEvent[]): Promise<void> => {
      /** 这一回合里馆主在场的那只：替补上场（wild-switch）之后就是替补，名字和立绘都按它。 */
      let wildNow: Fighter = before.wild;
      const outcome = await playBattleEvents(hpViewOf(before), events, {
        alive: () => aliveRef.current,
        perform: (run) => perform(run),
        logKind: 'gym',
        player: (index) => {
          const member = next.player[index];
          return {
            name: findCreature(member.creatureId).name,
            sprite: playerOf(member.uid, member.creatureId),
          };
        },
        wildName: () => findCreature(wildNow.creatureId).name,
        wildSwitch: () => {
          // 馆主派下一只：界面上的对方换成它（战斗结束时再整个换成引擎的 state）
          wildNow = next.wild;
          updateBattle({ ...before, wild: next.wild, wildDone: next.wildDone });
          return { hp: next.wild.hp, sprite: sceneOf(gymId, tier, next.wild.creatureId) };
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
      busyRef.current = false;
      setBusy(false);
    },
    [endBattle, gymId, perform, tier, updateBattle],
  );

  /** 开战（画布就绪后）：用队伍和馆主的 3 只（attemptsLeft 为 0，不能捕捉），我方第一只先上场。 */
  const begin = useCallback(async (): Promise<void> => {
    const team = teamMembers(gameStore.getState().save);
    const lead = team[0];
    if (lead === undefined) {
      // beginGym 已经检查过出战队伍，这里只是兜底
      toast({ type: 'error', title: '没有出战的精灵', text: '道馆的挑战没有开始。' });
      onClose();
      return;
    }
    const started = startBattle(team, opponents, 0, gameStore.getState().now, rng);
    // 上场效果（减速、随机伤害）在开战时结算：先在画面上播出来，播完才能出招
    const { state, events } = openBattle(started, rng);
    battleRef.current = started;
    setBattle(started);
    setHpView(hpViewOf(started));
    setBattleLog([`派出了 ${findCreature(lead.creatureId).name}`]);
    busyRef.current = true;
    setBusy(true);
    await perform((scene) => scene.enterBattle(playerOf(lead.uid, lead.creatureId)));
    if (!aliveRef.current) {
      return;
    }
    await playEvents(started, state, events);
  }, [onClose, opponents, perform, playEvents, toast]);

  /** 画布准备好了才开战：入场演出要在画布上做。 */
  const handleReady = useCallback(
    (scene: Phaser.Scene) => {
      if (!(scene instanceof EncounterScene)) {
        return;
      }
      sceneRef.current = scene;
      if (startedRef.current) {
        return;
      }
      startedRef.current = true;
      void begin();
    },
    [begin],
  );

  /** 玩家在战斗里选了一个行动：引擎结算，然后播放返回的事件。 */
  const act = (action: PlayerAction) => {
    const current = battleRef.current;
    if (current === null || busyRef.current || current.result !== null || current.needSwitch) {
      return;
    }
    const { state, events } = resolveTurn(current, action, rng);
    busyRef.current = true;
    setBusy(true);
    void playEvents(current, state, events);
  };

  /** 认输：确认以后按 fled 结算，算没过（G3）。 */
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
      busyRef.current = true;
      setBusy(true);
      void playEvents(current, state, events);
      return;
    }
    act({ kind: 'switch', to: index });
  };

  /**
   * 「×」、遮罩、手机端的 Esc：结算之后直接回道馆；战斗中先确认认输（G19）；还没开战（画布在准备）直接关。
   * 演出中不理会（同遭遇页）。
   */
  const requestLeave = () => {
    if (busyRef.current) {
      return;
    }
    if (report !== null || battleRef.current === null) {
      onClose();
      return;
    }
    setFleeOpen(true);
  };

  const view = battle !== null && hpView !== null ? { state: battle, hp: hpView } : null;
  /** 界面上在场的我方精灵。 */
  const activeFighter = view === null ? null : view.state.player[view.hp.active];
  const activeSkills = activeFighter === null ? [] : activeFighter.skills.map((id) => findSkill(id));
  const switchMembers: SwitchMember[] =
    view === null
      ? []
      : view.state.player.map((fighter, index) => ({
          index,
          creatureId: fighter.creatureId,
          level: fighter.level,
          stage: stageOfMember(fighter.uid),
          hp: view.hp.player[index],
          max: fighter.stats.hp,
          active: index === view.hp.active,
          selectable: index !== view.hp.active && view.hp.player[index] > 0,
        }));

  /** 对方工牌：开战前显示馆主的第一只（只是显示），开战后显示场上的那只。 */
  const first = opponents[0];
  const wild = view === null ? null : view.state.wild;
  const oppEncounter: Encounter = {
    id: `gym-${gymId}`,
    creatureId: wild === null ? first.creatureId : wild.creatureId,
    location: pvpConfig.arena,
    level: wild === null ? first.level : wild.level,
    traits: wild === null ? first.traits : wild.traits,
    shiny: false,
    createdAt: 0,
    attemptsLeft: 0,
  };
  const oppHp =
    view === null ? undefined : { hp: view.hp.wild, max: view.state.wild.stats.hp };
  const oppTags =
    view === null
      ? undefined
      : [...statusTags(view.state.wild.statuses), ...fieldTags(view.state.field)];
  /** 打倒了几只，就是正在打的是第几只（最后一只打倒后不超过总数，见 opponentCaption）。 */
  const defeated = view === null ? 0 : view.state.wildDone.length;

  const evolving = evolutions[0];
  const evolvingShiny =
    evolving === undefined
      ? false
      : gameStore.getState().save.collection.some(
          (item) => item.uid === evolving.uid && item.shiny,
        );
  const closeEvolution = () => setEvolutions((prev) => prev.slice(1));

  return (
    <>
      <Modal
        open
        size="wide"
        allowBossKey
        title={`${gym.leader} · ${tierName(tier)}`}
        onClose={requestLeave}
      >
        <div className={styles.stage}>
          <div className={styles.scene}>
            <PhaserHost
              scene={EncounterScene}
              data={sceneOf(gymId, tier, first.creatureId)}
              width={ENCOUNTER_WIDTH}
              height={ENCOUNTER_HEIGHT}
              onReady={handleReady}
            />
          </div>
          <div className={styles.opp}>
            <p className={styles.caption}>
              <LeaderPortrait gymId={gymId} size="sm" />
              <span>{opponentCaption(gym, tier, defeated)}</span>
            </p>
            <Badge
              className={styles.oppBadge}
              encounter={oppEncounter}
              stage={def.stage}
              hp={oppHp}
              statusTags={oppTags}
              family={wild?.family}
            />
          </div>
          {view !== null && activeFighter !== null && (
            <FighterBadge
              creatureId={activeFighter.creatureId}
              level={activeFighter.level}
              stage={stageOfMember(activeFighter.uid)}
              hp={{ hp: view.hp.player[view.hp.active], max: activeFighter.stats.hp }}
              family={activeFighter.family}
              statusTags={[...statusTags(activeFighter.statuses), ...fieldTags(view.state.field)]}
            />
          )}
        </div>

        {report !== null ? (
          <Outcome gymId={gymId} tier={tier} report={report} onClose={onClose} />
        ) : view !== null ? (
          <div className={styles.battleWrap}>
            <BattleControls
              mode="gym"
              capture={null}
              busy={busy}
              skills={activeSkills}
              canSwitch={canSwitch(view.state)}
              banned={bannedSkill(view.state, 'player')}
              tray={null}
              bar={null}
              onSkill={(skill) => act({ kind: 'skill', skill })}
              onSwitch={openSwitch}
              onCapture={unused}
              onFlee={requestLeave}
              onAim={unused}
              onBack={unused}
              onStop={unused}
              onCancel={unused}
            />
          </div>
        ) : (
          <p className={styles.pending}>正在准备…</p>
        )}

        <div className={cx(styles.log, styles.battleLog)}>
          {battleLog.slice(-BATTLE_LOG_LINES).map((line, lineIndex) => (
            <div key={lineIndex}>&gt; {line}</div>
          ))}
        </div>
      </Modal>

      <SwitchDialog
        open={switchOpen}
        members={switchMembers}
        onClose={closeSwitch}
        onPick={pickMember}
      />

      <Modal
        open={fleeOpen}
        onClose={() => setFleeOpen(false)}
        title="认输？"
        footer={
          <>
            <Button onClick={() => setFleeOpen(false)}>再想想</Button>
            <Button variant="primary" onClick={confirmFlee}>
              认输
            </Button>
          </>
        }
      >
        <p>认输就算没过，次数不退。</p>
      </Modal>

      {evolving !== undefined && evolving.evolvedFrom !== null && evolving.evolvedTo !== null && (
        <EvolutionDialog
          from={evolving.evolvedFrom}
          to={evolving.evolvedTo}
          shiny={evolvingShiny}
          stage={stageOfMember(evolving.uid)}
          onClose={closeEvolution}
        />
      )}
    </>
  );
}

interface OutcomeProps {
  gymId: GymId;
  tier: GymTier;
  report: GymReport;
  onClose: () => void;
}

/**
 * 结算（G20）：盖章（已通过 / 没过）、馆主的结束台词、奖励清单（复用点、首通奖励、徽章升级时的新徽章）。
 */
function Outcome({ gymId, tier, report, onClose }: OutcomeProps) {
  const gym = findGym(gymId);
  const won = report.won;
  return (
    <div className={styles.outcome}>
      <div className={styles.verdict}>
        <LeaderPortrait gymId={gymId} size="sm" />
        <p className={styles.bubble}>{won ? gym.lines.win : gym.lines.lose}</p>
      </div>
      <div className={styles.stampRow}>
        <ResultStamp
          result={won ? 'win' : 'lose'}
          size="mid"
          label={won ? '已通过' : '没过'}
        />
        <span className={styles.tierLabel}>
          {gym.leader} · {tierName(tier)}
        </span>
      </div>
      <ul className={styles.rewards}>
        {won && (
          <li>
            复用点 <span className="num">+{report.points}</span>
          </li>
        )}
        {report.firstClear !== null && <li>首通奖励：{bundleText(report.firstClear)}</li>}
        {/* TODO(规则待定): 二面、终面升级徽章时的文案沿用「拿到了 X 的 Y徽章」，文档只给了第一次拿到铜徽章的写法。 */}
        {report.badgeUpgraded && (
          <li className={styles.medal}>
            <GymBadge gymId={gymId} tier={report.badge} size="lg" />
            <span>
              拿到了 {gym.leader} 的{badgeName(report.badge)}徽章
            </span>
          </li>
        )}
        {!won && <li className={styles.muted}>没有复用点，这次的次数已经用掉了。</li>}
      </ul>
      <div className={styles.foot}>
        <Button variant="primary" onClick={onClose}>
          回道馆
        </Button>
      </div>
    </div>
  );
}
