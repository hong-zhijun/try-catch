import { useEffect } from 'react';
import { archeologyBlockView, ensureArcheologyBoard } from '../../../core/archeology';
import type { SaveV10 } from '../../../core/save';
import { gameDay } from '../../../core/supply';
import { useGame } from '../../../state/game-store';
import { DeskBlock } from './DeskBlock';
import styles from './ArcheologyBlock.module.css';

export interface ArcheologyBlockProps {
  save?: SaveV10;
  now?: number;
  className?: string;
}

/**
 * 工作台的「祖传考古」（v0.6）：显示当前扇区的遗产挖掘进度与剩余 git blame 探针数。
 * 挂载及跨游戏日时自动初始化当日免费盘面。
 */
export function ArcheologyBlock({
  save: propSave,
  now: propNow,
  className,
}: ArcheologyBlockProps) {
  const storeSave = useGame((s) => s.save);
  const storeNow = useGame((s) => s.now);
  const mutateSave = useGame((s) => s.mutateSave);

  const save = propSave ?? storeSave;
  const now = propNow ?? storeNow;
  const day = gameDay(now);

  useEffect(() => {
    mutateSave((s, n, r) => ({ save: ensureArcheologyBoard(s, n, r), result: null }));
  }, [mutateSave, day]);

  const view = archeologyBlockView(save, now);
  const hasActiveRun = view.probes > 0 && view.dugTreasures < view.totalTreasures;
  const allCleared = view.dugTreasures >= view.totalTreasures;

  return (
    <DeskBlock
      className={className}
      title="祖传考古"
      badge={hasActiveRun ? view.probes : 0}
      href="#/archeology"
      hint="打开 →"
    >
      {hasActiveRun && (
        <p className={styles.active}>
          遗产 <span className="num">{view.dugTreasures} / {view.totalTreasures}</span> · 探针{' '}
          <span className="num">{view.probes}</span>
        </p>
      )}
      {allCleared && (
        <>
          <p className={styles.cleared}>
            本层遗产已全清 · <span className="num">{view.dugTreasures} / {view.totalTreasures}</span>
          </p>
          {view.extraLeft > 0 && (
            <p className={styles.meta}>
              还可开启 <span className="num">{view.extraLeft}</span> 层扇区
            </p>
          )}
        </>
      )}
      {!hasActiveRun && !allCleared && (
        <>
          <p className={styles.quiet}>
            探针已用完 · 遗产 <span className="num">{view.dugTreasures} / {view.totalTreasures}</span>
          </p>
          {view.extraLeft > 0 && (
            <p className={styles.meta}>
              还可开启 <span className="num">{view.extraLeft}</span> 层扇区
            </p>
          )}
        </>
      )}
    </DeskBlock>
  );
}
