import { mergeTargetFor } from '../../../core/stage';
import { archivePointsOf, preciousReasons } from '../../../core/supply';
import { versionOf } from '../../../core/individual';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/useToast';
import styles from './ArchiveDialog.module.css';

export interface ArchiveDialogProps {
  individual: Individual;
  onClose: () => void;
}

/**
 * 单只归档的确认框（09 R7、R23）：写明得多少复用点、不能撤销；
 * 闪光、升过阶、等级高的另外用红字提醒一次（R7 ③）；能给同种当合并材料的也提醒（R51）。
 */
export function ArchiveDialog({ individual, onClose }: ArchiveDialogProps) {
  const archive = useGame((s) => s.archive);
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const creature = findCreature(individual.creatureId);
  const points = archivePointsOf(individual);
  const precious = preciousReasons(individual);
  const save = useGame((s) => s.save);
  const target = mergeTargetFor(save, individual.uid, locked);

  const confirm = () => {
    onClose();
    try {
      archive([individual.uid], locked);
      toast({ type: 'success', title: `归档了${creature.name}`, text: `复用点 +${points}` });
    } catch (error) {
      toast({
        type: 'error',
        title: '没有归档成',
        text: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`归档这只${creature.name}？`}
      footer={
        <>
          <Button onClick={onClose}>再想想</Button>
          <Button variant="primary" onClick={confirm}>
            归档
          </Button>
        </>
      }
    >
      <p className={styles.text}>
        <span className="num">{versionOf(individual.level, individual.stage)}</span>{' '}
        归档后就离开收藏了，能得 <span className="num">{points}</span> 复用点，不能撤销。
      </p>
      {target !== null && (
        <p className={styles.warn}>
          它可以给 {creature.name}{' '}
          <span className="num">{versionOf(target.level, target.stage)}</span> 升阶用。
        </p>
      )}
      {precious.length > 0 && (
        <p className={styles.warn}>注意：这只是{precious.join('、')}的，确定要归档吗？</p>
      )}
    </Modal>
  );
}
