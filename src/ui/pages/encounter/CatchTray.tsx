import { useId } from 'react';
import { blockBlockedReason, holdChance } from '../../../core/catch-block';
import {
  catchBlockIcon,
  catchBlocks,
  findCatchBlock,
  type CatchBlockId,
} from '../../../data/catch-blocks';
import type { RarityId } from '../../../data/types';
import { Button } from '../../components/Button';
import { LockIcon } from '../../components/LockIcon';
import { cx } from '../../cx';
import {
  blockColor,
  countText,
  holdPercentText,
  overTierShort,
  overTierTag,
  type BlockCounter,
} from './catch-block-view';
import styles from './CatchTray.module.css';

export interface CatchTrayProps {
  /** 精灵的稀有度。null 表示空指针还没抓到过：全部可选、不置灰、不打标签、概率写 ??（E3 3.1）。 */
  rarity: RarityId | null;
  /** 野生方剩余体力比例；直接捕捉按满血（1）。 */
  hpRatio: number;
  /** 野生方身上有没有任何状态；直接捕捉为 false。 */
  hasStatus: boolean;
  /** 当前选中的捕获块。 */
  value: CatchBlockId;
  onChange(block: CatchBlockId): void;
  attemptsLeft: number;
  attemptsTotal: number;
  /** 每个捕获块现在有几个（09 R20）：不限量的为 Infinity。 */
  count: BlockCounter;
  /** 演出中等：整个托盘不能点。 */
  disabled?: boolean;
  /** 选中的没货时，提示旁边的「去领用处」：领用处叠在遭遇上面打开，关掉回来接着抓。不给就只有文字。 */
  onOpenSupply?: () => void;
}

/**
 * 捕获块托盘（U3，取代选择弹窗）：五个捕获块一排，图标 + 短名；接不住的置灰挂锁，范围太宽的角上标扣减。
 * 下面一行写当前选中的代码写法、按住概率和剩余次数。选中的值由调用方保存（同一个遭遇里记住）。
 * 每格写数量（09 R20）：没货的置灰写「没货」，不能选；选中的没货时下面多一行提示，带「去领用处」按钮。
 */
export function CatchTray({
  rarity,
  hpRatio,
  hasStatus,
  value,
  onChange,
  attemptsLeft,
  attemptsTotal,
  count,
  disabled = false,
  onOpenSupply,
}: CatchTrayProps) {
  const idBase = useId();
  const selected = findCatchBlock(value);
  const chance =
    rarity === null ? null : holdChance({ rarity, hpRatio, hasStatus, block: selected });
  const outOfStock = count(value) <= 0;
  const tries = Array.from({ length: attemptsTotal }, (_, index) =>
    index < attemptsLeft ? '☐' : '☒',
  ).join(' ');

  return (
    <div className={styles.tray}>
      <div role="radiogroup" aria-label="捕获块" className={styles.cells}>
        {catchBlocks.map((item) => {
          const have = count(item.id);
          const reason =
            (rarity === null ? null : blockBlockedReason(item, rarity)) ??
            (have <= 0 ? `${item.name}没货了` : null);
          const tag = overTierShort(item, rarity);
          const isSelected = item.id === value;
          const reasonId = `${idBase}-${item.id}`;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={`${item.code}（${item.name}）`}
              aria-describedby={reason === null ? undefined : reasonId}
              title={reason ?? overTierTag(item, rarity) ?? item.name}
              disabled={disabled || reason !== null}
              className={cx(
                styles.cell,
                isSelected && styles.selected,
                reason !== null && styles.blocked,
              )}
              style={{ borderBottomColor: blockColor(item) }}
              onClick={() => onChange(item.id)}
            >
              <img className={styles.icon} src={catchBlockIcon(item.id)} alt="" draggable={false} />
              <span className={styles.short}>{item.short}</span>
              <span className={cx(styles.count, have <= 0 && styles.none)}>
                {have <= 0 ? '没货' : countText(have)}
              </span>
              {reason !== null && (
                <>
                  <LockIcon className={styles.lock} />
                  <span id={reasonId} className={styles.srOnly}>
                    {reason}
                  </span>
                </>
              )}
              {tag !== null && <span className={styles.tag}>{tag}</span>}
            </button>
          );
        })}
      </div>
      <p className={styles.info}>
        <code className={styles.code}>{selected.code}</code>
        <span className={styles.sep}>·</span>
        <span>
          按住概率 约 <span className={styles.hold}>{holdPercentText(chance)}%</span>
        </span>
        <span className={styles.tries}>剩余 {tries}</span>
      </p>
      {outOfStock && (
        <div className={styles.emptyRow}>
          <p className={styles.empty} role="status">
            没有够用的捕获块了，去领用处看看
          </p>
          {onOpenSupply !== undefined && (
            <Button size="sm" disabled={disabled} onClick={onOpenSupply}>
              去领用处
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
