import { formatClockSec } from '../../../core/time';
import type { LogEntry } from '../../../state/game-store';
import { cx } from '../../cx';
import styles from './ActivityLog.module.css';

/** 界面上显示的日志条数。 */
const SHOWN = 5;

/** 楼层下方的动态日志：最近几条，等宽字体。时间在这里格式化成 [HH:MM:SS]。 */
export function ActivityLog({ entries }: { entries: LogEntry[] }) {
  return (
    <div className={styles.log} aria-live="polite">
      {entries.slice(0, SHOWN).map((entry, index) => {
        // 关键字（例如 caught:）单独上色，其余保持日志的灰色
        const cut = entry.text.indexOf(':');
        const head = cut === -1 ? entry.text : entry.text.slice(0, cut + 1);
        const tail = cut === -1 ? '' : entry.text.slice(cut + 1);
        return (
          <div key={`${entry.at}-${index}`}>
            [{formatClockSec(entry.at)}]{' '}
            <span
              className={cx(entry.tone === 'ok' && styles.ok, entry.tone === 'bad' && styles.bad)}
            >
              {head}
            </span>
            {tail}
          </div>
        );
      })}
    </div>
  );
}
