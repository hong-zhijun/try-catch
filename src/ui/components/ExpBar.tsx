import { cx } from '../cx';
// 外观和体力条一样（细长白纸条、墨色边框），样式直接复用 HpBar 的 CSS，同 FighterBadge 复用 Badge 的做法
import styles from './HpBar.module.css';

export interface ExpBarProps {
  /** 当前等级内已经攒的经验。 */
  exp: number;
  /** 升到下一级需要的经验；满级为 Infinity，显示 MAX。 */
  need: number;
}

/** 经验条（B4）：和 HpBar 同样的纸条，填充固定用蓝笔色，右侧写 `exp / need`，满级写 MAX。 */
export function ExpBar({ exp, need }: ExpBarProps) {
  const max = !Number.isFinite(need);
  const ratio = max ? 1 : need > 0 ? Math.min(Math.max(exp / need, 0), 1) : 0;

  return (
    <span className={styles.hp}>
      <span
        className={styles.track}
        role="meter"
        aria-label="经验"
        aria-valuemin={0}
        aria-valuemax={max ? exp : need}
        aria-valuenow={exp}
      >
        <span className={cx(styles.fill, styles.high)} style={{ width: `${ratio * 100}%` }} />
      </span>
      <span className={styles.text}>{max ? 'MAX' : `${exp} / ${need}`}</span>
    </span>
  );
}
