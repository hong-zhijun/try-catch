import { findCreature } from '../../../core/spawn';
import type { StageId } from '../../../data/types';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { Modal } from '../../components/Modal';
import styles from './EvolutionDialog.module.css';

export interface EvolutionDialogProps {
  /** 进化前的编号。 */
  from: string;
  /** 进化后的编号。 */
  to: string;
  shiny: boolean;
  /** 个体的发布阶段（B5）：立绘按阶段挑。进化保留阶段（D37）。 */
  stage: StageId;
  /** 「好的」「×」、遮罩、Esc 都走这里；调用方决定是接着弹下一只还是回楼层。 */
  onClose: () => void;
}

/** 进化窗口（B4）：普通弹出层，旧立绘 → 新立绘，下面写「{旧名} 进化成了 {新名}」，按钮「好的」。 */
export function EvolutionDialog({ from, to, shiny, stage, onClose }: EvolutionDialogProps) {
  const before = findCreature(from);
  const after = findCreature(to);

  return (
    <Modal
      open
      title="进化了！"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          好的
        </Button>
      }
    >
      <div className={styles.pair}>
        <div className={styles.art}>
          <CreatureArt
            id={before.id}
            size={before.size}
            state="normal"
            shiny={shiny}
            scaleBySize={false}
            stage={stage}
          />
        </div>
        <span className={styles.arrow} aria-hidden="true">
          →
        </span>
        <div className={styles.art}>
          <CreatureArt
            id={after.id}
            size={after.size}
            state="normal"
            shiny={shiny}
            scaleBySize={false}
            stage={stage}
          />
        </div>
      </div>
      <p className={styles.text}>
        {before.name} 进化成了 {after.name}
      </p>
    </Modal>
  );
}
