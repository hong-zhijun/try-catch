import { cx } from '../cx';
import styles from './ResultStamp.module.css';

/** 战报的结果（从看的人的角度）：胜、负、平。 */
export type MatchResult = 'win' | 'lose' | 'draw';

const TEXT: Record<MatchResult, string> = { win: '胜', lose: '负', draw: '平' };

export interface ResultStampProps {
  result: MatchResult;
  /** mid 用于道馆结算的章（G20）；big 用于回放画面上的大章，默认是收件箱里的小章。 */
  size?: 'sm' | 'mid' | 'big';
  /** 章上的字。不给时是胜、负、平；道馆用「已通过」「没过」（颜色照 result 走）。 */
  label?: string;
  className?: string;
}

/** 结果章（C3，4.4、4.5）：胜是蓝笔、负是印章红、平是墨色，旋转的方框章。 */
export function ResultStamp({ result, size = 'sm', label, className }: ResultStampProps) {
  return (
    <span
      className={cx(
        styles.stamp,
        styles[result],
        size === 'mid' && styles.mid,
        size === 'big' && styles.big,
        className,
      )}
    >
      {label ?? TEXT[result]}
    </span>
  );
}
