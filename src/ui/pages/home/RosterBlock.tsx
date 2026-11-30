import { batchArchivePlan } from '../../../core/supply';
import type { SaveV9 } from '../../../core/save';
import { speciesCount } from '../roster/roster';
import { DeskBlock } from './DeskBlock';
import styles from './RosterBlock.module.css';

export interface RosterBlockProps {
  save: SaveV9;
  /** 交换中的个体（S23）：不算进可以归档的重复。 */
  locked: readonly string[];
  className?: string;
}

/**
 * 工作台的「花名册」（09 R29）：在职几只、几种；有能一键归档的重复时写出几只。整块链接到花名册。
 */
export function RosterBlock({ save, locked, className }: RosterBlockProps) {
  const dupes = batchArchivePlan(save, locked).length;
  return (
    <DeskBlock className={className} title="花名册" href="#/roster" hint="打开 →">
      <p className={styles.line}>
        在职 <span className="num">{save.collection.length}</span> 只 ·{' '}
        <span className="num">{speciesCount(save.collection)}</span> 种
      </p>
      <p className={dupes > 0 ? styles.dupes : styles.quiet}>
        {dupes > 0 ? `有 ${dupes} 只重复的可以归档` : '没有要归档的重复'}
      </p>
    </DeskBlock>
  );
}
