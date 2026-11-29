import { blockBlockedReason, holdChance } from '../../../core/catch-block';
import { catchBlocks, findCatchBlock, type CatchBlockId } from '../../../data/catch-blocks';
import type { RarityId } from '../../../data/types';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { cx } from '../../cx';
import { blockColor, holdPercentText, overTierTag } from './catch-block-view';
import styles from './CatchBlockPicker.module.css';

export interface CatchBlockPickerProps {
  open: boolean;
  /** 精灵的稀有度。null 表示空指针还没抓到过：全部可选、不置灰、不显示稀有度相关的标签和概率（E3 3.1）。 */
  rarity: RarityId | null;
  /** 野生方剩余体力比例；直接捕捉按满血（1）。 */
  hpRatio: number;
  /** 野生方身上有没有任何状态；直接捕捉为 false。 */
  hasStatus: boolean;
  /** 当前选中的捕获块。 */
  value: CatchBlockId;
  onChange(block: CatchBlockId): void;
  /** 「开始捕捉」：进入时机条。 */
  onStart(): void;
  /** 「返回」。「×」、Esc、点遮罩也走这里。 */
  onBack(): void;
}

/**
 * 捕获块选择面板（E3 3.1）：列出五个捕获块，选中一个后显示按住概率，「开始捕捉」进入时机条。
 * 弹窗用公共的 Modal；外观照 design/ui-sample.html 的按钮、便签和等宽字体。
 * 选中的值由调用方保存（同一个遭遇里下次打开记住它）。
 */
export function CatchBlockPicker({
  open,
  rarity,
  hpRatio,
  hasStatus,
  value,
  onChange,
  onStart,
  onBack,
}: CatchBlockPickerProps) {
  const selected = findCatchBlock(value);
  const chance =
    rarity === null ? null : holdChance({ rarity, hpRatio, hasStatus, block: selected });

  return (
    <Modal
      open={open}
      onClose={onBack}
      size="wide"
      title="选择捕获块"
      footer={
        <>
          <Button onClick={onBack}>返回</Button>
          <Button variant="primary" onClick={onStart}>
            开始捕捉
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="捕获块" className={styles.list}>
        {catchBlocks.map((item) => {
          const reason = rarity === null ? null : blockBlockedReason(item, rarity);
          const tag = overTierTag(item, rarity);
          const isSelected = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={reason !== null}
              className={cx(styles.item, isSelected && styles.selected)}
              style={{ borderLeftColor: blockColor(item) }}
              onClick={() => onChange(item.id)}
            >
              <span className={styles.main}>
                <span className={styles.code}>{item.code}</span>
                <span className={styles.name}>{item.name}</span>
                {reason !== null && <span className={styles.reason}>{reason}</span>}
                {tag !== null && <span className={styles.tag}>{tag}</span>}
              </span>
              {/* TODO(规则待定): 捕获块的获取途径和数量上限（E22）。暂时一律显示 ∞。 */}
              <span className={styles.count}>∞</span>
            </button>
          );
        })}
      </div>
      <p className={styles.hold}>
        按住概率 约 <span className={styles.holdValue}>{holdPercentText(chance)}%</span>
      </p>
    </Modal>
  );
}
