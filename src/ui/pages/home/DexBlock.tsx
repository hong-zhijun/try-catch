import { ProgressBar } from '../../components/ProgressBar';
import { cx } from '../../cx';
import { DeskBlock } from './DeskBlock';
import styles from './DexBlock.module.css';

export interface DexBlockProps {
  caught: number;
  lts: number;
  total: number;
  className?: string;
}

/** 工作台的「图鉴档案柜」（U1 3.4）：已收集的进度条，下一行是 LTS 收集；整块链接到图鉴。 */
export function DexBlock({ caught, lts, total, className }: DexBlockProps) {
  return (
    <DeskBlock className={className} title="图鉴档案柜" href="#/dex" hint="打开 →">
      <div className={styles.prog}>
        <span>
          已收集 <span className="num">{caught} / {total}</span>
        </span>
        <ProgressBar value={caught} max={total} label="收集进度" />
      </div>
      <p className={cx('num', styles.lts)}>{`LTS 收集 ${lts} / ${total}`}</p>
    </DeskBlock>
  );
}
