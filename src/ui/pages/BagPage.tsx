import { useState } from 'react';
import { useGame } from '../../state/game-store';
import { RarityStamp } from '../components/RarityStamp';
import { cx } from '../cx';
import { bagSections, type BagItem } from './bag/bag-view';
import { countText } from './encounter/catch-block-view';
import styles from './BagPage.module.css';

/**
 * 背包：工作台上的弹窗。按分类列出手上有的道具（现在只有捕获块），一格一个：图标、名字、数量。
 * 点一格在下面看说明。以后加新道具只改 bag-view.ts 的分类，这里照样一段一段排。
 */
export function BagPage() {
  const save = useGame((s) => s.save);
  const sections = bagSections(save);
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const all = sections.flatMap((section) => section.items);
  // 没点过、或点过的那个已经用完了：看第一个
  const picked: BagItem | undefined = all.find((item) => item.key === pickedKey) ?? all[0];

  return (
    <section className={styles.page} aria-label="背包">
      <p className={styles.points}>
        复用点 <span className={styles.pointsNum}>{save.supplies.points}</span>
        <a className={styles.link} href="#/supply">
          去领用处 →
        </a>
      </p>

      {sections.map((section) => (
        <div key={section.id} className={styles.section}>
          <h4 className={styles.cap}>{section.title}</h4>
          {section.items.length === 0 ? (
            <p className={styles.none}>没有</p>
          ) : (
            <div className={styles.grid} role="listbox" aria-label={section.title}>
              {section.items.map((item) => {
                const selected = picked?.key === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={cx(styles.cell, selected && styles.selected)}
                    onClick={() => setPickedKey(item.key)}
                  >
                    <img className={styles.icon} src={item.icon} alt="" draggable={false} />
                    <span className={styles.name}>{item.name}</span>
                    <span className={cx(styles.count, !Number.isFinite(item.count) && styles.inf)}>
                      {countText(item.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}

      {picked !== undefined && (
        <div className={styles.detail} aria-live="polite">
          <img className={styles.bigIcon} src={picked.icon} alt="" draggable={false} />
          <div className={styles.detailText}>
            <p className={styles.detailName}>
              {picked.name}
              <span
                className={cx(styles.detailCount, !Number.isFinite(picked.count) && styles.inf)}
              >
                {countText(picked.count)}
              </span>
            </p>
            {picked.code !== null && <code className={styles.code}>{picked.code}</code>}
            {picked.maxRarity !== null && (
              <p className={styles.line}>
                最高能抓 <RarityStamp rarity={picked.maxRarity} />
              </p>
            )}
            <p className={styles.line}>{picked.note}</p>
          </div>
        </div>
      )}
    </section>
  );
}
