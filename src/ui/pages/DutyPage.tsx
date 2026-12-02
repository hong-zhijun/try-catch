import { useCallback, useEffect, useState } from 'react';
import { workingUids } from '../../core/dispatch';
import { dutyMaxHpOf } from '../../core/duty';
import { versionOf } from '../../core/individual';
import type { SaveV10 } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { dutyConfig } from '../../data/duty-config';
import { apiClient } from '../../net/services';
import type { DutyCardView, DutyResponse, DutyRunView } from '../../shared/api';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { PageHead } from '../components/PageHead';
import { ProgressBar } from '../components/ProgressBar';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import styles from './DutyPage.module.css';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: DutyResponse };

/** 刚打完/刚下班的一局，用来在结果卡上写一句。 */
interface LastResult {
  cleared: number;
  kind: 'cleared' | 'wiped' | 'left';
  rounds: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '读取失败';
}

function buffText(buff: DutyRunView['buff']): string {
  if (buff === null) return '';
  const names: Record<string, string> = { atk: '攻击', def: '防御', spd: '速度' };
  return Object.entries(buff)
    .map(([key, mult]) => `${names[key] ?? key} +${Math.round((mult - 1) * 100)}%`)
    .join('、');
}

/**
 * 值班室（v0.5）：选 3–6 只名单，连打 5 个告警，每赢一关三选一。
 * 没有金徽章时显示解锁条件；一局结束显示结果卡，奖励走收件箱。
 */
