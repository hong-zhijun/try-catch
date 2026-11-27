import { cx } from '../cx';
import styles from './HpBar.module.css';

export interface HpBarProps {
  hp: number;
  max: number;
}

/**
 * 体力条（D30）：一条细长白纸条，填充宽度 = hp / max，剩余 >50% 用蓝笔色，25%–50% 用荧光笔黄，<25% 用印章红。
 * 右侧等宽字写 `42 / 60 HP`。全部用 span，可以放进按钮里。
 */
export function HpBar({ hp, max }: HpBarProps) {
  const shown = Math.min(Math.max(hp, 0), max);
  const ratio = max > 0 ? shown / max : 0;
  const tone = ratio > 0.5 ? styles.high : ratio >= 0.25 ? styles.mid : styles.low;

  return (
    <span className={styles.hp}>
      <span className={styles.track} role="meter" aria-label="体力" aria-valuemin={0} aria-valuemax={max} aria-valuenow={shown}>
        <span className={cx(styles.fill, tone)} style={{ width: `${ratio * 100}%` }} />
      </span>
      <span className={styles.text}>
        {shown} / {max} HP
      </span>
    </span>
  );
}
