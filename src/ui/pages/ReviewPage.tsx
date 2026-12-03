import { useCallback, useEffect, useState } from 'react';
import { findCreature } from '../../core/spawn';
import { bundleText } from '../../core/supply';
import { reviewConfig } from '../../data/review-config';
import { apiClient, syncEngine } from '../../net/services';
import type { ReviewPrView, ReviewResponse } from '../../shared/api';
import { sessionStore, useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { PageHead } from '../components/PageHead';
import { ResultStamp } from '../components/ResultStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import styles from './ReviewPage.module.css';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ReviewResponse };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '读取失败';
}

function syncSessionSummary(data: ReviewResponse): void {
  const pending = data.prs.filter((pr) => pr.status === 'pending').length;
  sessionStore.setState({
    review: { pending, passedToday: data.passedToday },
  });
}

/**
 * 评审台（Code Review，v0.6）：每日 3 张同事精灵提上来的 PR，找准问题行打回或直接 LGTM 合入，下方展示本周首席 Reviewer 榜。
 */
export function ReviewPage() {
  const me = useSession((s) => s.user);
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const [hints, setHints] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const applyData = useCallback((data: ReviewResponse) => {
    setLoaded({ status: 'ready', data });
    syncSessionSummary(data);
    setActiveId((prev) => {
      if (prev !== null && data.prs.some((pr) => pr.id === prev)) {
        return prev;
      }
      return data.prs.find((pr) => pr.status === 'pending')?.id ?? data.prs[0]?.id ?? null;
    });
  }, []);

  const load = useCallback(() => {
    apiClient.review().then(applyData, (error: unknown) => {
      setLoaded({ status: 'error', message: messageOf(error) });
    });
  }, [applyData]);

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setLoaded({ status: 'loading' });
    load();
  };

  const selectPr = (id: string) => {
    setActiveId(id);
    setSelectedLine(null);
  };

  const submitVerdict = async (prId: string, line: number | null) => {
    setBusy(true);
    try {
      const res = await apiClient.submitReview({ prId, line });
      applyData(res);
      setSelectedLine(null);

      if (res.verdict.delivery !== null) {
        setHints((prev) => {
          const next = { ...prev };
          delete next[prId];
          return next;
        });
        void syncEngine.applyDeliveries([res.verdict.delivery]);
      } else if (res.verdict.status === 'pending' && res.verdict.hint !== null) {
        const hintText = res.verdict.hint;
        setHints((prev) => ({ ...prev, [prId]: hintText }));
        toast({ type: 'warn', title: '还没抓准', text: hintText });
      } else if (res.verdict.status === 'failed') {
        setHints((prev) => {
          const next = { ...prev };
          delete next[prId];
          return next;
        });
        toast({ type: 'error', title: '漏审翻车', text: '机会用完了，看看批注复盘一下。' });
      }
    } catch (error) {
      toast({ type: 'error', title: '提交失败', text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };

  const bonusBlocksText = bundleText(reviewConfig.allPassedBlocks);
  const activePr =
    loaded.status === 'ready'
      ? (loaded.data.prs.find((pr) => pr.id === activeId) ?? loaded.data.prs[0] ?? null)
      : null;
  const nextPending =
    loaded.status === 'ready' && activePr !== null
      ? (loaded.data.prs.find((pr) => pr.status === 'pending' && pr.id !== activePr.id) ?? null)
      : null;

  return (
    <section className={styles.page} aria-label="评审台">
      <PageHead title="评审台" />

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
              今日审过 <b>{loaded.data.passedToday}</b> / {loaded.data.prs.length} 单
            </span>
            <span
              className={cx(
                styles.bonusTag,
                loaded.data.allPassedBonusClaimed && styles.bonusDone,
              )}
            >
              {loaded.data.allPassedBonusClaimed
                ? '三单全通奖已领'
                : `三单全通 +${reviewConfig.allPassedPoints} 点${bonusBlocksText === '' ? '' : ` · ${bonusBlocksText}`}`}
            </span>
          </div>

          <div className={styles.prGrid} role="tablist" aria-label="今日待审 PR">
            {loaded.data.prs.map((pr) => {
              const author = findCreature(pr.authorCreatureId);
              const isCurrent = activePr?.id === pr.id;
              return (
                <button
                  key={pr.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={cx(styles.prCard, isCurrent && styles.prCardActive)}
                  onClick={() => selectPr(pr.id)}
                >
                  <div className={styles.prCardTop}>
                    <span className={styles.authorChip}>
                      <span className={styles.avatarBox}>
                        <CreatureArt
                          id={pr.authorCreatureId}
                          size="small"
                          state="normal"
                          scaleBySize={false}
                        />
                      </span>
                      <span className={styles.authorName}>{author.name}</span>
                    </span>
                    {pr.status === 'passed' && (
                      <ResultStamp result="win" label="已审过" className={styles.cardStamp} />
                    )}
                    {pr.status === 'failed' && (
                      <ResultStamp result="lose" label="漏审" className={styles.cardStamp} />
                    )}
                    {pr.status === 'pending' && <span className={styles.pendingStamp}>待审</span>}
                  </div>

                  <p className={styles.prCardTitle}>{pr.title}</p>

                  <div className={styles.prCardFoot}>
                    <span className={styles.branch}>{pr.branch}</span>
                    <span className={styles.triesMeta}>
                      {pr.status === 'passed'
                        ? pr.triesLeft >= pr.maxTries
                          ? '一次过'
                          : '二次过'
                        : `${pr.triesLeft} / ${pr.maxTries} 次`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activePr !== null && (
            <PrWorkspace
              pr={activePr}
              busy={busy}
              selectedLine={selectedLine}
              hint={hints[activePr.id] ?? null}
              hasNextPending={nextPending !== null}
              onToggleLine={(line) =>
                setSelectedLine((prev) => (prev === line ? null : line))
              }
              onSubmit={(line) => void submitVerdict(activePr.id, line)}
              onNextPending={() => {
                if (nextPending !== null) {
                  selectPr(nextPending.id);
                }
              }}
            />
          )}

          <ReviewerBoard board={loaded.data.board} meId={me?.id ?? -1} />
        </>
      )}
    </section>
  );
}

interface PrWorkspaceProps {
  pr: ReviewPrView;
  busy: boolean;
  selectedLine: number | null;
  hint: string | null;
  hasNextPending: boolean;
  onToggleLine: (line: number) => void;
  onSubmit: (line: number | null) => void;
  onNextPending: () => void;
}

function PrWorkspace({
  pr,
  busy,
  selectedLine,
  hint,
  hasNextPending,
  onToggleLine,
  onSubmit,
  onNextPending,
}: PrWorkspaceProps) {
  const author = findCreature(pr.authorCreatureId);
  const pending = pr.status === 'pending';
  const rewardPoints =
    pr.triesLeft >= pr.maxTries ? reviewConfig.firstTryPoints : reviewConfig.secondTryPoints;

  return (
    <article className={styles.workspace}>
      <Clip className={styles.clip} />

      <header className={styles.head}>
        <div className={styles.headMain}>
          <div className={styles.metaRow}>
            <span className={styles.branchBadge}>{pr.branch}</span>
            <span className={styles.authorBadge}>
              <span className={styles.authorAvatarLg}>
                <CreatureArt
                  id={pr.authorCreatureId}
                  size="small"
                  state="normal"
                  scaleBySize={false}
                />
              </span>
              {author.name}
            </span>
          </div>
          <h2 className={styles.title}>{pr.title}</h2>
        </div>

        {pending && (
          <span className={styles.triesPill}>
            余 {pr.triesLeft} / {pr.maxTries} 次
          </span>
        )}
        {pr.status === 'passed' && <ResultStamp result="win" label="已审过" />}
        {pr.status === 'failed' && <ResultStamp result="lose" label="漏审" />}
      </header>

      {pending && hint !== null && <p className={styles.hintBar}>{hint}</p>}

      <div className={styles.codeWindow} role="group" aria-label="PR 代码">
        {pr.lines.map((code, index) => {
          if (pending) {
            const picked = selectedLine === index;
            return (
              <button
                key={index}
                type="button"
                aria-pressed={picked}
                disabled={busy}
                className={cx(styles.codeRow, picked && styles.lineSelected)}
                onClick={() => onToggleLine(index)}
              >
                <span className={styles.gutter}>
                  <span className={styles.marker} aria-hidden="true" />
                  <span>{index + 1}</span>
                </span>
                <code className={styles.codeText}>{code}</code>
              </button>
            );
          }

          const isBug = pr.bugLine === index;
          return (
            <div
              key={index}
              className={cx(styles.codeRowStatic, isBug && styles.lineBug)}
            >
              <span className={styles.gutter}>
                <span className={styles.marker} aria-hidden="true" />
                <span>{index + 1}</span>
              </span>
              <code className={styles.codeText}>{code}</code>
            </div>
          );
        })}
      </div>

      {pending ? (
        <div className={styles.actions}>
          <Button
            variant="primary"
            disabled={busy || selectedLine === null}
            title={selectedLine === null ? '先在上方点选有问题的一行代码' : undefined}
            onClick={() => {
              if (selectedLine !== null) {
                onSubmit(selectedLine);
              }
            }}
          >
            {busy && selectedLine !== null
              ? '提交中…'
              : selectedLine === null
                ? `点选代码行打回 · +${rewardPoints} 点`
                : `打回第 ${selectedLine + 1} 行 · +${rewardPoints} 点`}
          </Button>
          <Button disabled={busy} onClick={() => onSubmit(null)}>
            {busy && selectedLine === null ? '合入中…' : `LGTM 合入 · +${rewardPoints} 点`}
          </Button>
        </div>
      ) : (
        <>
          {pr.verdictNote !== null && (
            <div
              className={cx(
                styles.verdictBar,
                pr.status === 'failed' && styles.verdictFailed,
              )}
            >
              <p className={styles.verdictHead}>
                {pr.bugLine === null ? '干净 PR（无问题行）' : `问题定位：第 ${pr.bugLine + 1} 行`}
              </p>
              <p className={styles.verdictNote}>{pr.verdictNote}</p>
            </div>
          )}
          {hasNextPending && (
            <div className={styles.actions}>
              <Button onClick={onNextPending}>审下一单 →</Button>
            </div>
          )}
        </>
      )}
    </article>
  );
}

function ReviewerBoard({ board, meId }: { board: ReviewResponse['board']; meId: number }) {
  return (
    <section className={styles.boardBlock} aria-label="本周首席 Reviewer 榜">
      <h3 className={styles.boardTitle}>本周首席 Reviewer 榜</h3>
      {board.length === 0 ? (
        <p className={styles.quiet}>本周还没有人审过 PR</p>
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
                审过 {entry.passed} 单 · 一次过 {entry.perfect} 单
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