export function DutyPage() {
  const save = useGame((s) => s.save);
  const me = useSession((s) => s.user);
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<LastResult | null>(null);

  const apply = useCallback((data: DutyResponse) => {
    setLoaded({ status: 'ready', data });
  }, []);

  const load = useCallback(() => {
    apiClient.duty().then(apply, (error: unknown) => {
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

  /** 包一层：置忙、失败弹提示、成功更新数据。 */
  const run = async (action: () => Promise<DutyResponse>, failTitle: string): Promise<DutyResponse | null> => {
    setBusy(true);
    try {
      const data = await action();
      apply(data);
      return data;
    } catch (error) {
      toast({ type: 'error', title: failTitle, text: messageOf(error) });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    const data = await run(() => apiClient.startDuty(selected), '没能开局');
    if (data !== null) {
      setSelected([]);
      setLast(null);
    }
  };

  const fight = async () => {
    setBusy(true);
    try {
      const data = await apiClient.fightDuty();
      apply(data);
      if (data.run === null) {
        setLast({
          cleared: data.fight.cleared,
          kind: data.fight.won ? 'cleared' : 'wiped',
          rounds: data.fight.rounds,
        });
      }
    } catch (error) {
      toast({ type: 'error', title: '没能处理告警', text: messageOf(error) });
      load();
    } finally {
      setBusy(false);
    }
  };

  const choose = async (card: DutyCardView) => {
    setLast(null);
    await run(() => apiClient.chooseDuty(card.id), '没能选这张方案');
  };

  const leave = async () => {
    const cleared = loaded.status === 'ready' ? loaded.data.run?.cleared ?? 0 : 0;
    const data = await run(() => apiClient.leaveDuty(), '没能下班');
    if (data !== null) {
      setLast({ cleared, kind: 'left', rounds: 0 });
    }
  };

  return (
    <section className={styles.page} aria-label="值班室">
      <PageHead title="值班室" />

      {loaded.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {loaded.status === 'error' && (
        <div className={styles.failed}>
          <p className={styles.notice}>{loaded.message}</p>
          <Button onClick={retry}>重试</Button>
        </div>
      )}

      {loaded.status === 'ready' && !loaded.data.unlocked && (
        <article className={styles.card}>
          <Clip className={styles.clip} />
          <p className={styles.locked}>需要任意一座道馆的金徽章</p>
          <a className={styles.link} href="#/gym">
            去道馆 →
          </a>
        </article>
      )}

      {loaded.status === 'ready' && loaded.data.unlocked && (
        <>
          <div className={styles.strip}>
            <span className={styles.left}>
              本周 <b>{loaded.data.attemptsLeft}</b> / {dutyConfig.weeklyRuns} 次
            </span>
            <span className={styles.best}>
              {loaded.data.best === null
                ? '本周还没打完过'
                : `最好：过 ${loaded.data.best.cleared} 关 · 剩 ${loaded.data.best.hpPercent}%`}
            </span>
          </div>

          {last !== null && <ResultCard last={last} />}

          {loaded.data.run !== null ? (
            <RunPanel
              run={loaded.data.run}
              busy={busy}
              onFight={() => void fight()}
              onChoose={(card) => void choose(card)}
              onLeave={() => void leave()}
            />
          ) : (
            <StartPanel
              save={save}
              busy={busy}
              locked={locked}
              selected={selected}
              attemptsLeft={loaded.data.attemptsLeft}
              onToggle={(uid) => {
                setSelected((prev) =>
                  prev.includes(uid)
                    ? prev.filter((item) => item !== uid)
                    : prev.length >= dutyConfig.lineupMax
                      ? prev
                      : [...prev, uid],
                );
              }}
              onStart={() => void start()}
            />
          )}

          <Board board={loaded.data.board} meId={me?.id ?? -1} />
        </>
      )}
    </section>
  );
}

function ResultCard({ last }: { last: LastResult }) {
  const title =
    last.kind === 'left'
      ? `下班了 · 过了 ${last.cleared} 关`
      : last.kind === 'cleared'
        ? '全通了 · P0 处理完毕'
        : `值班失败 · 过了 ${last.cleared} 关`;
  return (
    <article className={cx(styles.card, styles.result)}>
      <p className={styles.resultTitle}>{title}</p>
      <p className={styles.resultNote}>
        {last.cleared > 0 ? '奖励已经发到收件箱' : '这次没有奖励'}
        {last.rounds > 0 ? ` · ${last.rounds} 回合` : ''}
      </p>
    </article>
  );
}

interface RunPanelProps {
  run: DutyRunView;
  busy: boolean;
  onFight: () => void;
  onChoose: (card: DutyCardView) => void;
  onLeave: () => void;
}

/** 当前这一局的卡片：进度、名单体力、三选一或出战按钮。抽出来方便单测。 */
export function RunPanel({ run, busy, onFight, onChoose, onLeave }: RunPanelProps) {
  const alert = dutyConfig.alerts[run.alertIndex];
  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />
      <header className={styles.head}>
        <div>
          <h2 className={styles.title}>{alert === undefined ? '处理完毕' : `${alert.code} ${alert.title}`}</h2>
          <p className={styles.sub}>
            第 {Math.min(run.alertIndex + 1, dutyConfig.alerts.length)} / {dutyConfig.alerts.length} 关
            {run.rounds > 0 ? ` · 已打 ${run.rounds} 回合` : ''}
          </p>
        </div>
        {run.buff !== null && <span className={styles.buff}>下一场 {buffText(run.buff)}</span>}
      </header>

      <ol className={styles.track} aria-label="告警进度">
        {dutyConfig.alerts.map((item, index) => (
          <li
            key={item.id}
            className={cx(
              styles.step,
              index < run.cleared && styles.done,
              index === run.alertIndex && run.status === 'open' && styles.current,
            )}
            title={item.title}
          >
            {item.code}
          </li>
        ))}
      </ol>

      <ul className={styles.members}>
        {run.members.map((member) => (
          <li key={member.uid} className={cx(styles.member, member.fallen && styles.fallen)}>
            <span className={styles.art}>
              <CreatureArt
                id={member.creatureId}
                size="small"
                state="normal"
                stage={member.stage}
                shiny={member.shiny}
              />
            </span>
            <span className={styles.memberInfo}>
              <span className={styles.memberName}>{findCreature(member.creatureId).name}</span>
              <span className={styles.memberMeta}>
                {versionOf(member.level, member.stage)} · {member.hp} / {member.maxHp}
              </span>
              <ProgressBar
                value={member.hp}
                max={member.maxHp}
                label={`${findCreature(member.creatureId).name} 体力`}
                className={styles.hp}
              />
            </span>
          </li>
        ))}
      </ul>

      {run.pendingChoice ? (
        <div className={styles.cards}>
          {run.offer.map((card) => (
            <button
              key={card.id}
              type="button"
              className={styles.cardButton}
              onClick={() => onChoose(card)}
              disabled={busy}
            >
              <span className={styles.cardName}>{card.name}</span>
              <span className={styles.cardText}>{card.text}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className={styles.actions}>
          <Button variant="primary" onClick={onFight} disabled={busy}>
            {busy ? '处理中…' : `处理 ${alert?.code ?? ''} 告警`}
          </Button>
          <Button onClick={onLeave} disabled={busy}>
            下班
          </Button>
        </div>
      )}

      {run.pendingChoice && (
        <div className={styles.actions}>
          <Button onClick={onLeave} disabled={busy}>
            下班
          </Button>
        </div>
      )}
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

function StartPanel({ save, busy, locked, selected, attemptsLeft, onToggle, onStart }: StartPanelProps) {
  if (attemptsLeft <= 0) {
    return (
      <article className={styles.card}>
        <Clip className={styles.clip} />
        <p className={styles.locked}>本周次数用完了</p>
        <p className={styles.resultNote}>下周一 6:00 恢复</p>
      </article>
    );
  }
  const busyUids = new Set([...workingUids(save), ...locked]);
  const roster = [...save.collection].sort(
    (a, b) => b.level - a.level || a.creatureId.localeCompare(b.creatureId),
  );
  const enough = selected.length >= dutyConfig.lineupMin;

  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />
      <header className={styles.head}>
        <h2 className={styles.title}>选值班名单</h2>
        <span className={styles.count}>
          已选 {selected.length} / {dutyConfig.lineupMin}–{dutyConfig.lineupMax}
        </span>
      </header>

      <ul className={styles.picker}>
        {roster.map((item) => {
          const picked = selected.includes(item.uid);
          const disabled = busyUids.has(item.uid);
          return (
            <li key={item.uid}>
              <button
                type="button"
                className={cx(styles.pickRow, picked && styles.picked)}
                onClick={() => onToggle(item.uid)}
                disabled={busy || disabled || (!picked && selected.length >= dutyConfig.lineupMax)}
                title={disabled ? '打工中或交换中' : undefined}
              >
                <span className={styles.pickName}>{findCreature(item.creatureId).name}</span>
                <span className={styles.pickMeta}>{versionOf(item.level, item.stage)}</span>
                <span className={styles.pickHp}>体力 {dutyMaxHpOf(save, item.uid) ?? 0}</span>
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
          title={enough ? undefined : `至少选 ${dutyConfig.lineupMin} 只`}
        >
          {busy ? '开局中…' : '开始值班'}
        </Button>
      </div>
    </article>
  );
}

function Board({ board, meId }: { board: DutyResponse['board']; meId: number }) {
  return (
    <section className={styles.boardBlock} aria-label="本周值班榜">
      <h3 className={styles.boardTitle}>本周值班榜</h3>
      {board.length === 0 ? (
        <p className={styles.quiet}>本周还没有人打完</p>
      ) : (
        <ol className={styles.board}>
          {board.map((entry) => (
            <li key={entry.userId} className={cx(styles.boardRow, entry.userId === meId && styles.mine)}>
              <span className={styles.rank}>{entry.rank}</span>
              <span className={styles.boardName}>{entry.name}</span>
              <span className={styles.boardScore}>
                过 {entry.cleared} 关 · 剩 {entry.hpPercent}%
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
