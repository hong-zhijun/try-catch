import { templateOf, type Ticket } from '../../../core/dispatch';
import { Button } from '../../components/Button';
import { Clip } from '../../components/Clip';
import { RarityStamp } from '../../components/RarityStamp';
import { difficultyName, difficultyRarity, rewardLine, slotsLine } from './dispatch-view';
import { RequirementList } from './RequirementList';
import styles from './TicketCard.module.css';

export interface TicketCardProps {
  ticket: Ticket;
  /** 手上已经满两张：派人按钮不可用，旁边写「手上活满了」。 */
  full: boolean;
  onAssign: () => void;
}

/**
 * 今天的一张工单（11 文档 W34 ②）：工单名、难度章、时长和人数、要求清单、奖励一行、「派人」按钮。
 */
export function TicketCard({ ticket, full, onAssign }: TicketCardProps) {
  return (
    <article className={styles.card}>
      <Clip className={styles.clip} />
      <header className={styles.head}>
        <h3 className={styles.name}>{templateOf(ticket).name}</h3>
        <RarityStamp
          rarity={difficultyRarity(ticket.difficulty)}
          text={difficultyName(ticket.difficulty)}
        />
      </header>
      <p className={styles.slots}>{slotsLine(ticket)}</p>
      <RequirementList reqs={ticket.reqs} />
      <p className={styles.reward}>{rewardLine(ticket.difficulty)}</p>
      <div className={styles.foot}>
        {full && <span className={styles.full}>手上活满了</span>}
        <Button disabled={full} onClick={onAssign}>
          派人
        </Button>
      </div>
    </article>
  );
}
