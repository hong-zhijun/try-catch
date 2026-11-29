import { useEffect, useState } from 'react';
import { versionOf } from '../../core/individual';
import { findCreature } from '../../core/spawn';
import { creatures } from '../../data/creatures';
import { isUnreachable } from '../../net/api';
import { apiClient, syncEngine } from '../../net/services';
import type { LeaderboardResponse, PlayerCard, PlayersResponse } from '../../shared/api';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { GymBadge } from '../components/GymBadge';
import { useToast } from '../components/toast/useToast';
import { earnedBadges } from '../gym-view';
import { cx } from '../cx';
import { navigate } from '../router';
import { TradeDialog } from './trade/TradeDialog';
import { WeeklyBoard } from './colleagues/WeeklyBoard';
import styles from './ColleaguesPage.module.css';

/** 页面的数据状态：读取中、读到了、出错了。 */
type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; data: PlayersResponse }
  | { status: 'error'; message: string; unreachable: boolean };

/** 本周排行的状态（C5）：和同事列表分开取，排行取不到不影响列表。 */
type BoardState =
  { status: 'loading' } | { status: 'ready'; data: LeaderboardResponse } | { status: 'error' };

/**
 * 同事页（C3，4.3，档案室风格：每位同事一张卡片）：用户名、图鉴进度、防守队（立绘、版本号），以及「挑战」。
 * 挑战前先把自己的存档传上去（让服务器用最新的出战队伍），然后在同事页上弹出战报回放。「交换」打开交换弹窗（C4）。
 * 顶部是本周排行（C5）：进页面和点「刷新」时一起拉。
 */
export function ColleaguesPage() {
  const toast = useToast();
  const me = useSession((s) => s.user);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [board, setBoard] = useState<BoardState>({ status: 'loading' });
  /** 刷新按钮 +1，触发重新读取。 */
  const [reloadKey, setReloadKey] = useState(0);
  /** 正在挑战的那位同事的编号（按钮置灰，防止连点）。 */
  const [busy, setBusy] = useState<number | null>(null);
  /** 正在交换的那位同事（打开交换弹窗）；null 表示没有打开。 */
  const [trading, setTrading] = useState<PlayerCard | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient.players().then(
      (data) => {
        if (!cancelled) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: messageOf(error),
            unreachable: isUnreachable(error),
          });
        }
      },
    );
    apiClient.leaderboard().then(
      (data) => {
        if (!cancelled) setBoard({ status: 'ready', data });
      },
      () => {
        if (!cancelled) setBoard({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const refresh = () => {
    setState({ status: 'loading' });
    setBoard({ status: 'loading' });
    setReloadKey((key) => key + 1);
  };

  const challenge = async (player: PlayerCard) => {
    setBusy(player.id);
    try {
      // 先把自己最新的存档（出战队伍）传上去，服务器按它打
      await syncEngine.flush();
      const battle = await apiClient.challenge(player.id);
      // 回放盖在同事页上，关掉回到这里；剩余次数在后台重新取（不清空列表）
      navigate(`/colleagues/battle/${battle.id}`);
      setReloadKey((key) => key + 1);
    } catch (error) {
      toast({ type: 'error', title: '挑战没有成功', text: messageOf(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={styles.page} aria-label="同事">
      {/* 第一行：左边的挑战次数，右边「刷新」（同一行，手机上也一样） */}
      <div className={styles.toolbar}>
        {state.status === 'ready' && (
          <p className={styles.lead}>今天还能发起 {state.data.challengesLeft} 次挑战</p>
        )}
        <Button
          size="sm"
          className={styles.refresh}
          onClick={refresh}
          disabled={state.status === 'loading'}
        >
          刷新
        </Button>
      </div>

      {board.status === 'ready' && <WeeklyBoard board={board.data} selfId={me?.id ?? null} />}
      {board.status === 'error' && <p className={styles.notice}>本周排行取不到，稍后再试</p>}

      {state.status === 'loading' && <p className={styles.notice}>正在读取同事…</p>}
      {state.status === 'error' && (
        <p className={styles.notice}>
          {state.unreachable ? '连不上服务器，稍后再试' : state.message}
        </p>
      )}
      {state.status === 'ready' && state.data.players.length === 0 && (
        <p className={styles.notice}>还没有其他同事注册</p>
      )}

      {state.status === 'ready' && state.data.players.length > 0 && (
        <ul className={styles.grid}>
          {state.data.players.map((player) => {
            const noDefense = player.defense.length === 0;
            const noTimes = player.challengesLeftVs === 0;
            const reason = noDefense
              ? '他还没设防守队'
              : noTimes
                ? state.data.challengesLeft === 0
                  ? '今天的挑战次数用完了'
                  : '今天挑战他的次数用完了'
                : undefined;
            // 道馆徽章（G21）：名字那一行，图鉴进度后面；一个都没有就不显示
            const medals = earnedBadges(player.badges);
            return (
              <li key={player.id} className={styles.card}>
                <Clip className={styles.clip} />
                <div className={styles.head}>
                  <h3 className={styles.nm}>{player.name}</h3>
                  <span className={styles.meta}>
                    <span className={cx('num', styles.caught)}>
                      图鉴 {player.caught} / {creatures.length}
                    </span>
                    {medals.length > 0 && (
                      <span className={styles.medals}>
                        {medals.map(({ gymId, level }) => (
                          <GymBadge key={gymId} gymId={gymId} tier={level} size="sm" />
                        ))}
                      </span>
                    )}
                  </span>
                </div>

                <div className={styles.defense}>
                  {noDefense ? (
                    <p className={styles.none}>还没设防守队</p>
                  ) : (
                    player.defense.map((view) => {
                      const creature = findCreature(view.creatureId);
                      return (
                        <figure key={view.uid} className={styles.member}>
                          <div className={styles.art}>
                            <CreatureArt
                              id={creature.id}
                              size={creature.size}
                              state="normal"
                              shiny={view.shiny}
                              stage={view.stage}
                              scaleBySize={false}
                            />
                          </div>
                          <figcaption className={cx('num', styles.ver)}>
                            {creature.name} {versionOf(view.level, view.stage)}
                          </figcaption>
                        </figure>
                      );
                    })
                  )}
                </div>

                {/* 按钮区横排：「挑战」和「交换」（C4）。图鉴为 0 就是还没有存档（存档至少有开局的蛋） */}
                <div className={styles.actions}>
                  <Button
                    variant="primary"
                    disabled={noDefense || noTimes || busy !== null}
                    title={reason}
                    onClick={() => void challenge(player)}
                  >
                    挑战
                  </Button>
                  <Button
                    disabled={player.caught === 0}
                    title={player.caught === 0 ? '他还没有存档' : undefined}
                    onClick={() => setTrading(player)}
                  >
                    交换
                  </Button>
                </div>
                <p className={styles.left}>今天还能挑战他 {player.challengesLeftVs} 次</p>
              </li>
            );
          })}
        </ul>
      )}

      {trading !== null && (
        <TradeDialog key={trading.id} player={trading} onClose={() => setTrading(null)} />
      )}
    </section>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
