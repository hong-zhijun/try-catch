import { DeskBlock } from './DeskBlock';
import styles from './InboxBlock.module.css';

export interface InboxBlockProps {
  /** 未读战报数。 */
  unread: number;
  /** 发给我的、还在等我回应的交换请求数。 */
  pendingTrades: number;
  className?: string;
}

/**
 * 工作台的「收件箱」（U1 3.6）：徽标是未读战报 + 待处理交换（和原来顶栏红点的算法一样）；
 * 正文两行，都为 0 时写「没有要处理的」。整块链接到收件箱。
 */
export function InboxBlock({ unread, pendingTrades, className }: InboxBlockProps) {
  const count = unread + pendingTrades;
  return (
    <DeskBlock className={className} title="收件箱" badge={count} href="#/inbox" hint="打开 →">
      {count === 0 ? (
        <p className={styles.quiet}>没有要处理的</p>
      ) : (
        <ul className={styles.lines}>
          <li>
            未读战报 <span className="num">{unread}</span>
          </li>
          <li>
            待处理交换 <span className="num">{pendingTrades}</span>
          </li>
        </ul>
      )}
    </DeskBlock>
  );
}
