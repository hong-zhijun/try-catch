import { useEffect, useState } from 'react';
import { versionOf } from '../../core/individual';
import { findCreature } from '../../core/spawn';
import { formatMonthDayTime, localParts } from '../../core/time';
import { isUnreachable } from '../../net/api';
import { apiClient, syncEngine } from '../../net/services';
import type {
  BattleSummary,
  PublicIndividual,
  TradesResponse,
  TradeStatus,
  TradeView,
} from '../../shared/api';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { CreatureArt } from '../components/CreatureArt';
import { Modal } from '../components/Modal';
import { ResultStamp } from '../components/ResultStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { navigate } from '../router';
import { viewResult } from './battle-result';
import styles from './InboxPage.module.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; battles: BattleSummary[] }
  | { status: 'error'; message: string; unreachable: boolean };

type TradeState =
  | { status: 'loading' }
  | { status: 'ready'; trades: TradesResponse }
  | { status: 'error'; message: string };

const HOUR_MS = 60 * 60 * 1000;

/** 交换请求结束的结果文字（C4，4.3）。 */
const RESULT_TEXT: Record<Exclude<TradeStatus, 'pending'>, string> = {
  accepted: '已完成',
  declined: '被拒绝',
  cancelled: '已撤回',
  expired: '已过期',
  failed: '已失效',
};

/**
 * 收件箱（C3、C4，4.3、4.4，档案室风格的公文收发）。
 * 上面是「交换请求」：别人发给我的（同意 / 拒绝，同意前弹红头文件确认）、我发出的（撤回）、
 * 最近结束的（7 天内，收在「查看最近结束的」里）。下面是「战报」：每行一个，点一行跳到回放。
 */
