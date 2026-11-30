import type { Requirement } from '../../../core/dispatch';
import { cx } from '../../cx';
import { FamilyLabel } from '../../components/FamilyLabel';
import { RarityStamp } from '../../components/RarityStamp';
import { levelText, traitText } from './dispatch-view';
import styles from './RequirementList.module.css';

export interface RequirementListProps {
  reqs: readonly Requirement[];
  /** 给了就在每条前面写勾或叉（派人弹窗，随选人变化）；不给就只写要求（工单卡片）。 */
  marks?: readonly boolean[];
}

/** 要求清单（11 文档 W10）：每条一行，族群用 FamilyLabel，稀有度用 RarityStamp。 */
export function RequirementList({ reqs, marks }: RequirementListProps) {
  return (
    <ul className={styles.list}>
      {reqs.map((req, index) => {
        const met = marks?.[index];
        return (
          <li key={index} className={styles.item}>
            {met !== undefined && (
              <span
                className={cx(styles.mark, met ? styles.met : styles.unmet)}
                aria-label={met ? '满足' : '不满足'}
              >
                {met ? '✓' : '✗'}
              </span>
            )}
            <RequirementText req={req} />
          </li>
        );
      })}
    </ul>
  );
}

function RequirementText({ req }: { req: Requirement }) {
  switch (req.kind) {
    case 'family':
      return (
        <>
          要 <span className="num">{req.count}</span> 只 <FamilyLabel family={req.family} />
        </>
      );
    case 'level':
      return <>{levelText(req.level)}</>;
    case 'rarity':
      return (
        <>
          至少一只 <RarityStamp rarity={req.rarity} /> 以上
        </>
      );
    case 'trait':
      return <>{traitText(req.trait)}</>;
  }
}
