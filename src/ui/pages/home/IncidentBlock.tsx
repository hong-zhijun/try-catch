import { findIncidentBoss, incidentTitleOf } from '../../../core/incident';
import type { IncidentSummary } from '../../../shared/api';
import { CreatureArt } from '../../components/CreatureArt';
import { ProgressBar } from '../../components/ProgressBar';
import { hpText } from '../incident/incident-view';
import { DeskBlock } from './DeskBlock';
import styles from './IncidentBlock.module.css';

export interface IncidentBlockProps {
  /** 进行中的事故（同步时带回来的摘要）；没有为 null。 */
  incident: IncidentSummary | null;
  className?: string;
}

/**
 * 工作台的「线上事故」：有进行中的事故时，左边 Boss 小立绘，右边事故名、全楼共用的血条和剩多少；
 * 没有时只写一行。整块链接到线上事故页。
 */
export function IncidentBlock({ incident, className }: IncidentBlockProps) {
  return (
    <DeskBlock className={className} title="线上事故" href="#/incident" hint="打开 →">
      {incident === null ? (
        <p className={styles.quiet}>暂时没有事故</p>
      ) : (
        <div className={styles.row}>
          <div className={styles.art}>
            <CreatureArt
              id={findIncidentBoss(incident.bossId).creatureId}
              size="large"
              state="normal"
            />
          </div>
          <div className={styles.info}>
            <p className={styles.title}>{incidentTitleOf(incident.bossId)}</p>
            <ProgressBar
              className={styles.bar}
              value={Math.max(0, incident.maxHp - incident.damage)}
              max={incident.maxHp}
              label="事故血条"
            />
            <span className={styles.hp}>{hpText(incident.maxHp, incident.damage)}</span>
          </div>
        </div>
      )}
    </DeskBlock>
  );
}
