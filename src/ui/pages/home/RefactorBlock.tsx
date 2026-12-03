import { pairsLeft } from '../../../core/refactor';
import type { SaveV10 } from '../../../core/save';
import { refactorConfig } from '../../../data/refactor-config';
import { useGame } from '../../../state/game-store';
import { DeskBlock } from './DeskBlock';
import styles from './RefactorBlock.module.css';

export interface RefactorBlockProps {
  save?: SaveV10;
  now?: number;
  className?: string;
}

/**
 * 工作台的「重构工坊」（v0.6）：展示今日剩余结对次数与复用点，整块链接到重构工坊页。
 */
export function RefactorBlock({ save: saveProp, now: nowProp, className }: RefactorBlockProps) {
  const storeSave = useGame((s) => s.save);
  const storeNow = useGame((s) => s.now);
  const save = saveProp ?? storeSave;
  const now = nowProp ?? storeNow;
  const left = pairsLeft(save, now);

  return (
    <DeskBlock className={className} title="重构工坊" href="#/refactor" hint="打开 →">
      <p className={left > 0 ? styles.line : styles.quiet}>
        结对剩余{' '}
        <span className="num">
          {left} / {refactorConfig.dailyPairs}
        </span>{' '}
        次 · 复用点 <span className="num">{save.supplies.points}</span>
      </p>
    </DeskBlock>
  );
}
