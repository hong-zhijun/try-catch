import { useEffect, useState } from 'react';
import type { Job, SettleReport, Ticket } from '../../core/dispatch';
import type { GrowthReport } from '../../core/growth';
import { gameDay } from '../../core/supply';
import { dispatchConfig } from '../../data/dispatch';
import { evolutionQueue } from '../../state/evolution-queue';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { useToast } from '../components/toast/useToast';
import { AssignDialog } from './dispatch/AssignDialog';
import { ComboBook } from './dispatch/ComboBook';
import { JobCard } from './dispatch/JobCard';
import { SettleDialog } from './dispatch/SettleDialog';
import { TicketCard } from './dispatch/TicketCard';
import {
  ALL_TAKEN_TEXT,
  crewOf,
  evolutionNotices,
  handsFull,
} from './dispatch/dispatch-view';
import styles from './DispatchPage.module.css';

/** 收工的结果：结果弹窗用。 */
interface Settled {
  report: SettleReport;
  growth: GrowthReport[];
}

/**
 * 派遣（11 文档 W34）：整页，和道馆同级。页头右边是「进行中 N / 2」；下面三段：进行中（到点了换成「收工」）、
 * 今天的工单（「派人」开派人弹窗）、组合彩蛋。打开时补抽今天的工单（W1、W14）。
 */
export function DispatchPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const refreshDispatch = useGame((s) => s.refreshDispatch);
  const recallDispatch = useGame((s) => s.recallDispatch);
  const settleDispatch = useGame((s) => s.settleDispatch);
  const toast = useToast();
  /** 正在派人的工单；null 表示没有打开派人弹窗。 */
  const [assigning, setAssigning] = useState<Ticket | null>(null);
  /** 正在确认叫回来的那张；null 表示没有打开确认框。 */
  const [recalling, setRecalling] = useState<Job | null>(null);
  /** 刚收工的结果；null 表示没有打开结果弹窗。 */
  const [settled, setSettled] = useState<Settled | null>(null);

  // 挂载时补抽今天的工单（W1、W14）；页面开着过了 6:00 也要换成新的一天的工单，所以游戏日变了再调一次。不在渲染里改状态
  const day = gameDay(now);
  useEffect(() => {
    refreshDispatch();
  }, [refreshDispatch, day]);

  const { jobs, board, found } = save.dispatch;
  const full = handsFull(save);

  /** 收工（W2、W16）：到点才能收，不能收时用 Toast 写原因，结果弹窗照常打开。 */
  const settle = (ticketId: string) => {
    const result = settleDispatch(ticketId);
    if ('error' in result) {
      toast({ type: 'error', title: '还不能收工', text: result.error });
      return;
    }
    setSettled(result);
  };

  /** 叫回来（W17）：确认之后执行。 */
  const recall = (job: Job) => {
    setRecalling(null);
    const result = recallDispatch(job.ticket.id);
    if (result !== null) {
      toast({ type: 'error', title: '叫不回来', text: result.error });
    }
  };

  /** 关掉结果弹窗：进化的个体交给进化队列，依次弹进化窗口（W19，同道馆的做法）。 */
  const closeSettled = () => {
    if (settled !== null) {
      const notices = evolutionNotices(settled.growth, save.collection);
      if (notices.length > 0) {
        evolutionQueue.getState().push(notices);
      }
    }
    setSettled(null);
  };

  return (
    <section className={styles.page} aria-label="派遣">
      <PageHead
        title="派遣"
        extra={
          <span className={styles.count}>
            进行中 <span className="num">{jobs.length} / {dispatchConfig.maxJobs}</span>
          </span>
        }
      />

      {jobs.length > 0 && (
        <section className={styles.section} aria-label="进行中">
          <h2 className={styles.sub}>进行中</h2>
          <ul className={styles.grid}>
            {jobs.map((job) => (
              <li key={job.ticket.id}>
                <JobCard
                  job={job}
                  crew={crewOf(save, job)}
                  now={now}
                  onSettle={() => settle(job.ticket.id)}
                  onRecall={() => setRecalling(job)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section} aria-label="今天的工单">
        <h2 className={styles.sub}>今天的工单</h2>
        {board.length === 0 ? (
          <p className={styles.empty}>{ALL_TAKEN_TEXT}</p>
        ) : (
          <ul className={styles.grid}>
            {board.map((ticket) => (
              <li key={ticket.id}>
                <TicketCard
                  ticket={ticket}
                  full={full}
                  onAssign={() => setAssigning(ticket)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.section}>
        <ComboBook found={found} />
      </div>

      {assigning !== null && (
        <AssignDialog ticket={assigning} onClose={() => setAssigning(null)} />
      )}

      {recalling !== null && (
        <Modal
          open
          title="叫回来？"
          onClose={() => setRecalling(null)}
          footer={
            <>
              <Button onClick={() => setRecalling(null)}>算了</Button>
              <Button variant="primary" onClick={() => recall(recalling)}>
                叫回来
              </Button>
            </>
          }
        >
          <p>叫回来什么都拿不到，这张工单也作废。</p>
        </Modal>
      )}

      {settled !== null && (
        <SettleDialog report={settled.report} growth={settled.growth} onClose={closeSettled} />
      )}
    </section>
  );
}
