import { useState } from 'react';
import { blockBlockedReason, holdChance, tiersShort } from '../../../core/catch-block';
import {
  catchBlockIcon,
  catchBlocks,
  findCatchBlock,
  type CatchBlockId,
} from '../../../data/catch-blocks';
import type { RarityId } from '../../../data/types';
import { Button } from '../../components/Button';
import { LockIcon } from '../../components/LockIcon';
import { Modal } from '../../components/Modal';
import { cx } from '../../cx';
import {
  blockColor,
  countText,
  hasCoveringStock,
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
  /** 演出中等：选中的那一格不能点。 */
  disabled?: boolean;
  /** 选中的没货时，提示旁边的「去领用处」：领用处叠在遭遇上面打开，关掉回来接着抓。不给就只有文字。 */
  onOpenSupply?: () => void;
}

/**
 * 捕获块托盘（09 R44、R45，取代 U3 的五格托盘）：只显示选中的那一格，点它弹出「换捕获块」。
 * 下面一行写按住概率和剩余次数；选中的没货、越级硬接时再多一行提示（09 R20、R42）。
 * 选中的值由调用方保存（同一个遭遇里记住）。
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
  const [picking, setPicking] = useState(false);
  const selected = findCatchBlock(value);
  const chanceOf = (id: CatchBlockId): number | null =>
    rarity === null ? null : holdChance({ rarity, hpRatio, hasStatus, block: findCatchBlock(id) });
  const have = count(value);
  const outOfStock = have <= 0;
  /** 选中的是越级硬接的块（09 R42）：稀有度不知道时不提示，免得暴露稀有度。 */
  const reaching = rarity !== null && !outOfStock && tiersShort(selected, rarity) > 0;
  const coveringStocked = rarity !== null && hasCoveringStock(rarity, count);
  const tag = overTierShort(selected, rarity);
  const tries = Array.from({ length: attemptsTotal }, (_, index) =>
    index < attemptsLeft ? '☐' : '☒',
  ).join(' ');

  const pick = (id: CatchBlockId) => {
    onChange(id);
    setPicking(false);
  };

  return (
    <div className={styles.tray}>
      <button
        type="button"
        className={styles.current}
        style={{ borderLeftColor: blockColor(selected) }}
        aria-haspopup="dialog"
        aria-label={`当前捕获块 ${selected.code}（${selected.name}），点一下换一个`}
        title={overTierTag(selected, rarity) ?? selected.name}
        disabled={disabled}
        onClick={() => setPicking(true)}
      >
        <img className={styles.icon} src={catchBlockIcon(selected.id)} alt="" draggable={false} />
        <span className={styles.names}>
          <code className={styles.short}>{selected.short}</code>
          <span className={styles.name}>
            {selected.name}
            <span className={cx(styles.count, outOfStock && styles.none)}>
              {outOfStock ? '没货' : countText(have)}
            </span>
            {tag !== null && <span className={styles.tag}>{tag}</span>}
          </span>
        </span>
        <span className={styles.swap}>换一个 ▾</span>
      </button>
      <p className={styles.info}>
        <code className={styles.code}>{selected.code}</code>
        <span className={styles.sep}>·</span>
        <span>
          按住概率 约 <span className={styles.hold}>{holdPercentText(chanceOf(value))}%</span>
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
      {reaching && (
        <div className={styles.emptyRow}>
          <p className={styles.empty} role="status">
            {selected.underTierZoneMult < 1
              ? coveringStocked
                ? '等级不够，断点变小、也难按住，换个够用的更稳'
                : '够用的捕获块没货了，硬接断点很小、很难按住'
              : coveringStocked
                ? '等级不够，很难按住，换个够用的更稳'
                : '够用的捕获块没货了，硬接很难按住'}
          </p>
          {!coveringStocked && onOpenSupply !== undefined && (
            <Button size="sm" disabled={disabled} onClick={onOpenSupply}>
              去领用处
            </Button>
          )}
        </div>
      )}

      <Modal open={picking} onClose={() => setPicking(false)} title="换捕获块">
        <ul className={styles.list} role="radiogroup" aria-label="捕获块">
          {catchBlocks.map((item) => {
            const stock = count(item.id);
            const reason =
              (rarity === null ? null : blockBlockedReason(item, rarity)) ??
              (stock <= 0 ? `${item.name}没货了` : null);
            // 没货时数量那里已经写了「没货」，这行只写接不住的原因或扣减
            const note =
              (rarity === null ? null : blockBlockedReason(item, rarity)) ??
              overTierTag(item, rarity);
            const isSelected = item.id === value;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={cx(
                    styles.row,
                    isSelected && styles.selected,
                    reason !== null && styles.blocked,
                  )}
                  style={{ borderLeftColor: blockColor(item) }}
                  disabled={reason !== null}
                  onClick={() => pick(item.id)}
                >
                  <img
                    className={styles.rowIcon}
                    src={catchBlockIcon(item.id)}
                    alt=""
                    draggable={false}
                  />
                  <span className={styles.names}>
                    <code className={styles.code}>{item.code}</code>
                    <span className={styles.name}>
                      {item.name}
                      <span className={cx(styles.count, stock <= 0 && styles.none)}>
                        {stock <= 0 ? '没货' : countText(stock)}
                      </span>
                    </span>
                    {note !== null && <span className={styles.reason}>{note}</span>}
                  </span>
                  {reason !== null ? (
                    <LockIcon className={styles.rowLock} />
                  ) : (
                    <span className={styles.rowHold}>
                      按住{' '}
                      <span className={styles.hold}>{holdPercentText(chanceOf(item.id))}%</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}