export function InboxPage() {
  const me = useSession((s) => s.user);
  const unread = useSession((s) => s.unreadBattles);
  const pendingTrades = useSession((s) => s.pendingTrades);
  const now = useGame((s) => s.now);
  const toast = useToast();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [trades, setTrades] = useState<TradeState>({ status: 'loading' });
  /** 操作后 +1，重新读取两个列表。 */
  const [reloadKey, setReloadKey] = useState(0);
  /** 正在处理的交换请求编号（按钮置灰，防止连点）。 */
  const [busy, setBusy] = useState<number | null>(null);
  /** 等待确认的「同意」（红头文件）；null 表示没有打开。 */
  const [confirming, setConfirming] = useState<TradeView | null>(null);
  const [showEnded, setShowEnded] = useState(false);

  // 打开时取一次；未读数变化（轮询发现新战报）时也重新取，列表跟着更新
  useEffect(() => {
    let cancelled = false;
    apiClient.battles().then(
      (battles) => {
        if (!cancelled) setState({ status: 'ready', battles });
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
    return () => {
      cancelled = true;
    };
  }, [unread, reloadKey]);

  // 交换请求：打开时取一次；待回应的数量变化（轮询发现新请求）或操作之后重新取
  useEffect(() => {
    let cancelled = false;
    apiClient.trades().then(
      (result) => {
        if (!cancelled) setTrades({ status: 'ready', trades: result });
      },
      (error: unknown) => {
        if (!cancelled) setTrades({ status: 'error', message: messageOf(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pendingTrades, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  /** 拒绝或撤回：调接口，失败弹 Toast，然后刷新列表。 */
  const finish = async (trade: TradeView, action: () => Promise<void>, failTitle: string) => {
    setBusy(trade.id);
    try {
      await action();
    } catch (error) {
      toast({ type: 'error', title: failTitle, text: messageOf(error) });
    } finally {
      setBusy(null);
      reload();
    }
  };

  /**
   * 同意（S24）：先 flush()，服务器照云端存档互换并投两张交付单；同意方的这张当场应用（applyDeliveries：
   * 应用、Toast、进化演出、上传、确认）。Toast 和进化演出由同步引擎的 onDelivered 负责。
   */
  const accept = async (trade: TradeView) => {
    setConfirming(null);
    setBusy(trade.id);
    try {
      await syncEngine.flush();
      const result = await apiClient.acceptTrade(trade.id);
      await syncEngine.applyDeliveries([result.delivery]);
    } catch (error) {
      toast({ type: 'error', title: '交换没有完成', text: messageOf(error) });
    } finally {
      setBusy(null);
      reload();
    }
  };

  const incoming = trades.status === 'ready' ? trades.trades.incoming : [];
  const outgoing = trades.status === 'ready' ? trades.trades.outgoing : [];
  const incomingPending = incoming.filter((trade) => trade.status === 'pending');
  const outgoingPending = outgoing.filter((trade) => trade.status === 'pending');
  const ended = [...incoming, ...outgoing]
    .filter((trade) => trade.status !== 'pending')
    .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));

  return (
    <section className={styles.page} aria-labelledby="inbox-title">
      <h2 id="inbox-title" className={styles.title}>
        收件箱
      </h2>

      <h3 className={styles.cap}>交换请求</h3>
      {trades.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {trades.status === 'error' && <p className={styles.notice}>{trades.message}</p>}
      {trades.status === 'ready' && (
        <>
          {/* 两边都没有进行中的请求时只写一行；有的那边才出小标题 */}
          {incomingPending.length === 0 && outgoingPending.length === 0 && (
            <p className={styles.notice}>没有进行中的交换</p>
          )}
          {incomingPending.length > 0 && <h4 className={styles.sub}>别人发给我的</h4>}
          {incomingPending.length > 0 && (
            <ul className={styles.list}>
              {incomingPending.map((trade) => {
                const bothThere = trade.give !== null && trade.want !== null;
                const hours = Math.max(1, Math.ceil((trade.expiresAt - now) / HOUR_MS));
                return (
                  <li key={trade.id} className={styles.trade}>
                    <div className={styles.pair}>
                      <Piece ind={trade.give} />
                      <span className={styles.arrow} aria-hidden="true">
                        ⇄
                      </span>
                      <Piece ind={trade.want} />
                    </div>
                    <div className={styles.body}>
                      <p className={styles.text}>
                        {bothThere
                          ? `${trade.from.name} 想用 ${labelOf(trade.give)} 换你的 ${labelOf(trade.want)}`
                          : '有一方的精灵已经不在了'}
                      </p>
                      <time className={cx('num', styles.when)}>还剩 {hours} 小时</time>
                    </div>
                    <div className={styles.actions}>
                      {bothThere && (
                        <Button
                          variant="primary"
                          disabled={busy !== null}
                          onClick={() => setConfirming(trade)}
                        >
                          同意
                        </Button>
                      )}
                      <Button
                        disabled={busy !== null}
                        onClick={() =>
                          void finish(trade, () => apiClient.declineTrade(trade.id), '没有拒绝成功')
                        }
                      >
                        拒绝
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {outgoingPending.length > 0 && <h4 className={styles.sub}>我发出的</h4>}
          {outgoingPending.length > 0 && (
            <ul className={styles.list}>
              {outgoingPending.map((trade) => (
                <li key={trade.id} className={styles.trade}>
                  <div className={styles.pair}>
                    <Piece ind={trade.give} />
                    <span className={styles.arrow} aria-hidden="true">
                      ⇄
                    </span>
                    <Piece ind={trade.want} />
                  </div>
                  <div className={styles.body}>
                    <p className={styles.text}>
                      {trade.give !== null && trade.want !== null
                        ? `你用 ${labelOf(trade.give)} 换 ${trade.to.name} 的 ${labelOf(trade.want)} · 等待回应`
                        : '有一方的精灵已经不在了 · 等待回应'}
                    </p>
                  </div>
                  <div className={styles.actions}>
                    <Button
                      disabled={busy !== null}
                      onClick={() =>
                        void finish(trade, () => apiClient.cancelTrade(trade.id), '没有撤回成功')
                      }
                    >
                      撤回
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            className={styles.toggle}
            aria-expanded={showEnded}
            onClick={() => setShowEnded((on) => !on)}
          >
            {showEnded ? '收起最近结束的' : '查看最近结束的'}
          </button>
          {showEnded &&
            (ended.length === 0 ? (
              <p className={styles.notice}>最近 7 天没有结束的请求</p>
            ) : (
              <ul className={styles.ended}>
                {ended.map((trade) => (
                  <li key={`${trade.id}-${trade.from.id}`} className={styles.endedRow}>
                    {/* 只写是谁和谁的请求：结束后两只精灵可能已经换了主人，服务器给的是现在的数据，不写名字 */}
                    <span className={styles.text}>
                      {trade.from.id === me?.id
                        ? `你发给 ${trade.to.name} 的交换请求`
                        : `${trade.from.name} 发给你的交换请求`}
                    </span>
                    <span className={cx('hand', styles.result)}>
                      {resultTextOf(trade.status)}
                    </span>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}

      <h3 className={styles.cap}>战报</h3>
      {state.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {state.status === 'error' && (
        <p className={styles.notice}>
          {state.unreachable ? '连不上服务器，稍后再试' : state.message}
        </p>
      )}
      {state.status === 'ready' && state.battles.length === 0 && (
        <p className={styles.notice}>还没有战报</p>
      )}
      {state.status === 'ready' && state.battles.length > 0 && me !== null && (
        <ul className={styles.list}>
          {state.battles.map((battle) => {
            const mine = battle.attacker.id === me.id;
            const text = mine
              ? `你挑战了 ${battle.defender.name}`
              : `${battle.attacker.name} 挑战了你`;
            return (
              <li key={battle.id}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => navigate(`/battle/${battle.id}`)}
                >
                  <span className={styles.dot} aria-label={battle.unread ? '未读' : undefined}>
                    {battle.unread && <i className={styles.unread} aria-hidden="true" />}
                  </span>
                  <span className={styles.body}>
                    <span className={styles.text}>{text}</span>
                    <time className={cx('num', styles.when)}>{formatMonthDayTime(battle.at)}</time>
                  </span>
                  <ResultStamp result={viewResult(battle, me.id)} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {confirming !== null && (
        <Modal
          open
          variant="notice"
          title="确认交换"
          signer="捕获登记处"
          date={dateText(now)}
          onClose={() => setConfirming(null)}
          footer={
            <>
              <Button onClick={() => setConfirming(null)}>再想想</Button>
              <Button variant="primary" onClick={() => void accept(confirming)}>
                确认交换
              </Button>
            </>
          }
        >
          <p>
            同意后你的 {labelOf(confirming.want)} 会换给 {confirming.from.name}，不能撤销。
          </p>
        </Modal>
      )}
    </section>
  );
}

/** 一只精灵的小立绘和版本号；没有（已经不在了）时写「已不在」。 */
function Piece({ ind }: { ind: PublicIndividual | null }) {
  if (ind === null) {
    return <span className={cx('hand', styles.gone)}>已不在</span>;
  }
  const creature = findCreature(ind.creatureId);
  return (
    <span className={styles.piece}>
      <span className={styles.thumb}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={ind.shiny}
          stage={ind.stage}
          scaleBySize={false}
        />
      </span>
      <span className={cx('num', styles.ver)}>{versionOf(ind.level, ind.stage)}</span>
    </span>
  );
}

/** 「v0.5 警告虫」这样的文字（版本号在前，和交换确认的写法一致）；已经不在了写「一只已经不在的精灵」。 */
function labelOf(ind: PublicIndividual | null): string {
  if (ind === null) {
    return '一只已经不在的精灵';
  }
  return `${versionOf(ind.level, ind.stage)} ${findCreature(ind.creatureId).name}`;
}

function resultTextOf(status: TradeStatus): string {
  return status === 'pending' ? '等待回应' : RESULT_TEXT[status];
}

/** 红头文件的落款日期，按游戏时间写。 */
function dateText(now: number): string {
  const [year, month, day] = localParts(now).date.split('-').map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
