import { formatMonthDayTime } from '../../core/time';
import { useSession, type SaveSummary } from '../../state/session-store';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useToast } from '../components/toast/useToast';
import styles from './ConflictDialog.module.css';

/**
 * 两份进度对不上（S14）：红头文件，左右两栏写云端和这台的摘要，选一份保留。
 * 关掉弹窗（× 或 Esc）按「用云端的」处理（S13）。
 */
export function ConflictDialog() {
  const conflict = useSession((s) => s.conflict);
  const toast = useToast();

  const choose = (choice: 'cloud' | 'local') => {
    if (conflict === null) return;
    conflict.resolve(choice);
    toast(
      choice === 'cloud'
        ? { type: 'info', title: '已改用云端进度' }
        : { type: 'warn', title: '已用这台的进度覆盖云端' },
    );
  };

  return (
    <Modal
      open={conflict !== null}
      onClose={() => choose('cloud')}
      variant="notice"
      title="两份进度对不上"
      footer={
        <>
          <Button onClick={() => choose('local')}>用这台的</Button>
          <Button variant="primary" onClick={() => choose('cloud')}>
            用云端的
          </Button>
        </>
      }
    >
      <p>两台设备上的进度不一样，选一份保留。</p>
      <div className={styles.compare}>
        <Side title="云端" summary={conflict?.cloud} />
        <Side title="这台浏览器" summary={conflict?.local} />
      </div>
    </Modal>
  );
}

function Side({ title, summary }: { title: string; summary: SaveSummary | undefined }) {
  return (
    <section className={styles.side}>
      <h5 className={styles.sideTitle}>{title}</h5>
      {summary !== undefined && (
        <ul className={styles.facts}>
          <li>
            收藏 <span className="num">{summary.collection}</span> 只
          </li>
          <li>
            图鉴已捕获 <span className="num">{summary.caught}</span> 种
          </li>
          <li>
            最后更新 <span className="num">{formatMonthDayTime(summary.updatedAt)}</span>
          </li>
        </ul>
      )}
    </section>
  );
}
