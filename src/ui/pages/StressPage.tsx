import { useCallback, useEffect, useState } from 'react';
import { workingUids } from '../../core/dispatch';
import { versionOf } from '../../core/individual';
import type { SaveV10 } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { stressMaxHpOf, stressReward } from '../../core/stress';
import { bundleText } from '../../core/supply';
import { stressConfig, stressPointsFor, stressQpsForWave } from '../../data/stress-config';
import { apiClient, syncEngine } from '../../net/services';
import type { StressResponse, StressRunView } from '../../shared/api';
import { gameStore, useGame } from '../../state/game-store';
import { sessionStore, useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { ProgressBar } from '../components/ProgressBar';
import { Seal } from '../components/Seal';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import styles from './StressPage.module.css';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: StressResponse };

type LastOutcome =
  | {
      kind: 'wave';
      wave: number;
      qps: number;
      rounds: number;
      healed: number;
      fainted: number;
    }
  | {
      kind: 'completed' | 'wiped' | 'left';
      failedWave?: number;
      failedQps?: number;
      waves: number;
      qps: number;
      points: number;
      blocksText: string;
    };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '读取失败';
}

/** 默认预选当前出战队伍里的空闲精灵（排除打工中与交换锁定）。 */
function defaultLineupOf(save: SaveV10, locked: readonly string[]): string[] {
  const busy = new Set([...workingUids(save), ...locked]);
  const owned = new Set(save.collection.map((item) => item.uid));
  return save.team
    .filter((uid) => owned.has(uid) && !busy.has(uid))
    .slice(0, stressConfig.lineupMax);
}

/**
 * 压测演练场（v0.6）：每日 3 局无限阶梯 QPS 波次挑战、永久首通里程碑与全楼峰值 QPS 周榜。
 */
