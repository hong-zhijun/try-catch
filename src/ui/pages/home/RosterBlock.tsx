import type { SaveV10 } from '../../../core/save';
import { mergeableSpecies, speciesCount } from '../roster/roster';
import { DeskBlock } from './DeskBlock';
import styles from './RosterBlock.module.css';

export interface RosterBlockProps {
  save: SaveV10;
  /** 交换中的个体（S23）：不能当合并目标和材料。 */
  locked: readonly string[];
  className?: string;
}

/**
 * 工作台的「花名册」（09 R29、R53）：在职几只、几种；有几种凑够材料能合并。整块链接到花名册。
 */
export function RosterBlock({ save, locked, className }: RosterBlockProps) {
  const mergeable = mergeableSpecies(save, locked);
  return (
    <DeskBlock className={className} title="花名册" href="#/roster" hint="打开 →">
      <p className={styles.line}>
        在职 <span className="num">{save.collection.length}</span> 只 ·{' '}
        <span className="num">{speciesCount(save.collection)}</span> 种
      </p>
      <p className={mergeable > 0 ? styles.dupes : styles.quiet}>
        {mergeable > 0 ? `${mergeable} 种可以合并` : '暂时没有能合并的'}
      </p>
    </DeskBlock>
  );
}
