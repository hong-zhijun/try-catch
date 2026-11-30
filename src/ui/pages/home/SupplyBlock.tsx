import { blockCount, claimableDays } from '../../../core/supply';
import type { SaveV10 } from '../../../core/save';
import { catchBlocks } from '../../../data/catch-blocks';
import { DeskBlock } from './DeskBlock';
import styles from './SupplyBlock.module.css';

export interface SupplyBlockProps {
  save: SaveV10;
  now: number;
  className?: string;
}

/**
 * 工作台的「领用处」（09 R16）：徽标是现在能领的天数；正文第一行写能不能领、连续第几天，
 * 第二行是有数量的捕获块和复用点。整块链接到领用处弹窗，领用在弹窗里点。
 */
export function SupplyBlock({ save, now, className }: SupplyBlockProps) {
  const days = claimableDays(save, now);
  const limited = catchBlocks.filter((block) => !block.unlimited);
  return (
    <DeskBlock className={className} title="领用处" badge={days} href="#/supply" hint="打开 →">
      <p className={days > 0 ? styles.ready : styles.quiet}>
        {days > 0
          ? `今天的捕获块还没领（${days} 天份）`
          : `今天领过了 · 连续第 ${save.supplies.streak} 天`}
      </p>
      <p className={styles.stock}>
        {limited.map((block) => (
          <span key={block.id}>
            {block.short} <span className="num">×{blockCount(save, block.id)}</span>
          </span>
        ))}
        <span>
          复用点 <span className="num">{save.supplies.points}</span>
        </span>
      </p>
    </DeskBlock>
  );
}
