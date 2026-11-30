import { templateOf, type Job } from '../../../core/dispatch';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { formatCountdown } from '../../../core/time';
import { Button } from '../../components/Button';
import { Clip } from '../../components/Clip';
import { CreatureArt } from '../../components/CreatureArt';
import { RarityStamp } from '../../components/RarityStamp';
import { chanceText, difficultyName, difficultyRarity, isReady } from './dispatch-view';
import styles from './JobCard.module.css';

export interface JobCardProps {
  job: Job;
  /** 派出去的几只（页面按 uid 从收藏里找好）。 */
  crew: readonly Individual[];
  /** 游戏时钟的现在，倒计时和到点判断都用它。 */
  now: number;
  /** 点「收工」（到点之后出现）。 */
  onSettle: () => void;
  /** 点「叫回来」（页面先确认）。 */
  onRecall: () => void;
}

/**
 * 进行中的一张工单（11 文档 W34 ①）：工单名、难度章、派出去的几只小立绘和名字、成功率；
 * 没到点是倒计时，到点了换成「收工」主按钮；右下角「叫回来」。
 */
export function JobCard({ job, crew, now, onSettle, onRecall }: JobCardProps) {
  const { ticket } = job;
  const ready = isReady(job, now);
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

      <ul className={styles.crew}>
        {crew.map((member) => {
          const creature = findCreature(member.creatureId);
          return (
            <li key={member.uid} className={styles.member}>
              <span className={styles.art}>
                <CreatureArt
                  id={creature.id}
                  size={creature.size}
                  state="normal"
                  shiny={member.shiny}
                  stage={member.stage}
                  scaleBySize={false}
                />
              </span>
              <span className={styles.memberName}>{creature.name}</span>
            </li>
          );
        })}
      </ul>

      <div className={styles.meta}>
        <span>
          成功率 <span className={styles.chance}>{chanceText(job.chance)}</span>
        </span>
        {ready ? (
          <Button variant="primary" onClick={onSettle}>
            收工
          </Button>
        ) : (
          <span>
            还有 <span className={styles.left}>{formatCountdown(job.endsAt - now)}</span>
          </span>
        )}
      </div>

      <div className={styles.foot}>
        <Button size="sm" onClick={onRecall}>
          叫回来
        </Button>
      </div>
    </article>
  );
}
