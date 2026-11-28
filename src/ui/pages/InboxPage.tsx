import { useEffect, useState } from 'react';
import { formatMonthDayTime } from '../../core/time';
import { isUnreachable } from '../../net/api';
import { apiClient } from '../../net/services';
import type { BattleSummary } from '../../shared/api';
import { useSession } from '../../state/session-store';
import { ResultStamp } from '../components/ResultStamp';
import { cx } from '../cx';
import { navigate } from '../router';
import { viewResult } from './battle-result';
import styles from './InboxPage.module.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; battles: BattleSummary[] }
  | { status: 'error'; message: string; unreachable: boolean };

/**
 * 收件箱（C3，4.4，档案室风格的公文收发）：小标题「战报」，列出自己参与的战报，新的在前。
 * 每行：「你挑战了 {防守方}」或「{挑战方} 挑战了你」、结果章（从我的角度）、时间，未读的前面有一个小红点。
 * 点一行跳到战报回放。C4 的「交换请求」小节排在战报下面。
 */
export function InboxPage() {
  const me = useSession((s) => s.user);
  const unread = useSession((s) => s.unreadBattles);
  const [state, setState] = useState<LoadState>({ status: 'loading' });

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
  }, [unread]);

  return (
    <section className={styles.page} aria-labelledby="inbox-title">
      <h2 id="inbox-title" className={styles.title}>
        收件箱
      </h2>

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

      {/* C4 会在这里加「交换请求」小节（页面分小节） */}
    </section>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
