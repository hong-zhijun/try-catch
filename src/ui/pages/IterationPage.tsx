import { useCallback, useEffect, useState } from 'react';
import { formatMonthDayTime } from '../../core/time';
import { iterationConfig } from '../../data/iteration-config';
import { apiClient } from '../../net/services';
import type { IterationView } from '../../shared/api';
import { useGame } from '../../state/game-store';
import { sessionStore, useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { PageHead } from '../components/PageHead';
import { ProgressBar } from '../components/ProgressBar';
import { cx } from '../cx';
import { remainingText, rewardText } from './iteration/iteration-view';
import styles from './IterationPage.module.css';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; iteration: IterationView | null };

const DAY_MS = 24 * 60 * 60_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '读取失败';
}

/**
 * 版本迭代（v0.4）：全楼每周一个目标，周五 18:00 发版结算。
 * 上面一张迭代卡（标签、进度、参与人数、我的名次），下面是我的贡献明细和贡献榜。
 */
export function IterationPage() {
  const now = useGame((s) => s.now);
  const me = useSession((s) => s.user);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  const apply = useCallback((iteration: IterationView | null) => {
    setLoaded({ status: 'ready', iteration });
    // 工作台横条跟着更新，不用等下一轮轮询
    sessionStore.setState({ iteration });
  }, []);

  const load = useCallback(() => {
    apiClient.iteration().then(
      (result) => apply(result.iteration),
      (error: unknown) => setLoaded({ status: 'error', message: messageOf(error) }),
    );
  }, [apply]);

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setLoaded({ status: 'loading' });
    load();
  };

  return (
    <section className={styles.page} aria-label="版本迭代">
      <PageHead title="版本迭代" />

      {loaded.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {loaded.status === 'error' && (
        <div className={styles.failed}>
          <p className={styles.notice}>{loaded.message}</p>
          <Button onClick={retry}>重试</Button>
        </div>
      )}
      {loaded.status === 'ready' && loaded.iteration === null && (
        <article className={styles.card}>
          <Clip className={styles.clip} />
          <p className={styles.quiet}>下周一开始第一次迭代</p>
        </article>
      )}
      {loaded.status === 'ready' && loaded.iteration !== null && (
        <IterationBody iteration={loaded.iteration} now={now} meId={me?.id ?? -1} />
      )}
    </section>
  );
}

export interface BodyProps {
  iteration: IterationView;
  now: number;
  meId: number;
}

/** 迭代卡和两张表：抽出来方便单测（不碰网络和 store）。 */
export function IterationBody({ iteration, now, meId }: BodyProps) {
  const open = iteration.status === 'open';
  const left = Math.max(0, (open ? iteration.endsAt : iteration.startsAt + 7 * DAY_MS) - now);
  const share =
    iteration.commits === 0 ? 0 : Math.round((iteration.mine.commits / iteration.commits) * 100);
  const weights = iterationConfig.sources;
  const rewardLine =
    iteration.reward === null ? '' : rewardText(iteration.reward.blocks, iteration.reward.points);

  return (
    <>
      <article className={cx(styles.card, !open && styles.ended)}>
        <Clip className={styles.clip} />
        <header className={styles.head}>
          <div className={styles.titleGroup}>
            <h2 className={styles.title}>{iteration.label}</h2>
            <p className={cx(styles.status, open && styles.live)}>
              {open ? `还剩 ${remainingText(left)}` : '已发版'}
            </p>
          </div>
          <span className={styles.count}>
            {iteration.commits}
            <small> / {iteration.target}</small>
          </span>
        </header>

        <ProgressBar
          value={iteration.commits}
          max={iteration.target}
          label="全楼迭代进度"
          className={styles.bar}
        />

        <dl className={styles.facts}>
          <div>
            <dt>参与</dt>
            <dd>{iteration.participants} 人</dd>
          </div>
          <div>
            <dt>{open ? '结算' : '下次'}</dt>
            <dd>
              {open ? formatMonthDayTime(iteration.endsAt) : remainingText(left)}
            </dd>
          </div>
          <div>
            <dt>我的名次</dt>
            <dd>{iteration.mine.rank === null ? '未参与' : `第 ${iteration.mine.rank} 名`}</dd>
          </div>
        </dl>

        {!open && (
          <div className={styles.verdict}>
            <span className={cx(styles.stamp, iteration.achieved === true ? styles.win : styles.lose)}>
              {iteration.achieved === true ? '达成' : '没打满'}
            </span>
            <span className={styles.reward}>
              {iteration.reward === null ? '本周没有提交，没有奖励' : `我的奖励：${rewardLine}`}
            </span>
          </div>
        )}
      </article>

      <section className={styles.block} aria-label="我的贡献">
        <h3 className={styles.sub}>我的贡献</h3>
        <div className={styles.grid}>
          <span className={styles.gridHead}>来源</span>
          <span className={styles.gridHead}>次数</span>
          <span className={styles.gridHead}>折算</span>
          <span className={styles.gridHead}>提交</span>

          <span>抓取</span>
          <span>{iteration.mine.catch} 只</span>
          <span>×{weights.catch}</span>
          <span>{iteration.mine.catch * weights.catch}</span>

          <span>PvP 胜场</span>
          <span>{iteration.mine.pvpWin} 场</span>
          <span>×{weights.pvpWin}</span>
          <span>{iteration.mine.pvpWin * weights.pvpWin}</span>

          <span>事故出战</span>
          <span>{iteration.mine.incident} 次</span>
          <span>×{weights.incident}</span>
          <span>{iteration.mine.incident * weights.incident}</span>

          <span>值班关数</span>
          <span>{iteration.mine.duty} 关</span>
          <span>×{weights.duty}</span>
          <span>{iteration.mine.duty * weights.duty}</span>

          <span className={styles.total}>合计</span>
          <span className={styles.total} />
          <span className={styles.total} />
          <span className={styles.total}>{iteration.mine.commits}</span>
        </div>
        <p className={styles.percent}>占全楼 {share}%</p>
      </section>

      <section className={styles.block} aria-label="贡献榜">
        <h3 className={styles.sub}>贡献榜</h3>
        {iteration.board.length === 0 ? (
          <p className={styles.quiet}>还没有人提交</p>
        ) : (
          <ol className={styles.board}>
            {iteration.board.map((entry) => (
              <li
                key={entry.userId}
                className={cx(styles.row, entry.userId === meId && styles.mine)}
              >
                <span className={styles.rank}>{entry.rank}</span>
                <span className={styles.name}>{entry.name}</span>
                <span className={styles.commits}>{entry.commits}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