export function StressPage() {
  const save = useGame((s) => s.save);
  const me = useSession((s) => s.user);
  const locked = useSession((s) => s.locked);
  const toast = useToast();

  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [selected, setSelected] = useState<string[]>(() => defaultLineupOf(save, locked));
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<LastOutcome | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const apply = useCallback((data: StressResponse) => {
    setLoaded({ status: 'ready', data });
    sessionStore.setState({
      stress: {
        attemptsLeft: data.attemptsLeft,
        run: data.run === null ? null : { waves: data.run.waves, nextQps: data.run.nextQps },
        bestQps: data.bestQps,
      },
    });
  }, []);

  const load = useCallback(() => {
    apiClient.stress().then(apply, (error: unknown) => {
      setLoaded({ status: 'error', message: messageOf(error) });
    });
  }, [apply]);

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setLoaded({ status: 'loading' });
    load();
  };

  const busySet = new Set([...workingUids(save), ...locked]);
  const ownedSet = new Set(save.collection.map((item) => item.uid));
  const validSelected = selected.filter((uid) => ownedSet.has(uid) && !busySet.has(uid));

  const start = async () => {
    setBusy(true);
    try {
      const data = await apiClient.startStress(validSelected);
      apply(data);
      setLast(null);
    } catch (error) {
      toast({ type: 'error', title: '没能开启压测', text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };

  const fight = async () => {
    setBusy(true);
    try {
      const data = await apiClient.fightStress();
      apply(data);
      const { delivery } = data.fight;
      if (delivery !== null) {
        await syncEngine.applyDeliveries([delivery]);
      }
      if (data.run !== null) {
        setLast({
          kind: 'wave',
          wave: data.fight.wave,
          qps: data.fight.qps,
          rounds: data.fight.rounds,
          healed: data.fight.healed,
          fainted: data.fight.fainted.length,
        });
      } else {
        setSelected(defaultLineupOf(gameStore.getState().save, sessionStore.getState().locked));
        const waves = delivery?.waves ?? 0;
        const qps = delivery?.qps ?? 0;
        setLast({
          kind: data.fight.won ? 'completed' : 'wiped',
          failedWave: data.fight.won ? undefined : data.fight.wave,
          failedQps: data.fight.won ? undefined : data.fight.qps,
          waves,
          qps,
          points: delivery?.points ?? 0,
          blocksText: delivery === null ? '' : bundleText(delivery.blocks),
        });
      }
    } catch (error) {
      toast({ type: 'error', title: '冲击波次失败', text: messageOf(error) });
      load();
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const prevWaves = loaded.status === 'ready' ? loaded.data.run?.waves ?? 0 : 0;
    const prevQps = loaded.status === 'ready' ? loaded.data.run?.qps ?? 0 : 0;
    setBusy(true);
    try {
      const data = await apiClient.leaveStress();
      apply(data);
      setConfirmLeave(false);
      if (data.delivery !== null) {
        await syncEngine.applyDeliveries([data.delivery]);
      }
      setSelected(defaultLineupOf(gameStore.getState().save, sessionStore.getState().locked));
      setLast({
        kind: 'left',
        waves: data.delivery?.waves ?? prevWaves,
        qps: data.delivery?.qps ?? prevQps,
        points: data.delivery?.points ?? 0,
        blocksText: data.delivery === null ? '' : bundleText(data.delivery.blocks),
      });
    } catch (error) {
      toast({ type: 'error', title: '熔断收工失败', text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.page} aria-label="压测演练场">
      <PageHead title="压测演练场" />

      {loaded.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {loaded.status === 'error' && (
        <div className={styles.failed}>
          <p className={styles.notice}>{loaded.message}</p>
          <Button onClick={retry}>重试</Button>
        </div>
      )}

      {loaded.status === 'ready' && (
        <>
          <div className={styles.strip}>
            <span>
              今日 <b>{loaded.data.attemptsLeft}</b> / {stressConfig.dailyRuns} 次
            </span>
            <span className={styles.best}>
              {loaded.data.bestQps === null
                ? '本周暂无记录'
                : `本周峰值 ${loaded.data.bestQps.toLocaleString()} QPS · ${loaded.data.bestWaves ?? 0} 波`}
            </span>
          </div>

          {last !== null && <OutcomeBanner last={last} />}

          {loaded.data.run !== null ? (
            <RunPanel
              run={loaded.data.run}
              claimedMilestones={loaded.data.claimedMilestones}
              busy={busy}
              confirmOpen={confirmLeave}
              onFight={() => void fight()}
              onAskLeave={() => setConfirmLeave(true)}
              onCancelLeave={() => setConfirmLeave(false)}
              onConfirmLeave={() => void leave()}
            />
          ) : (
            <StartPanel
              save={save}
              busy={busy}
              locked={locked}
              selected={validSelected}
              attemptsLeft={loaded.data.attemptsLeft}
              onToggle={(uid) => {
                setSelected((prev) => {
                  const clean = prev.filter((id) => ownedSet.has(id) && !busySet.has(id));
                  return clean.includes(uid)
                    ? clean.filter((id) => id !== uid)
                    : clean.length >= stressConfig.lineupMax
                      ? clean
                      : [...clean, uid];
                });
              }}
              onStart={() => void start()}
            />
          )}

          <MilestonesSection claimed={loaded.data.claimedMilestones} />
          <BoardSection board={loaded.data.board} meId={me?.id ?? -1} />
        </>
      )}
    </section>
  );
}

function OutcomeBanner({ last }: { last: LastOutcome }) {
  if (last.kind === 'wave') {
    const extras = [
      last.healed > 0 ? `连接池回收 +${last.healed} 体力` : '',
      last.fainted > 0 ? `宕机 ${last.fainted} 只` : '',
      `${last.rounds} 回合`,
    ]
      .filter((part) => part !== '')
      .join(' · ');
    return (
      <article className={cx(styles.banner, styles.bannerOk)}>
        <p className={styles.bannerTitle}>
          第 {last.wave} 波扛住 · {last.qps.toLocaleString()} QPS
        </p>
        <p className={styles.bannerMeta}>{extras}</p>
      </article>
    );
  }

  const title =
    last.kind === 'completed'
      ? `抗住双十一全网洪峰 · ${last.qps.toLocaleString()} QPS（${last.waves} 波）`
      : last.kind === 'left'
        ? `熔断收工 · 峰值 ${last.qps.toLocaleString()} QPS（${last.waves} 波）`
        : `502 网关熔断 · 第 ${last.failedWave ?? 1} 波（${(last.failedQps ?? 0).toLocaleString()} QPS）`;

  const rewardLine =
    last.waves > 0
      ? `结算 ${last.waves} 波 · 峰值 ${last.qps.toLocaleString()} QPS · +${last.points} 复用点${
          last.blocksText === '' ? '' : ` · 首通 +${last.blocksText}`
        }`
      : '0 波未产出奖励';

  return (
    <article
      className={cx(
        styles.banner,
        last.kind === 'completed' ? styles.bannerOk : styles.bannerAlert,
      )}
    >
      <p className={styles.bannerTitle}>{title}</p>
      <p className={styles.bannerMeta}>{rewardLine}</p>
    </article>
  );
}

interface RunPanelProps {
  run: StressRunView;
  claimedMilestones: readonly number[];
  busy: boolean;
  confirmOpen: boolean;
  onFight: () => void;
  onAskLeave: () => void;
  onCancelLeave: () => void;
  onConfirmLeave: () => void;
}

function RunPanel({
  run,
  claimedMilestones,
  busy,
  confirmOpen,
  onFight,
  onAskLeave,
  onCancelLeave,
  onConfirmLeave,
}: RunPanelProps) {
  const aliveCount = run.members.filter((m) => !m.fallen).length;
  const newlyReached = stressConfig.milestones
    .filter((m) => m.wave <= run.waves && !claimedMilestones.includes(m.wave))
    .map((m) => m.wave);
  const settlePreview = stressReward(run.waves, newlyReached);
  const settleBlocksText = bundleText(settlePreview.blocks);

  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />

      <div className={styles.gauges}>
        <div className={styles.gauge}>
          <div className={styles.gaugeHead}>
            <span className={styles.gaugeLabel}>当前峰值</span>
            <span className={styles.gaugeFoot}>
              {run.waves} / {stressConfig.maxWaves} 波
            </span>
          </div>
          <span className={styles.qpsValue}>{run.qps.toLocaleString()} QPS</span>
          <span className={styles.gaugeFoot}>
            {run.rounds > 0 ? `累计 ${run.rounds} 回合` : '待发起首波流量'}
          </span>
        </div>

        <div className={cx(styles.gauge, run.nextSpike && styles.gaugeSpike)}>
          <div className={styles.gaugeHead}>
            <span className={styles.gaugeLabel}>下一波 · 第 {run.nextWave} 波</span>
            {run.nextSpike && <span className={styles.spikeBadge}>洪峰预警</span>}
          </div>
          <span className={cx(styles.qpsValue, styles.qpsTarget)}>
            {run.nextQps.toLocaleString()} QPS
          </span>
          <span className={styles.gaugeFoot}>
            {run.nextSpike ? '高危流量尖峰' : '常规压力梯度'}
          </span>
        </div>
      </div>

      <ProgressBar
        value={run.waves}
        max={stressConfig.maxWaves}
        label="压测波次进度"
        className={styles.waveBar}
      />

      <div className={styles.subSection}>
        <div className={styles.subHead}>
          <h2 className={styles.subTitle}>第 {run.nextWave} 波敌方流量</h2>
        </div>
        <ul className={styles.enemies} aria-label="下一波敌方预览">
          {run.nextEnemies.map((enemy, index) => {
            const def = findCreature(enemy.creatureId);
            return (
              <li
                key={`${enemy.creatureId}-${index}`}
                className={cx(styles.enemy, run.nextSpike && styles.enemySpike)}
              >
                <span className={styles.enemyArt}>
                  <CreatureArt
                    id={enemy.creatureId}
                    size="small"
                    state="normal"
                    stage={enemy.stage}
                    scaleBySize={false}
                  />
                </span>
                <span className={styles.enemyName}>{def.name}</span>
                <span className={styles.enemyMeta}>
                  Lv.{enemy.level} · {versionOf(enemy.level, enemy.stage)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.subSection}>
        <div className={styles.subHead}>
          <h2 className={styles.subTitle}>
            我方实例（{aliveCount} / {run.members.length}）
          </h2>
        </div>
        <ul className={styles.members}>
          {run.members.map((member) => {
            const name = findCreature(member.creatureId).name;
            return (
              <li key={member.uid} className={cx(styles.member, member.fallen && styles.fallen)}>
                <span className={styles.memberArt}>
                  <CreatureArt
                    id={member.creatureId}
                    size="small"
                    state="normal"
                    stage={member.stage}
                    shiny={member.shiny}
                  />
                </span>
                <span className={styles.memberInfo}>
                  <span className={styles.memberTop}>
                    <span className={styles.memberName}>{name}</span>
                    <span className={styles.memberMeta}>
                      {versionOf(member.level, member.stage)} ·{' '}
                      {member.fallen ? '已宕机' : `${member.hp} / ${member.maxHp}`}
                    </span>
                  </span>
                  <ProgressBar
                    value={member.hp}
                    max={member.maxHp}
                    label={`${name} 体力`}
                    className={styles.hp}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.actions}>
        <Button variant="primary" onClick={onFight} disabled={busy}>
          {busy ? '抗压中…' : `冲击下一波 · ${run.nextQps.toLocaleString()} QPS`}
        </Button>
        <Button onClick={onAskLeave} disabled={busy}>
          熔断收工
        </Button>
      </div>

      <Modal
        open={confirmOpen}
        onClose={onCancelLeave}
        title="熔断收工"
        footer={
          <>
            <Button onClick={onCancelLeave} disabled={busy}>
              继续抗压
            </Button>
            <Button variant="primary" onClick={onConfirmLeave} disabled={busy}>
              {busy ? '结算中…' : '确认收工'}
            </Button>
          </>
        }
      >
        <ul className={styles.confirmList}>
          <li>
            已扛波次：<span className={styles.confirmNum}>{run.waves} 波</span>（峰值{' '}
            <span className={styles.confirmNum}>{run.qps.toLocaleString()} QPS</span>）
          </li>
          {run.waves > 0 ? (
            <li>
              本次结算：
              <span className={styles.confirmNum}>复用点 ×{stressPointsFor(run.waves)}</span>
              {settleBlocksText === '' ? '' : `、${settleBlocksText}`}
            </li>
          ) : (
            <li>本次结算：0 波无奖励（消耗今日 1 次机会）</li>
          )}
        </ul>
      </Modal>
    </article>
  );
}

interface StartPanelProps {
  save: SaveV10;
  busy: boolean;
  locked: readonly string[];
  selected: string[];
  attemptsLeft: number;
  onToggle: (uid: string) => void;
  onStart: () => void;
}

function StartPanel({
  save,
  busy,
  locked,
  selected,
  attemptsLeft,
  onToggle,
  onStart,
}: StartPanelProps) {
  if (attemptsLeft <= 0) {
    return (
      <article className={styles.card}>
        <Clip className={styles.clip} />
        <p className={styles.emptyText}>今日压测次数用完了</p>
        <p className={styles.bannerMeta}>明日 6:00 恢复</p>
      </article>
    );
  }

  const workingSet = new Set(workingUids(save));
  const lockedSet = new Set(locked);
  const teamSet = new Set(save.team);
  const roster = [...save.collection].sort(
    (a, b) =>
      Number(teamSet.has(b.uid)) - Number(teamSet.has(a.uid)) ||
      b.level - a.level ||
      a.creatureId.localeCompare(b.creatureId),
  );
  const idleCount = roster.filter(
    (item) => !workingSet.has(item.uid) && !lockedSet.has(item.uid),
  ).length;
  const enough = selected.length >= stressConfig.lineupMin;

  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />
      <header className={styles.head}>
        <h2 className={styles.title}>压测编队</h2>
        <span className={styles.count}>
          已选 {selected.length} / {stressConfig.lineupMin}–{stressConfig.lineupMax}
        </span>
      </header>

      <ul className={styles.picker}>
        {roster.map((item) => {
          const picked = selected.includes(item.uid);
          const isWorking = workingSet.has(item.uid);
          const isLocked = lockedSet.has(item.uid);
          const unavailable = isWorking || isLocked;
          const statusLabel = isWorking
            ? '打工中'
            : isLocked
              ? '交换中'
              : `体力 ${stressMaxHpOf(save, item.uid) ?? 0}`;
          return (
            <li key={item.uid}>
              <button
                type="button"
                className={cx(styles.pickRow, picked && styles.picked)}
                onClick={() => onToggle(item.uid)}
                disabled={
                  busy || unavailable || (!picked && selected.length >= stressConfig.lineupMax)
                }
                title={unavailable ? statusLabel : undefined}
              >
                <span className={styles.pickThumb}>
                  <CreatureArt
                    id={item.creatureId}
                    size="small"
                    state="normal"
                    stage={item.stage}
                    shiny={item.shiny}
                    scaleBySize={false}
                  />
                </span>
                <span className={styles.pickName}>
                  <span>{findCreature(item.creatureId).name}</span>
                  {teamSet.has(item.uid) && <span className={styles.teamTag}>出战</span>}
                </span>
                <span className={styles.pickMeta}>{versionOf(item.level, item.stage)}</span>
                <span className={styles.pickHp}>{statusLabel}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className={styles.actions}>
        <Button
          variant="primary"
          onClick={onStart}
          disabled={busy || !enough}
          title={
            idleCount === 0
              ? '没有空闲精灵可参加压测'
              : enough
                ? undefined
                : `至少选 ${stressConfig.lineupMin} 只空闲精灵`
          }
        >
          {busy ? '启动中…' : `开始压测（${selected.length} 只）`}
        </Button>
      </div>
    </article>
  );
}

function MilestonesSection({ claimed }: { claimed: readonly number[] }) {
  const claimedSet = new Set(claimed);
  const doneCount = stressConfig.milestones.filter((m) => claimedSet.has(m.wave)).length;
  return (
    <section className={styles.sectionBlock} aria-label="首通里程碑">
      <div className={styles.sectionHead}>
        <h3 className={styles.sectionTitle}>首通里程碑</h3>
        <span className={styles.count}>
          {doneCount} / {stressConfig.milestones.length}
        </span>
      </div>
      <ProgressBar
        value={doneCount}
        max={stressConfig.milestones.length}
        label="首通里程碑达成数"
        className={styles.waveBar}
      />
      <ul className={styles.milestoneGrid}>
        {stressConfig.milestones.map((m) => {
          const done = claimedSet.has(m.wave);
          return (
            <li
              key={m.wave}
              className={cx(styles.milestoneCard, done && styles.milestoneDone)}
            >
              <span className={styles.milestoneWave}>
                第 {m.wave} 波 · {stressQpsForWave(m.wave).toLocaleString()} QPS
              </span>
              <span className={styles.milestoneName}>{m.title}</span>
              <span className={styles.milestoneReward}>{bundleText(m.blocks)}</span>
              {done && <Seal text="首通" size={44} className={styles.milestoneSeal} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function BoardSection({ board, meId }: { board: StressResponse['board']; meId: number }) {
  return (
    <section className={styles.sectionBlock} aria-label="本周峰值 QPS 榜">
      <div className={styles.sectionHead}>
        <h3 className={styles.sectionTitle}>本周峰值 QPS 榜</h3>
      </div>
      {board.length === 0 ? (
        <p className={styles.notice}>本周还没有完赛记录</p>
      ) : (
        <ol className={styles.board}>
          {board.map((entry) => (
            <li
              key={entry.userId}
              className={cx(styles.boardRow, entry.userId === meId && styles.mine)}
            >
              <span className={styles.rank}>{entry.rank}</span>
              <span className={styles.boardName}>{entry.name}</span>
              <span className={styles.boardScore}>
                <b className={styles.boardQps}>{entry.qps.toLocaleString()} QPS</b>
                <span>
                  {entry.waves} 波 · {entry.rounds} 回合
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
