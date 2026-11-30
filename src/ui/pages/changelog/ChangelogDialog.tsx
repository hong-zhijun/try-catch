import { latestChangelog } from '../../../data/changelog';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import styles from './ChangelogDialog.module.css';

export interface ChangelogDialogProps {
  open: boolean;
  onClose: () => void;
}

/** 更新日志弹窗（顶栏「更新日志」）：最近 3 次更新，新的在上，每次一个日期 + 标题，下面一条条列出来。 */
export function ChangelogDialog({ open, onClose }: ChangelogDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="更新日志"
      footer={
        <Button variant="primary" onClick={onClose}>
          知道了
        </Button>
      }
    >
      {latestChangelog().map((entry, index) => (
        <section key={`${entry.date}-${index}`} className={styles.entry}>
          <h4 className={styles.head}>
            <time className={styles.date} dateTime={entry.date}>
              {entry.date}
            </time>
            <span className={styles.title}>{entry.title}</span>
          </h4>
          <ul className={styles.items}>
            {entry.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </Modal>
  );
}
