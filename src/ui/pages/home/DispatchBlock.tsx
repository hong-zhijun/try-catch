import { useEffect } from 'react';
import { gameDay } from '../../../core/supply';
import type { SaveV10 } from '../../../core/save';
import { dispatchConfig } from '../../../data/dispatch';
import { useGame } from '../../../state/game-store';
import { dispatchBlockView } from '../dispatch/dispatch-view';
import { DeskBlock } from './DeskBlock';
import styles from './DispatchBlock.module.css';

export interface DispatchBlockProps {
  save: SaveV10;
  /** 游戏时钟的现在，倒计时用它。 */
  now: number;
  className?: string;
}

/**
 * 工作台的「派遣」（11 文档 W33）：徽标是能收工的张数；正文按状态写：有能收工的写「可以收工 N 张」（红字），
 * 否则有进行中的写「进行中 N / 2」和最早一张的倒计时，否则写今天还有几张工单，都接了写「今天的工单都接了」。
 * 整块链接到派遣页。挂载时补抽今天的工单（W1、W14）。
 */
export function DispatchBlock({ save, now, className }: DispatchBlockProps) {
  const refreshDispatch = useGame((s) => s.refreshDispatch);
  // 挂载时补抽；工作台开着过了 6:00 也要换成新的一天的工单，所以游戏日变了再调一次
  const day = gameDay(now);
  useEffect(() => {
    refreshDispatch();
  }, [refreshDispatch, day]);

  const view = dispatchBlockView(save, now);
  return (
    <DeskBlock
      className={className}
      title="派遣"
      badge={view.kind === 'ready' ? view.ready : 0}
      href="#/dispatch"
      hint="打开 →"
    >
      {view.kind === 'ready' && (
        <p className={styles.ready}>
          可以收工 <span className="num">{view.ready}</span> 张
        </p>
      )}
      {view.kind === 'working' && (
        <>
          <p className={styles.line}>
            进行中 <span className="num">{view.jobs} / {dispatchConfig.maxJobs}</span>
          </p>
          <p className={styles.countdown}>
            最早一张还有 <span className="num">{view.countdown}</span>
          </p>
        </>
      )}
      {view.kind === 'board' && (
        <p className={styles.line}>
          今天还有 <span className="num">{view.left}</span> 张工单
        </p>
      )}
      {view.kind === 'done' && <p className={styles.quiet}>今天的工单都接了</p>}
    </DeskBlock>
  );
}
