import { cx } from '../cx';
import styles from './ResultStamp.module.css';

/** 战报的结果（从看的人的角度）：胜、负、平。 */
export type MatchResult = 'win' | 'lose' | 'draw';

const TEXT: Record<MatchResult, string> = { win: '胜', lose: '负', draw: '平' };

export interface ResultStampProps {
  result: MatchResult;
  /** big 用于回放画面上的大章，默认是收件箱里的小章。 */
  size?: 'sm' | 'big';
  className?: string;
}

/** 结果章（C3，4.4、4.5）：胜是蓝笔、负是印章红、平是墨色，旋转的方框章。 */
export function ResultStamp({ result, size = 'sm', className }: ResultStampProps) {
  return (
    <span className={cx(styles.stamp, styles[result], size === 'big' && styles.big, className)}>
      {TEXT[result]}
    </span>
  );
}
