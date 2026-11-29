import type { ReactNode } from 'react';
import { Clip } from '../../components/Clip';
import { cx } from '../../cx';
import styles from './DeskBlock.module.css';

export interface DeskBlockProps {
  title: string;
  /** 标题旁的印章红数字徽标；0 或不给时不显示。 */
  badge?: number;
  /** 标题右边的小字或链接。 */
  aside?: ReactNode;
  /** 给了 href 时整个区块是一个链接：电脑端悬停时纸张上浮，标题行右边写去向提示。 */
  href?: string;
  /** 去向提示，例如「打开 →」；只在有 href 时显示。 */
  hint?: string;
  /** 网格位置和顺序用的类名（工作台的 CSS 给）。 */
  className?: string;
  children?: ReactNode;
}

/**
 * 工作台上的一张白纸（U1 3.2）：左上角夹回形针，头部是标题、徽标和小字，下面一条分隔线，然后是内容。
 * 给了 href 时整个区块是一个链接。楼层巡查不是链接（它里面有按钮），用 DeskBlock 不给 href。
 */
export function DeskBlock({ title, badge, aside, href, hint, className, children }: DeskBlockProps) {
  const head = (
    <header className={styles.head}>
      <h2 className={styles.title}>{title}</h2>
      {badge !== undefined && badge > 0 && <span className={styles.badge}>{badge}</span>}
      {aside !== undefined && <span className={styles.aside}>{aside}</span>}
      {href !== undefined && hint !== undefined && <span className={styles.hint}>{hint}</span>}
    </header>
  );

  if (href !== undefined) {
    return (
      <a className={cx(styles.block, styles.link, className)} href={href}>
        <Clip className={styles.clip} />
        {head}
        <div className={styles.body}>{children}</div>
      </a>
    );
  }

  return (
    <section className={cx(styles.block, className)}>
      <Clip className={styles.clip} />
      {head}
      <div className={styles.body}>{children}</div>
    </section>
  );
}
