import type { ReactNode } from 'react';
import styles from './PageHead.module.css';

export interface PageHeadProps {
  /** 页面名：「楼层」「图鉴」。 */
  title: string;
  /** 右边可选的东西（手机端图鉴的「筛选」按钮）。 */
  extra?: ReactNode;
}

/**
 * 底层页面的页头（U1 1.3）：左边「← 工位」回工作台，紧跟着页面名，右边留一个可选的插槽。
 * 页头和下面内容的间距按 U1 第 2 节（样式在 PageHead.module.css）。
 */
export function PageHead({ title, extra }: PageHeadProps) {
  return (
    <header className={styles.head}>
      {/* TODO(规则待定): 文档 1.3 写的链接文字是「← 工位」，工作台的名字是「工作台」；照文档写。 */}
      <a className={styles.back} href="#/">
        ← 工位
      </a>
      <h1 className={styles.title}>{title}</h1>
      {extra !== undefined && <div className={styles.extra}>{extra}</div>}
    </header>
  );
}
