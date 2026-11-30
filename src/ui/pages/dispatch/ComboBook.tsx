import { dispatchCombos } from '../../../data/dispatch';
import { cx } from '../../cx';
import { comboView, foundCount } from './dispatch-view';
import styles from './ComboBook.module.css';

export interface ComboBookProps {
  /** 已经发现过的组合编号（存档里的 dispatch.found）。 */
  found: readonly string[];
}

/**
 * 组合彩蛋（11 文档 W26）：页面底部一栏。顶上「已发现 N / 总数」，下面一格一个组合：
 * 发现过的写名字、成员和那句描述；没发现的灰色写「？？？ · 要 N 只」。
 */
export function ComboBook({ found }: ComboBookProps) {
  const count = foundCount(found);
  return (
    <section aria-label="组合彩蛋" className={styles.section}>
      <header className={styles.head}>
        <h2 className={styles.sub}>组合彩蛋</h2>
        <span className={styles.count}>
          已发现 <span className={styles.num}>{count.found} / {count.total}</span>
        </span>
      </header>
      <ul className={styles.grid}>
        {dispatchCombos.map((combo) => {
          const view = comboView(combo, found.includes(combo.id));
          return (
            <li key={combo.id} className={cx(styles.cell, !view.found && styles.unknown)}>
              {view.found ? (
                <>
                  <p className={styles.title}>{view.title}</p>
                  <p className={styles.members}>{view.members}</p>
                  <p className={styles.text}>{view.text}</p>
                </>
              ) : (
                <p className={styles.title}>
                  {view.title} · 要 <span className={styles.num}>{view.need}</span> 只
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
