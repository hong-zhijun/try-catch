import type { SaveV10 } from '../../../core/save';
import { bagSections } from '../bag/bag-view';
import { countText } from '../encounter/catch-block-view';
import { DeskBlock } from './DeskBlock';
import styles from './BagBlock.module.css';

export interface BagBlockProps {
  save: SaveV10;
  className?: string;
}

/** 工作台的「背包」：手上有的道具一排小图标带数量，整块链接到背包弹窗。 */
export function BagBlock({ save, className }: BagBlockProps) {
  const items = bagSections(save).flatMap((section) => section.items);
  return (
    <DeskBlock className={className} title="背包" href="#/bag" hint="打开 →">
      {items.length === 0 ? (
        <p className={styles.none}>空的</p>
      ) : (
        <p className={styles.items}>
          {items.map((item) => (
            <span key={item.key} className={styles.item} title={item.name}>
              <img className={styles.icon} src={item.icon} alt={item.name} draggable={false} />
              <span className="num">{countText(item.count)}</span>
            </span>
          ))}
        </p>
      )}
    </DeskBlock>
  );
}
